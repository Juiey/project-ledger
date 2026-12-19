import { type CurrencyCode, DEFAULT_CURRENCY, isSupportedCurrency } from '../ledger/currencies';
import {
  type DatePreset,
  getRecentMonthBuckets,
  getTodayDateString,
  resolveDatePresetRange,
} from '../ledger/dates';
import {
  assertSafeCentsSum,
  computeProgressValue,
  computeUsagePercent,
} from '../ledger/money';
import {
  assertLedgerAccountingIdentity,
  CHANNEL_COLOR_MAP,
  formatRoomDisplayLabel,
  isPaymentChannel,
  paymentChannelLabel,
  sortOverviewProjects,
} from '../ledger/rules';
import {
  type EntryDetail,
  type EntryFilter,
  type EntryKind,
  type EntryListItem,
  type EntryPageCursor,
  type EntryRecord,
  type ExpenseAnalytics,
  type ExpenseBreakdownSlice,
  type FilteredEntriesResult,
  type LedgerConfig,
  type LedgerOverview,
  type MonthlyExpensePoint,
  PAYMENT_CHANNELS,
  type PaymentChannel,
  type ProjectRecord,
  type ProjectSummary,
  type RevenueAnalytics,
  type RevenueChannelSummary,
  type RevenueRoomSummary,
  type RoomRecord,
} from '../ledger/types';
import { type SqlBindValue, type SqlConnection } from './sqlite';

type LedgerRow = {
  id: 1;
  opening_cents: number;
  opened_on: string;
  currency: string;
};

type ProjectSummaryRow = {
  id: string;
  name: string;
  budget_cents: number;
  archived_at: number | null;
  created_at: number;
  updated_at: number;
  cost_cents: number;
  expense_count: number;
  income_cents: number;
  income_count: number;
  last_occurred_on: string | null;
  last_activity_at: number | null;
};

type EntryListRow = {
  id: string;
  kind: EntryKind;
  title: string;
  amount_cents: number;
  project_id: string | null;
  refund_of: string | null;
  quantity: number;
  merchant: string | null;
  note: string | null;
  occurred_on: string;
  created_at: number;
  updated_at: number;
  original_currency: string | null;
  original_amount_cents: number | null;
  exchange_rate: string | null;
  payment_channel: string | null;
  room_name: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  duration_minutes: number | null;
  effective_project_id: string | null;
  effective_project_name: string | null;
  effective_project_archived_at: number | null;
  cash_delta: number;
  cost_delta: number;
  income_delta: number;
  refunded_cents: number;
  refund_count: number;
  original_title: string | null;
  parent_amount_cents: number | null;
  original_occurred_on: string | null;
};

type RoomRow = {
  id: string;
  name: string;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type CashSummaryRow = {
  opening_cents: number;
  opened_on: string;
  currency: string;
  total_income_cents: number;
  total_expense_cents: number;
  total_refund_cents: number;
  all_projects_net_cost_cents: number;
  non_project_net_expense_cents: number;
  entry_count: number;
};

function toCurrencyCode(raw: string | null | undefined): CurrencyCode {
  return isSupportedCurrency(raw) ? raw : DEFAULT_CURRENCY;
}

export function escapeLikePattern(term: string): string {
  return term.replace(/[\\%_]/g, ch => `\\${ch}`);
}

function mapProjectSummaryRow(row: ProjectSummaryRow): ProjectSummary {
  const costCents = row.cost_cents;
  const remainingCents = row.budget_cents - costCents;
  const overBudgetCents = remainingCents < 0 ? -remainingCents : 0;
  const incomeCents = row.income_cents;
  const netProfitCents = incomeCents - costCents;
  const paybackPercent =
    costCents > 0
      ? Math.round((incomeCents / costCents) * 100)
      : incomeCents > 0
        ? 100
        : 0;
  const paybackProgressValue =
    costCents > 0
      ? Math.min(1, Math.max(0, incomeCents / costCents))
      : incomeCents > 0
        ? 1
        : 0;

  return {
    id: row.id,
    name: row.name,
    budgetCents: row.budget_cents,
    archivedAt: row.archived_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    costCents,
    remainingCents,
    overBudgetCents,
    usagePercent: computeUsagePercent(costCents, row.budget_cents),
    progressValue: computeProgressValue(costCents, row.budget_cents),
    expenseCount: row.expense_count,
    incomeCents,
    incomeCount: row.income_count,
    netProfitCents,
    paybackPercent,
    paybackProgressValue,
    lastOccurredOn: row.last_occurred_on,
    lastActivityAt: row.last_activity_at,
  };
}

function mapEntryListRow(row: EntryListRow): EntryListItem {
  const refundedCents = row.kind === 'expense' ? row.refunded_cents : 0;
  const netCostCents = row.kind === 'expense' ? row.amount_cents - refundedCents : 0;
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    amountCents: row.amount_cents,
    projectId: row.project_id,
    refundOf: row.refund_of,
    quantity: row.quantity,
    merchant: row.merchant,
    note: row.note,
    occurredOn: row.occurred_on,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    originalCurrency: isSupportedCurrency(row.original_currency) ? row.original_currency : null,
    originalAmountCents: row.original_amount_cents ?? null,
    exchangeRate: row.exchange_rate ?? null,
    paymentChannel: isPaymentChannel(row.payment_channel) ? row.payment_channel : null,
    roomName: row.room_name ?? null,
    checkInTime: row.check_in_time ?? null,
    checkOutTime: row.check_out_time ?? null,
    durationMinutes: row.duration_minutes ?? null,
    effectiveProjectId: row.effective_project_id,
    effectiveProjectName: row.effective_project_name,
    effectiveProjectArchived: row.effective_project_archived_at !== null,
    cashDeltaCents: row.cash_delta,
    costDeltaCents: row.cost_delta,
    incomeDeltaCents: row.income_delta,
    refundedCents,
    netCostCents,
    refundCount: row.kind === 'expense' ? row.refund_count : 0,
    isFullyRefunded: row.kind === 'expense' && refundedCents >= row.amount_cents,
    originalTitle: row.original_title,
    originalAmountCentsOfParent: row.parent_amount_cents,
    originalOccurredOn: row.original_occurred_on,
  };
}

const ENTRY_LIST_SELECT_SQL = `
SELECT
  e.id,
  e.kind,
  e.title,
  e.amount_cents,
  e.project_id,
  e.refund_of,
  e.quantity,
  e.merchant,
  e.note,
  e.occurred_on,
  e.created_at,
  e.updated_at,
  e.original_currency,
  e.original_amount_cents,
  e.exchange_rate,
  e.payment_channel,
  e.room_name,
  e.check_in_time,
  e.check_out_time,
  e.duration_minutes,
  ef.effective_project_id,
  p.name AS effective_project_name,
  p.archived_at AS effective_project_archived_at,
  ef.cash_delta,
  ef.cost_delta,
  ef.income_delta,
  COALESCE(ref_agg.refunded_cents, 0) AS refunded_cents,
  COALESCE(ref_agg.refund_count, 0) AS refund_count,
  orig.title AS original_title,
  orig.amount_cents AS parent_amount_cents,
  orig.occurred_on AS original_occurred_on
FROM entries AS e
JOIN entry_effects AS ef ON ef.id = e.id
LEFT JOIN projects AS p ON p.id = ef.effective_project_id
LEFT JOIN entries AS orig ON orig.id = e.refund_of
LEFT JOIN (
  SELECT refund_of, SUM(amount_cents) AS refunded_cents, COUNT(*) AS refund_count
  FROM entries
  WHERE kind = 'refund'
  GROUP BY refund_of
) AS ref_agg ON ref_agg.refund_of = e.id
`;

export async function getLedgerConfig(conn: SqlConnection): Promise<LedgerConfig | null> {
  const row = await conn.getFirstAsync<LedgerRow>(
    'SELECT id, opening_cents, opened_on, currency FROM ledger WHERE id = 1;',
  );
  if (!row) return null;
  return {
    id: 1,
    openingCents: row.opening_cents,
    openedOn: row.opened_on,
    currency: toCurrencyCode(row.currency),
  };
}

export async function getCashSummary(conn: SqlConnection): Promise<{
  ledger: LedgerConfig;
  balanceCents: number;
  totalIncomeCents: number;
  totalExpenseCents: number;
  totalRefundCents: number;
  netExpenseCents: number;
  allProjectsNetCostCents: number;
  nonProjectNetExpenseCents: number;
  entryCount: number;
} | null> {
  const row = await conn.getFirstAsync<CashSummaryRow>(`
    SELECT
      l.opening_cents,
      l.opened_on,
      l.currency,
      COALESCE((SELECT SUM(amount_cents) FROM entries WHERE kind = 'income'), 0) AS total_income_cents,
      COALESCE((SELECT SUM(amount_cents) FROM entries WHERE kind = 'expense'), 0) AS total_expense_cents,
      COALESCE((SELECT SUM(amount_cents) FROM entries WHERE kind = 'refund'), 0) AS total_refund_cents,
      COALESCE((SELECT SUM(cost_delta) FROM entry_effects WHERE effective_project_id IS NOT NULL), 0) AS all_projects_net_cost_cents,
      COALESCE((SELECT SUM(cost_delta) FROM entry_effects WHERE effective_project_id IS NULL), 0) AS non_project_net_expense_cents,
      (SELECT COUNT(*) FROM entries) AS entry_count
    FROM ledger AS l
    WHERE l.id = 1;
  `);
  if (!row) return null;

  const balanceRow = await conn.getFirstAsync<{ balance_cents: number }>(`
    SELECT opening_cents + COALESCE((SELECT SUM(cash_delta) FROM entry_effects), 0) AS balance_cents
    FROM ledger
    WHERE id = 1;
  `);
  const balanceCents = balanceRow?.balance_cents ?? row.opening_cents;
  const netExpenseCents = row.total_expense_cents - row.total_refund_cents;

  assertSafeCentsSum(balanceCents, '资金余额');
  assertSafeCentsSum(netExpenseCents, '净支出');
  assertLedgerAccountingIdentity({
    openingCents: row.opening_cents,
    totalIncomeCents: row.total_income_cents,
    totalExpenseCents: row.total_expense_cents,
    totalRefundCents: row.total_refund_cents,
    allProjectsNetCostCents: row.all_projects_net_cost_cents,
    nonProjectNetExpenseCents: row.non_project_net_expense_cents,
    balanceCents,
  });

  return {
    ledger: {
      id: 1,
      openingCents: row.opening_cents,
      openedOn: row.opened_on,
      currency: toCurrencyCode(row.currency),
    },
    balanceCents,
    totalIncomeCents: row.total_income_cents,
    totalExpenseCents: row.total_expense_cents,
    totalRefundCents: row.total_refund_cents,
    netExpenseCents,
    allProjectsNetCostCents: row.all_projects_net_cost_cents,
    nonProjectNetExpenseCents: row.non_project_net_expense_cents,
    entryCount: row.entry_count,
  };
}

export async function listProjectSummaries(
  conn: SqlConnection,
  status: 'all' | 'active' | 'archived' = 'all',
): Promise<ProjectSummary[]> {
  let whereClause = '';
  if (status === 'active') {
    whereClause = 'WHERE p.archived_at IS NULL';
  } else if (status === 'archived') {
    whereClause = 'WHERE p.archived_at IS NOT NULL';
  }

  const rows = await conn.getAllAsync<ProjectSummaryRow>(`
    SELECT
      p.id,
      p.name,
      p.budget_cents,
      p.archived_at,
      p.created_at,
      p.updated_at,
      COALESCE(SUM(ef.cost_delta), 0) AS cost_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'expense' THEN 1 ELSE 0 END), 0) AS expense_count,
      COALESCE(SUM(ef.income_delta), 0) AS income_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'income' THEN 1 ELSE 0 END), 0) AS income_count,
      MAX(ef.occurred_on) AS last_occurred_on,
      MAX(e.created_at) AS last_activity_at
    FROM projects AS p
    LEFT JOIN entry_effects AS ef ON ef.effective_project_id = p.id
    LEFT JOIN entries AS e ON e.id = ef.id
    ${whereClause}
    GROUP BY p.id, p.name, p.budget_cents, p.archived_at, p.created_at, p.updated_at
    ORDER BY
      (p.archived_at IS NOT NULL) ASC,
      CASE WHEN MAX(ef.occurred_on) IS NULL THEN 1 ELSE 0 END ASC,
      MAX(ef.occurred_on) DESC,
      p.created_at DESC;
  `);

  return rows.map(mapProjectSummaryRow);
}

export async function getProjectSummary(
  conn: SqlConnection,
  projectId: string,
): Promise<ProjectSummary | null> {
  const row = await conn.getFirstAsync<ProjectSummaryRow>(
    `
    SELECT
      p.id,
      p.name,
      p.budget_cents,
      p.archived_at,
      p.created_at,
      p.updated_at,
      COALESCE(SUM(ef.cost_delta), 0) AS cost_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'expense' THEN 1 ELSE 0 END), 0) AS expense_count,
      COALESCE(SUM(ef.income_delta), 0) AS income_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'income' THEN 1 ELSE 0 END), 0) AS income_count,
      MAX(ef.occurred_on) AS last_occurred_on,
      MAX(e.created_at) AS last_activity_at
    FROM projects AS p
    LEFT JOIN entry_effects AS ef ON ef.effective_project_id = p.id
    LEFT JOIN entries AS e ON e.id = ef.id
    WHERE p.id = ?
    GROUP BY p.id, p.name, p.budget_cents, p.archived_at, p.created_at, p.updated_at;
    `,
    [projectId],
  );
  return row ? mapProjectSummaryRow(row) : null;
}

export async function listRecentEntries(
  conn: SqlConnection,
  limit = 3,
): Promise<EntryListItem[]> {
  const rows = await conn.getAllAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    ORDER BY e.occurred_on DESC, e.created_at DESC, e.id DESC
    LIMIT ?;
    `,
    [limit],
  );
  return rows.map(mapEntryListRow);
}

export async function getLedgerOverview(conn: SqlConnection): Promise<LedgerOverview | null> {
  const summary = await getCashSummary(conn);
  if (!summary) return null;

  const allProjects = await listProjectSummaries(conn, 'all');
  const activeProjects = allProjects.filter(p => p.archivedAt === null);
  const archivedProjectsCount = allProjects.length - activeProjects.length;
  const activeProjectsRemainingCents = activeProjects.reduce(
    (sum, p) => sum + Math.max(0, p.remainingCents),
    0,
  );
  const unallocatedCashCents = summary.balanceCents - activeProjectsRemainingCents;
  const topProjects = sortOverviewProjects(activeProjects).slice(0, 3);
  const recentEntries = await listRecentEntries(conn, 3);

  return {
    ...summary,
    activeProjectsRemainingCents,
    unallocatedCashCents,
    activeProjectsCount: activeProjects.length,
    archivedProjectsCount,
    topProjects,
    recentEntries,
  };
}

export async function listProjectExpenses(
  conn: SqlConnection,
  projectId: string,
): Promise<EntryListItem[]> {
  const rows = await conn.getAllAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    WHERE e.kind = 'expense' AND e.project_id = ?
    ORDER BY e.occurred_on DESC, e.created_at DESC, e.id DESC;
    `,
    [projectId],
  );
  return rows.map(mapEntryListRow);
}

export async function listProjectTimelineEntries(
  conn: SqlConnection,
  projectId: string,
): Promise<EntryListItem[]> {
  const rows = await conn.getAllAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    WHERE ef.effective_project_id = ?
    ORDER BY e.occurred_on DESC, e.created_at DESC, e.id DESC;
    `,
    [projectId],
  );
  return rows.map(mapEntryListRow);
}

export async function getEntryListItem(
  conn: SqlConnection,
  entryId: string,
): Promise<EntryListItem | null> {
  const row = await conn.getFirstAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    WHERE e.id = ?;
    `,
    [entryId],
  );
  return row ? mapEntryListRow(row) : null;
}

export async function getEntryDetail(
  conn: SqlConnection,
  entryId: string,
): Promise<EntryDetail | null> {
  const entry = await getEntryListItem(conn, entryId);
  if (!entry) return null;

  let originalEntry: EntryListItem | null = null;
  let refunds: EntryListItem[] = [];

  if (entry.kind === 'refund' && entry.refundOf) {
    originalEntry = await getEntryListItem(conn, entry.refundOf);
  } else if (entry.kind === 'expense') {
    const refundRows = await conn.getAllAsync<EntryListRow>(
      `
      ${ENTRY_LIST_SELECT_SQL}
      WHERE e.kind = 'refund' AND e.refund_of = ?
      ORDER BY e.occurred_on DESC, e.created_at DESC, e.id DESC;
      `,
      [entry.id],
    );
    refunds = refundRows.map(mapEntryListRow);
  }

  const refundableRemainingCents =
    entry.kind === 'expense' ? Math.max(0, entry.amountCents - entry.refundedCents) : 0;

  return {
    entry,
    originalEntry,
    refunds,
    refundableRemainingCents,
  };
}

export async function queryFilteredEntries(
  conn: SqlConnection,
  filter: EntryFilter = {},
  cursor: EntryPageCursor | null = null,
  pageSize = 50,
): Promise<FilteredEntriesResult> {
  const baseConditions: string[] = [];
  const baseParams: SqlBindValue[] = [];

  if (filter.kind && filter.kind !== 'all') {
    baseConditions.push('e.kind = ?');
    baseParams.push(filter.kind);
  }

  if (filter.projectId !== undefined) {
    if (filter.projectId === null) {
      baseConditions.push('ef.effective_project_id IS NULL');
    } else {
      baseConditions.push('ef.effective_project_id = ?');
      baseParams.push(filter.projectId);
    }
  } else if (filter.scope === 'project') {
    baseConditions.push('ef.effective_project_id IS NOT NULL');
  } else if (filter.scope === 'nonProject') {
    baseConditions.push('ef.effective_project_id IS NULL');
  }

  if (filter.paymentChannel && filter.paymentChannel !== 'all') {
    baseConditions.push('e.payment_channel = ?');
    baseParams.push(filter.paymentChannel);
  }

  if (filter.roomName !== undefined) {
    if (filter.roomName === null) {
      baseConditions.push('e.room_name IS NULL');
    } else {
      baseConditions.push('e.room_name = ?');
      baseParams.push(filter.roomName);
    }
  }

  if (filter.startDate) {
    baseConditions.push('e.occurred_on >= ?');
    baseParams.push(filter.startDate);
  }

  if (filter.endDate) {
    baseConditions.push('e.occurred_on <= ?');
    baseParams.push(filter.endDate);
  }

  const searchTerm = filter.search?.trim() ?? '';
  if (searchTerm.length > 0) {
    const pattern = `%${escapeLikePattern(searchTerm)}%`;
    baseConditions.push(
      `(e.title LIKE ? ESCAPE '\\' OR COALESCE(e.room_name, '') LIKE ? ESCAPE '\\' OR COALESCE(e.merchant, '') LIKE ? ESCAPE '\\' OR COALESCE(e.note, '') LIKE ? ESCAPE '\\' OR COALESCE(p.name, '') LIKE ? ESCAPE '\\' OR COALESCE(orig.title, '') LIKE ? ESCAPE '\\')`,
    );
    baseParams.push(pattern, pattern, pattern, pattern, pattern, pattern);
  }

  const baseWhere = baseConditions.length > 0 ? `WHERE ${baseConditions.join(' AND ')}` : '';

  const totalsRow = await conn.getFirstAsync<{
    total_count: number;
    income_cents: number;
    expense_cents: number;
    refund_cents: number;
    net_cash_delta: number;
  }>(
    `
    SELECT
      COUNT(*) AS total_count,
      COALESCE(SUM(CASE WHEN e.kind = 'income' THEN e.amount_cents ELSE 0 END), 0) AS income_cents,
      COALESCE(SUM(CASE WHEN e.kind = 'expense' THEN e.amount_cents ELSE 0 END), 0) AS expense_cents,
      COALESCE(SUM(CASE WHEN e.kind = 'refund' THEN e.amount_cents ELSE 0 END), 0) AS refund_cents,
      COALESCE(SUM(ef.cash_delta), 0) AS net_cash_delta
    FROM entries AS e
    JOIN entry_effects AS ef ON ef.id = e.id
    LEFT JOIN projects AS p ON p.id = ef.effective_project_id
    LEFT JOIN entries AS orig ON orig.id = e.refund_of
    ${baseWhere};
    `,
    baseParams,
  );

  const pageConditions = [...baseConditions];
  const pageParams = [...baseParams];
  if (cursor) {
    pageConditions.push(
      '(e.occurred_on < ? OR (e.occurred_on = ? AND e.created_at < ?) OR (e.occurred_on = ? AND e.created_at = ? AND e.id < ?))',
    );
    pageParams.push(
      cursor.occurredOn,
      cursor.occurredOn,
      cursor.createdAt,
      cursor.occurredOn,
      cursor.createdAt,
      cursor.id,
    );
  }

  const pageWhere = pageConditions.length > 0 ? `WHERE ${pageConditions.join(' AND ')}` : '';
  const rows = await conn.getAllAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    ${pageWhere}
    ORDER BY e.occurred_on DESC, e.created_at DESC, e.id DESC
    LIMIT ?;
    `,
    [...pageParams, pageSize + 1],
  );

  const hasMore = rows.length > pageSize;
  const pageRows = hasMore ? rows.slice(0, pageSize) : rows;
  const items = pageRows.map(mapEntryListRow);
  const lastItem = items[items.length - 1];
  const nextCursor: EntryPageCursor | null =
    hasMore && lastItem
      ? {
          occurredOn: lastItem.occurredOn,
          createdAt: lastItem.createdAt,
          id: lastItem.id,
        }
      : null;

  return {
    items,
    nextCursor,
    hasMore,
    totalCount: totalsRow?.total_count ?? 0,
    filteredIncomeCents: totalsRow?.income_cents ?? 0,
    filteredExpenseCents: totalsRow?.expense_cents ?? 0,
    filteredRefundCents: totalsRow?.refund_cents ?? 0,
    filteredNetCashDeltaCents: totalsRow?.net_cash_delta ?? 0,
  };
}

export async function getEarliestEntryDate(conn: SqlConnection): Promise<string | null> {
  const row = await conn.getFirstAsync<{ earliest: string | null }>(
    'SELECT MIN(occurred_on) AS earliest FROM entries;',
  );
  return row?.earliest ?? null;
}

export async function getExpenseAnalytics(
  conn: SqlConnection,
  period: DatePreset = 'thisMonth',
  todayStr: string = getTodayDateString(),
): Promise<ExpenseAnalytics | null> {
  const ledger = await getLedgerConfig(conn);
  if (!ledger) return null;

  const { startDate, endDate } = resolveDatePresetRange(period, todayStr);
  const rangeConditions: string[] = [];
  const rangeParams: SqlBindValue[] = [];
  if (startDate) {
    rangeConditions.push('occurred_on >= ?');
    rangeParams.push(startDate);
  }
  if (endDate) {
    rangeConditions.push('occurred_on <= ?');
    rangeParams.push(endDate);
  }
  const entryRangeWhere =
    rangeConditions.length > 0 ? `WHERE ${rangeConditions.join(' AND ')}` : '';
  const efRangeAnd =
    rangeConditions.length > 0
      ? `AND ${rangeConditions.map(c => `ef.${c}`).join(' AND ')}`
      : '';

  const periodRow = await conn.getFirstAsync<{
    expense_cents: number;
    refund_cents: number;
    income_cents: number;
    expense_count: number;
    refund_count: number;
    projects_net_expense_cents: number;
    projects_expense_count: number;
    non_project_net_expense_cents: number;
    non_project_expense_count: number;
  }>(
    `
    SELECT
      COALESCE(SUM(CASE WHEN e.kind = 'expense' THEN e.amount_cents ELSE 0 END), 0) AS expense_cents,
      COALESCE(SUM(CASE WHEN e.kind = 'refund' THEN e.amount_cents ELSE 0 END), 0) AS refund_cents,
      COALESCE(SUM(CASE WHEN e.kind = 'income' THEN e.amount_cents ELSE 0 END), 0) AS income_cents,
      COALESCE(SUM(CASE WHEN e.kind = 'expense' THEN 1 ELSE 0 END), 0) AS expense_count,
      COALESCE(SUM(CASE WHEN e.kind = 'refund' THEN 1 ELSE 0 END), 0) AS refund_count,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NOT NULL THEN ef.cost_delta ELSE 0 END), 0) AS projects_net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NOT NULL AND e.kind = 'expense' THEN 1 ELSE 0 END), 0) AS projects_expense_count,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NULL THEN ef.cost_delta ELSE 0 END), 0) AS non_project_net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NULL AND e.kind = 'expense' THEN 1 ELSE 0 END), 0) AS non_project_expense_count
    FROM entries AS e
    JOIN entry_effects AS ef ON ef.id = e.id
    ${entryRangeWhere.replace(/occurred_on/g, 'e.occurred_on')};
    `,
    rangeParams,
  );

  const nonProjectTopRows = await conn.getAllAsync<EntryListRow>(
    `
    ${ENTRY_LIST_SELECT_SQL}
    WHERE e.kind = 'expense'
      AND ef.effective_project_id IS NULL
      ${efRangeAnd.replace(/ef\.occurred_on/g, 'e.occurred_on')}
    ORDER BY (e.amount_cents - COALESCE(ref_agg.refunded_cents, 0)) DESC, e.occurred_on DESC, e.created_at DESC
    LIMIT 3;
    `,
    rangeParams,
  );
  const topNonProjectExpenses = nonProjectTopRows
    .map(mapEntryListRow)
    .filter(item => item.netCostCents > 0);

  const breakdownRows = await conn.getAllAsync<{
    project_id: string | null;
    project_name: string | null;
    project_archived_at: number | null;
    net_expense_cents: number;
    expense_count: number;
  }>(
    `
    SELECT
      ef.effective_project_id AS project_id,
      p.name AS project_name,
      p.archived_at AS project_archived_at,
      COALESCE(SUM(ef.cost_delta), 0) AS net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'expense' THEN 1 ELSE 0 END), 0) AS expense_count
    FROM entry_effects AS ef
    LEFT JOIN projects AS p ON p.id = ef.effective_project_id
    WHERE ef.kind IN ('expense', 'refund')
      ${efRangeAnd}
    GROUP BY ef.effective_project_id, p.name, p.archived_at
    ORDER BY net_expense_cents DESC, expense_count DESC, COALESCE(p.name, '') ASC;
    `,
    rangeParams,
  );

  let positiveSlicesTotalCents = 0;
  let crossPeriodRefundOffsetCents = 0;
  const positiveRaw: typeof breakdownRows = [];

  for (const row of breakdownRows) {
    if (row.net_expense_cents > 0) {
      positiveSlicesTotalCents += row.net_expense_cents;
      positiveRaw.push(row);
    } else if (row.net_expense_cents < 0) {
      crossPeriodRefundOffsetCents += -row.net_expense_cents;
    }
  }

  const slices: ExpenseBreakdownSlice[] = positiveRaw.map(row => ({
    projectId: row.project_id,
    name: row.project_id === null ? '非项目' : (row.project_name ?? '未命名项目'),
    isArchived: row.project_archived_at !== null,
    netExpenseCents: row.net_expense_cents,
    expenseCount: row.expense_count,
    sharePercent:
      positiveSlicesTotalCents > 0
        ? Math.round((row.net_expense_cents / positiveSlicesTotalCents) * 100)
        : 0,
  }));

  const monthBuckets = getRecentMonthBuckets(todayStr, 6);
  const trendStart = monthBuckets[0].startDate;
  const trendEnd = monthBuckets[monthBuckets.length - 1].endDate;

  const trendRows = await conn.getAllAsync<{
    month_key: string;
    net_expense_cents: number;
    project_net_expense_cents: number;
    non_project_net_expense_cents: number;
    expense_cents: number;
    refund_cents: number;
    income_cents: number;
    entry_count: number;
  }>(
    `
    SELECT
      substr(ef.occurred_on, 1, 7) AS month_key,
      COALESCE(SUM(ef.cost_delta), 0) AS net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NOT NULL THEN ef.cost_delta ELSE 0 END), 0) AS project_net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.effective_project_id IS NULL THEN ef.cost_delta ELSE 0 END), 0) AS non_project_net_expense_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'expense' THEN e.amount_cents ELSE 0 END), 0) AS expense_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'refund' THEN e.amount_cents ELSE 0 END), 0) AS refund_cents,
      COALESCE(SUM(CASE WHEN ef.kind = 'income' THEN e.amount_cents ELSE 0 END), 0) AS income_cents,
      COUNT(*) AS entry_count
    FROM entry_effects AS ef
    JOIN entries AS e ON e.id = ef.id
    WHERE ef.occurred_on >= ? AND ef.occurred_on <= ?
    GROUP BY substr(ef.occurred_on, 1, 7);
    `,
    [trendStart, trendEnd],
  );

  const trendByMonth = new Map(trendRows.map(r => [r.month_key, r]));
  const monthlyTrend: MonthlyExpensePoint[] = monthBuckets.map(bucket => {
    const matched = trendByMonth.get(bucket.monthKey);
    return {
      monthKey: bucket.monthKey,
      label: bucket.label,
      netExpenseCents: matched?.net_expense_cents ?? 0,
      projectNetExpenseCents: matched?.project_net_expense_cents ?? 0,
      nonProjectNetExpenseCents: matched?.non_project_net_expense_cents ?? 0,
      expenseCents: matched?.expense_cents ?? 0,
      refundCents: matched?.refund_cents ?? 0,
      incomeCents: matched?.income_cents ?? 0,
      entryCount: matched?.entry_count ?? 0,
    };
  });

  const openedMonthKey = ledger.openedOn.slice(0, 7);
  const eligibleMonths = monthlyTrend.filter(m => m.monthKey >= openedMonthKey);
  const avgSample = eligibleMonths.length > 0 ? eligibleMonths : monthlyTrend;
  const avgSum = avgSample.reduce((sum, m) => sum + Math.max(0, m.netExpenseCents), 0);
  const avgProjectSum = avgSample.reduce(
    (sum, m) => sum + Math.max(0, m.projectNetExpenseCents),
    0,
  );
  const avgNonProjectSum = avgSample.reduce(
    (sum, m) => sum + Math.max(0, m.nonProjectNetExpenseCents),
    0,
  );
  const averageMonthlyNetExpenseCents =
    avgSample.length > 0 ? Math.round(avgSum / avgSample.length) : 0;
  const averageProjectMonthlyNetExpenseCents =
    avgSample.length > 0 ? Math.round(avgProjectSum / avgSample.length) : 0;
  const averageNonProjectMonthlyNetExpenseCents =
    avgSample.length > 0 ? Math.round(avgNonProjectSum / avgSample.length) : 0;

  const expenseCents = periodRow?.expense_cents ?? 0;
  const refundCents = periodRow?.refund_cents ?? 0;

  return {
    currency: ledger.currency,
    period,
    startDate,
    endDate,
    expenseCents,
    refundCents,
    netExpenseCents: expenseCents - refundCents,
    incomeCents: periodRow?.income_cents ?? 0,
    expenseCount: periodRow?.expense_count ?? 0,
    refundCount: periodRow?.refund_count ?? 0,
    projectsNetExpenseCents: periodRow?.projects_net_expense_cents ?? 0,
    projectsExpenseCount: periodRow?.projects_expense_count ?? 0,
    nonProjectNetExpenseCents: periodRow?.non_project_net_expense_cents ?? 0,
    nonProjectExpenseCount: periodRow?.non_project_expense_count ?? 0,
    topNonProjectExpenses,
    slices,
    positiveSlicesTotalCents,
    crossPeriodRefundOffsetCents,
    monthlyTrend,
    averageMonthlyNetExpenseCents,
    averageProjectMonthlyNetExpenseCents,
    averageNonProjectMonthlyNetExpenseCents,
    averageMonthCount: avgSample.length,
  };
}

export async function listRooms(conn: SqlConnection): Promise<RoomRecord[]> {
  const rows = await conn.getAllAsync<RoomRow>(
    'SELECT id, name, sort_order, created_at, updated_at FROM rooms ORDER BY sort_order ASC, created_at ASC, id ASC;',
  );
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function listUsedRoomNames(conn: SqlConnection): Promise<string[]> {
  const rows = await conn.getAllAsync<{ room_name: string }>(
    'SELECT DISTINCT room_name FROM entries WHERE room_name IS NOT NULL ORDER BY room_name ASC;',
  );
  return rows.map(r => r.room_name);
}

export async function getRevenueAnalytics(
  conn: SqlConnection,
  period: DatePreset = 'thisMonth',
  todayStr: string = getTodayDateString(),
): Promise<RevenueAnalytics | null> {
  const ledger = await getLedgerConfig(conn);
  if (!ledger) return null;

  const { startDate, endDate } = resolveDatePresetRange(period, todayStr);
  const conditions: string[] = ["kind = 'income'"];
  const params: SqlBindValue[] = [];
  if (startDate) {
    conditions.push('occurred_on >= ?');
    params.push(startDate);
  }
  if (endDate) {
    conditions.push('occurred_on <= ?');
    params.push(endDate);
  }
  const whereSql = `WHERE ${conditions.join(' AND ')}`;

  const summaryRow = await conn.getFirstAsync<{
    total_income_cents: number;
    income_count: number;
    session_count: number;
    total_duration_minutes: number;
  }>(
    `
    SELECT
      COALESCE(SUM(amount_cents), 0) AS total_income_cents,
      COUNT(*) AS income_count,
      COUNT(CASE WHEN room_name IS NOT NULL OR check_in_time IS NOT NULL THEN 1 END) AS session_count,
      COALESCE(SUM(duration_minutes), 0) AS total_duration_minutes
    FROM entries
    ${whereSql};
    `,
    params,
  );

  const totalIncomeCents = summaryRow?.total_income_cents ?? 0;
  const incomeCount = summaryRow?.income_count ?? 0;
  const sessionCount = summaryRow?.session_count ?? 0;
  const totalDurationMinutes = summaryRow?.total_duration_minutes ?? 0;

  const channelRows = await conn.getAllAsync<{
    payment_channel: string | null;
    income_cents: number;
    entry_count: number;
  }>(
    `
    SELECT
      payment_channel,
      COALESCE(SUM(amount_cents), 0) AS income_cents,
      COUNT(*) AS entry_count
    FROM entries
    ${whereSql}
    GROUP BY payment_channel;
    `,
    params,
  );

  const channelByKey = new Map<PaymentChannel | null, { incomeCents: number; entryCount: number }>();
  for (const row of channelRows) {
    const key: PaymentChannel | null = isPaymentChannel(row.payment_channel)
      ? row.payment_channel
      : null;
    const prev = channelByKey.get(key) ?? { incomeCents: 0, entryCount: 0 };
    channelByKey.set(key, {
      incomeCents: prev.incomeCents + row.income_cents,
      entryCount: prev.entryCount + row.entry_count,
    });
  }

  const channels: RevenueChannelSummary[] = PAYMENT_CHANNELS.map(channel => {
    const stats = channelByKey.get(channel) ?? { incomeCents: 0, entryCount: 0 };
    return {
      channel,
      label: paymentChannelLabel(channel),
      incomeCents: stats.incomeCents,
      entryCount: stats.entryCount,
      sharePercent:
        totalIncomeCents > 0 ? Math.round((stats.incomeCents / totalIncomeCents) * 100) : 0,
      colorToken: CHANNEL_COLOR_MAP[channel],
    };
  });

  const legacyNullChannel = channelByKey.get(null);
  if (legacyNullChannel && (legacyNullChannel.incomeCents > 0 || legacyNullChannel.entryCount > 0)) {
    channels.push({
      channel: null,
      label: '未指定渠道（历史）',
      incomeCents: legacyNullChannel.incomeCents,
      entryCount: legacyNullChannel.entryCount,
      sharePercent:
        totalIncomeCents > 0
          ? Math.round((legacyNullChannel.incomeCents / totalIncomeCents) * 100)
          : 0,
      colorToken: 'gray',
    });
  }

  const roomRows = await conn.getAllAsync<{
    room_name: string | null;
    income_cents: number;
    entry_count: number;
    session_count: number;
    total_duration_minutes: number;
  }>(
    `
    SELECT
      room_name,
      COALESCE(SUM(amount_cents), 0) AS income_cents,
      COUNT(*) AS entry_count,
      COUNT(CASE WHEN room_name IS NOT NULL OR check_in_time IS NOT NULL THEN 1 END) AS session_count,
      COALESCE(SUM(duration_minutes), 0) AS total_duration_minutes
    FROM entries
    ${whereSql}
    GROUP BY room_name
    ORDER BY income_cents DESC, entry_count DESC, COALESCE(room_name, '') ASC;
    `,
    params,
  );

  const rooms: RevenueRoomSummary[] = roomRows.map(row => ({
    roomName: row.room_name,
    label: row.room_name === null ? '非包间收入' : formatRoomDisplayLabel(row.room_name),
    incomeCents: row.income_cents,
    entryCount: row.entry_count,
    sessionCount: row.session_count,
    totalDurationMinutes: row.total_duration_minutes,
  }));

  return {
    currency: ledger.currency,
    period,
    startDate,
    endDate,
    totalIncomeCents,
    incomeCount,
    sessionCount,
    totalDurationMinutes,
    channels,
    rooms,
  };
}

export async function exportRawLedgerData(conn: SqlConnection): Promise<{
  ledger: LedgerConfig | null;
  projects: ProjectRecord[];
  rooms: RoomRecord[];
  entries: EntryRecord[];
}> {
  const ledger = await getLedgerConfig(conn);
  const projectRows = await conn.getAllAsync<{
    id: string;
    name: string;
    budget_cents: number;
    archived_at: number | null;
    created_at: number;
    updated_at: number;
  }>('SELECT id, name, budget_cents, archived_at, created_at, updated_at FROM projects ORDER BY created_at ASC, id ASC;');

  const rooms = await listRooms(conn);

  const entryRows = await conn.getAllAsync<{
    id: string;
    kind: EntryKind;
    title: string;
    amount_cents: number;
    project_id: string | null;
    refund_of: string | null;
    quantity: number;
    merchant: string | null;
    note: string | null;
    occurred_on: string;
    created_at: number;
    updated_at: number;
    original_currency: string | null;
    original_amount_cents: number | null;
    exchange_rate: string | null;
    payment_channel: string | null;
    room_name: string | null;
    check_in_time: string | null;
    check_out_time: string | null;
    duration_minutes: number | null;
  }>(
    'SELECT id, kind, title, amount_cents, project_id, refund_of, quantity, merchant, note, occurred_on, created_at, updated_at, original_currency, original_amount_cents, exchange_rate, payment_channel, room_name, check_in_time, check_out_time, duration_minutes FROM entries ORDER BY occurred_on ASC, created_at ASC, id ASC;',
  );

  return {
    ledger,
    projects: projectRows.map(r => ({
      id: r.id,
      name: r.name,
      budgetCents: r.budget_cents,
      archivedAt: r.archived_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
    rooms,
    entries: entryRows.map(r => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      amountCents: r.amount_cents,
      projectId: r.project_id,
      refundOf: r.refund_of,
      quantity: r.quantity,
      merchant: r.merchant,
      note: r.note,
      occurredOn: r.occurred_on,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      originalCurrency: isSupportedCurrency(r.original_currency) ? r.original_currency : null,
      originalAmountCents: r.original_amount_cents ?? null,
      exchangeRate: r.exchange_rate ?? null,
      paymentChannel: isPaymentChannel(r.payment_channel) ? r.payment_channel : null,
      roomName: r.room_name ?? null,
      checkInTime: r.check_in_time ?? null,
      checkOutTime: r.check_out_time ?? null,
      durationMinutes: r.duration_minutes ?? null,
    })),
  };
}
