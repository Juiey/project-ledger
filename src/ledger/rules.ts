import { type CurrencyCode, DEFAULT_CURRENCY, isSupportedCurrency } from './currencies';
import {
  compareDateStrings,
  computeRoomSessionDuration,
  daysSinceTimestamp,
  formatRelativeBackupTime,
  isValidDateString,
  isValidTimeString,
} from './dates';
import {
  assertValidCents,
  computeUsagePercent,
  formatCents,
  parseExchangeRate,
} from './money';
import {
  type BackupMeta,
  type BackupReminderStatus,
  type EntryKind,
  type ExpenseBreakdownSlice,
  type ExpenseChartSlice,
  type ExpenseSliceColorToken,
  type ForeignCurrencyFields,
  type ImpactPreview,
  type ImpactWarning,
  LedgerError,
  type OptionalForeignCurrencyInput,
  PAYMENT_CHANNELS,
  type PaymentChannel,
  type ProjectImpact,
  type ProjectSummary,
} from './types';

export function normalizeRequiredText(raw: string, label: string, maxLength = 80): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new LedgerError('INVALID_INPUT', `请填写${label}`);
  }
  if (trimmed.length > maxLength) {
    throw new LedgerError('INVALID_INPUT', `${label}不能超过 ${maxLength} 个字符`);
  }
  return trimmed;
}

export function normalizeOptionalText(
  raw: string | null | undefined,
  label: string,
  maxLength = 200,
): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > maxLength) {
    throw new LedgerError('INVALID_INPUT', `${label}不能超过 ${maxLength} 个字符`);
  }
  return trimmed;
}

export function normalizeQuantity(raw: number | undefined): number {
  const qty = raw ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 999_999) {
    throw new LedgerError('INVALID_INPUT', '数量必须为 1 到 999,999 之间的整数');
  }
  return qty;
}

export function normalizeCurrencyCode(raw: unknown, label = '币种'): CurrencyCode {
  if (!isSupportedCurrency(raw)) {
    throw new LedgerError('INVALID_INPUT', `不支持的${label}（${String(raw)}）`);
  }
  return raw;
}

/**
 * Normalizes optional foreign-currency metadata for an entry.
 * When omitted or equal to the ledger base currency, clears all three columns to NULL.
 */
export function normalizeForeignCurrencyFields(
  baseCurrency: CurrencyCode,
  input: OptionalForeignCurrencyInput,
): ForeignCurrencyFields {
  const { originalCurrency, originalAmountCents, exchangeRate } = input;
  if (originalCurrency == null || originalCurrency === baseCurrency) {
    return {
      originalCurrency: null,
      originalAmountCents: null,
      exchangeRate: null,
    };
  }

  const validCurrency = normalizeCurrencyCode(originalCurrency, '原币种');
  if (originalAmountCents == null) {
    throw new LedgerError('INVALID_AMOUNT', '使用外币记账时必须填写原币金额');
  }
  assertValidCents(originalAmountCents, {
    allowZero: false,
    label: '原币金额',
    currency: validCurrency,
  });

  if (exchangeRate == null || typeof exchangeRate !== 'string') {
    throw new LedgerError('INVALID_INPUT', '使用外币记账时必须填写汇率');
  }
  const parsedRate = parseExchangeRate(exchangeRate);
  if (!parsedRate.ok) {
    throw new LedgerError('INVALID_INPUT', parsedRate.error);
  }

  return {
    originalCurrency: validCurrency,
    originalAmountCents,
    exchangeRate: parsedRate.normalized,
  };
}

export function validateOccurredOn(
  occurredOn: string,
  openedOn: string,
  todayStr: string,
): void {
  if (!isValidDateString(occurredOn)) {
    throw new LedgerError('INVALID_DATE', '日期格式无效，请选择有效公历日期');
  }
  if (compareDateStrings(occurredOn, openedOn) < 0) {
    throw new LedgerError('INVALID_DATE', `记账日期不能早于开户日期（${openedOn}）`);
  }
  if (compareDateStrings(occurredOn, todayStr) > 0) {
    throw new LedgerError('INVALID_DATE', `记账日期不能晚于今天（${todayStr}）`);
  }
}

export function validateOpeningDate(
  openedOn: string,
  earliestEntryDate: string | null,
  todayStr: string,
): void {
  if (!isValidDateString(openedOn)) {
    throw new LedgerError('INVALID_DATE', '开户日期无效');
  }
  if (compareDateStrings(openedOn, todayStr) > 0) {
    throw new LedgerError('INVALID_DATE', `开户日期不能晚于今天（${todayStr}）`);
  }
  if (earliestEntryDate && compareDateStrings(openedOn, earliestEntryDate) > 0) {
    throw new LedgerError(
      'INVALID_DATE',
      `已有流水记录，开户日期不能晚于最早流水日期（${earliestEntryDate}）`,
    );
  }
}

export function validateProjectFields(
  name: string,
  budgetCents: number,
  currency: CurrencyCode = DEFAULT_CURRENCY,
): {
  name: string;
  budgetCents: number;
} {
  const cleanName = normalizeRequiredText(name, '项目名称', 40);
  assertValidCents(budgetCents, { allowZero: false, label: '项目预算', currency });
  return { name: cleanName, budgetCents };
}

export function entryKindLabel(kind: EntryKind): string {
  switch (kind) {
    case 'expense':
      return '支出';
    case 'income':
      return '收入';
    case 'refund':
      return '退款';
  }
}

export const CHANNEL_COLOR_MAP: Record<PaymentChannel, ExpenseSliceColorToken> = {
  cash: 'teal',
  wechat: 'green',
  alipay: 'blue',
  douyin: 'pink',
  meituan: 'orange',
};

export function isPaymentChannel(value: unknown): value is PaymentChannel {
  return typeof value === 'string' && (PAYMENT_CHANNELS as readonly string[]).includes(value);
}

export function paymentChannelLabel(channel: PaymentChannel): string {
  switch (channel) {
    case 'cash':
      return '现金';
    case 'wechat':
      return '微信';
    case 'alipay':
      return '支付宝';
    case 'douyin':
      return '抖音团购';
    case 'meituan':
      return '美团';
  }
}

export function isGroupBuyingChannel(channel: PaymentChannel | null | undefined): boolean {
  return channel === 'douyin' || channel === 'meituan';
}

export function normalizePaymentChannel(raw: unknown): PaymentChannel | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  if (isPaymentChannel(raw)) {
    return raw;
  }
  throw new LedgerError('INVALID_INPUT', '不支持的收款渠道');
}

export function normalizeRoomName(raw: string | null | undefined): string | null {
  return normalizeOptionalText(raw, '房间名称', 30);
}

export function normalizeRequiredRoomName(raw: string): string {
  return normalizeRequiredText(raw, '房间名称', 30);
}

export function formatRoomDisplayLabel(roomName: string): string {
  const trimmed = roomName.trim();
  return /[房包室厅桌台]$/.test(trimmed) ? trimmed : `${trimmed}房`;
}

export function generateRoomIncomeTitle(roomName: string): string {
  return `${formatRoomDisplayLabel(roomName)} · 房费`;
}

export function resolveIncomeTitle(rawTitle: string, roomName: string | null): string {
  const trimmed = rawTitle.trim();
  if (trimmed.length > 0) {
    return normalizeRequiredText(trimmed, '收入来源', 80);
  }
  if (roomName !== null) {
    return generateRoomIncomeTitle(roomName);
  }
  throw new LedgerError('INVALID_INPUT', '请填写收入来源');
}

export function normalizeRoomSessionFields(input: {
  checkInTime?: string | null;
  checkOutTime?: string | null;
}): {
  checkInTime: string | null;
  checkOutTime: string | null;
  durationMinutes: number | null;
} {
  const rawIn = input.checkInTime?.trim() ?? '';
  const rawOut = input.checkOutTime?.trim() ?? '';
  if (rawIn.length === 0 && rawOut.length === 0) {
    return {
      checkInTime: null,
      checkOutTime: null,
      durationMinutes: null,
    };
  }
  if (rawIn.length === 0 || rawOut.length === 0) {
    throw new LedgerError('INVALID_INPUT', '请同时填写开房时间与离场时间');
  }
  if (!isValidTimeString(rawIn) || !isValidTimeString(rawOut)) {
    throw new LedgerError('INVALID_INPUT', '时间格式无效，请使用 HH:mm');
  }
  const { durationMinutes } = computeRoomSessionDuration(rawIn, rawOut);
  return {
    checkInTime: rawIn,
    checkOutTime: rawOut,
    durationMinutes,
  };
}

/**
 * Sorts active projects for the Overview screen:
 * 1. Over-budget projects first (largest overrun first)
 * 2. Most recently active (expense or refund) projects next
 * 3. Most recently created projects as tie-breaker
 */
export function sortOverviewProjects(projects: ProjectSummary[]): ProjectSummary[] {
  return projects
    .filter(p => p.archivedAt === null)
    .sort((a, b) => {
      const aOver = a.overBudgetCents > 0 ? 1 : 0;
      const bOver = b.overBudgetCents > 0 ? 1 : 0;
      if (aOver !== bOver) return bOver - aOver;
      if (aOver === 1 && a.overBudgetCents !== b.overBudgetCents) {
        return b.overBudgetCents - a.overBudgetCents;
      }
      const aDate = a.lastOccurredOn ?? '';
      const bDate = b.lastOccurredOn ?? '';
      if (aDate !== bDate) return aDate < bDate ? 1 : -1;
      const aAct = a.lastActivityAt ?? 0;
      const bAct = b.lastActivityAt ?? 0;
      if (aAct !== bAct) return bAct - aAct;
      return b.createdAt - a.createdAt;
    });
}

export function formatBudgetStatusText(
  project: {
    remainingCents: number;
    overBudgetCents: number;
    usagePercent: number;
  },
  currency: CurrencyCode = DEFAULT_CURRENCY,
): string {
  if (project.overBudgetCents > 0) {
    return `超出 ${formatCents(project.overBudgetCents, currency)} · 已用 ${project.usagePercent}%`;
  }
  return `剩余 ${formatCents(project.remainingCents, currency)} · 已用 ${project.usagePercent}%`;
}

/**
 * Builds an impact preview and consolidated warning list.
 * Refunds that decrease project cost and increase cash never trigger an over-budget confirmation.
 */
export function buildImpactPreview(params: {
  currency?: CurrencyCode;
  currentBalanceCents: number;
  balanceDeltaCents: number;
  projectChanges: Array<{
    projectId: string;
    projectName: string;
    budgetCents: number;
    currentCostCents: number;
    costDeltaCents: number;
    currentIncomeCents?: number;
    incomeDeltaCents?: number;
  }>;
}): ImpactPreview {
  const currency = params.currency ?? DEFAULT_CURRENCY;
  const projectedBalanceCents = params.currentBalanceCents + params.balanceDeltaCents;
  const cashShortfallCents = projectedBalanceCents < 0 ? -projectedBalanceCents : 0;
  const warnings: ImpactWarning[] = [];

  const affectedProjects: ProjectImpact[] = params.projectChanges.map(change => {
    const projectedCostCents = change.currentCostCents + change.costDeltaCents;
    const projectedRemainingCents = change.budgetCents - projectedCostCents;
    const overBudgetCents = projectedRemainingCents < 0 ? -projectedRemainingCents : 0;
    const usagePercent = computeUsagePercent(projectedCostCents, change.budgetCents);

    const currentIncomeCents = change.currentIncomeCents ?? 0;
    const incomeDeltaCents = change.incomeDeltaCents ?? 0;
    const projectedIncomeCents = currentIncomeCents + incomeDeltaCents;
    const currentNetProfitCents = currentIncomeCents - change.currentCostCents;
    const projectedNetProfitCents = projectedIncomeCents - projectedCostCents;

    if (change.costDeltaCents > 0 && overBudgetCents > 0) {
      warnings.push({
        kind: 'over_budget',
        projectId: change.projectId,
        projectName: change.projectName,
        amountCents: overBudgetCents,
        message: `“${change.projectName}”将超出预算 ${formatCents(overBudgetCents, currency)}（已用 ${usagePercent}%）`,
      });
    }

    return {
      projectId: change.projectId,
      projectName: change.projectName,
      budgetCents: change.budgetCents,
      currentCostCents: change.currentCostCents,
      projectedCostCents,
      projectedRemainingCents,
      overBudgetCents,
      usagePercent,
      currentIncomeCents,
      projectedIncomeCents,
      currentNetProfitCents,
      projectedNetProfitCents,
      incomeDeltaCents,
    };
  });

  if (params.balanceDeltaCents < 0 && cashShortfallCents > 0) {
    warnings.push({
      kind: 'negative_balance',
      amountCents: cashShortfallCents,
      message: `资金余额将为负，资金缺口 ${formatCents(cashShortfallCents, currency)}`,
    });
  }

  return {
    currency,
    currentBalanceCents: params.currentBalanceCents,
    projectedBalanceCents,
    balanceDeltaCents: params.balanceDeltaCents,
    cashShortfallCents,
    affectedProjects,
    warnings,
    requiresConfirmation: warnings.length > 0,
  };
}

export function assertLedgerAccountingIdentity(stats: {
  openingCents: number;
  totalIncomeCents: number;
  totalExpenseCents: number;
  totalRefundCents: number;
  allProjectsNetCostCents: number;
  nonProjectNetExpenseCents: number;
  balanceCents: number;
}): void {
  const byCashFlow =
    stats.openingCents + stats.totalIncomeCents + stats.totalRefundCents - stats.totalExpenseCents;
  const byAllocation =
    stats.openingCents +
    stats.totalIncomeCents -
    stats.allProjectsNetCostCents -
    stats.nonProjectNetExpenseCents;

  if (stats.balanceCents !== byCashFlow || stats.balanceCents !== byAllocation) {
    throw new LedgerError(
      'CONSISTENCY_ERROR',
      `账本余额校验不一致：余额 ${stats.balanceCents}，收付法 ${byCashFlow}，归属法 ${byAllocation}`,
    );
  }
}

const PROJECT_SLICE_COLORS: readonly ExpenseSliceColorToken[] = [
  'blue',
  'teal',
  'orange',
  'indigo',
  'pink',
  'green',
];

/**
 * Prepares positive expense breakdown slices for donut rendering:
 * - Shows up to 6 slices directly (no redundant "其余 1 项" bucket)
 * - When more than 6 buckets exist, keeps the top 5 and merges the rest into "其余 N 项"
 * - Assigns deterministic semantic color tokens ('purple' for non-project, 'gray' for grouped others)
 */
export function buildExpenseChartSlices(slices: ExpenseBreakdownSlice[]): ExpenseChartSlice[] {
  const positive = slices.filter(s => s.netExpenseCents > 0);
  if (positive.length === 0) {
    return [];
  }

  const totalCents = positive.reduce((sum, s) => sum + s.netExpenseCents, 0);
  const shouldGroup = positive.length > 6;
  const primary = shouldGroup ? positive.slice(0, 5) : positive;
  const rest = shouldGroup ? positive.slice(5) : [];

  let projectColorIdx = 0;
  const chartSlices: ExpenseChartSlice[] = primary.map(slice => {
    const isNonProject = slice.projectId === null;
    const colorToken: ExpenseSliceColorToken = isNonProject
      ? 'purple'
      : PROJECT_SLICE_COLORS[projectColorIdx++ % PROJECT_SLICE_COLORS.length];
    return {
      key: slice.projectId ?? '__non_project__',
      projectId: slice.projectId,
      isOther: false,
      otherCount: 0,
      name: slice.name,
      isArchived: slice.isArchived,
      netExpenseCents: slice.netExpenseCents,
      expenseCount: slice.expenseCount,
      sharePercent: totalCents > 0 ? Math.round((slice.netExpenseCents / totalCents) * 100) : 0,
      colorToken,
    };
  });

  if (rest.length > 0) {
    const otherCents = rest.reduce((sum, s) => sum + s.netExpenseCents, 0);
    const otherExpenseCount = rest.reduce((sum, s) => sum + s.expenseCount, 0);
    chartSlices.push({
      key: '__other__',
      projectId: null,
      isOther: true,
      otherCount: rest.length,
      name: `其余 ${rest.length} 项`,
      isArchived: false,
      netExpenseCents: otherCents,
      expenseCount: otherExpenseCount,
      sharePercent: totalCents > 0 ? Math.round((otherCents / totalCents) * 100) : 0,
      colorToken: 'gray',
    });
  }

  return chartSlices;
}

export function formatSliceSharePercent(sharePercent: number, netExpenseCents: number): string {
  if (netExpenseCents <= 0) return '0%';
  if (sharePercent <= 0) return '<1%';
  return `${sharePercent}%`;
}

/**
 * Builds the top-level 2-slice comparison ("项目支出" vs "非项目支出") for donut charts.
 * Ensures percentages sum to 100% cleanly when both buckets are positive.
 */
export function buildScopeComparisonSlices(params: {
  projectsNetExpenseCents: number;
  projectsExpenseCount: number;
  nonProjectNetExpenseCents: number;
  nonProjectExpenseCount: number;
}): ExpenseChartSlice[] {
  const projCents = Math.max(0, params.projectsNetExpenseCents);
  const nonProjCents = Math.max(0, params.nonProjectNetExpenseCents);
  const total = projCents + nonProjCents;
  if (total <= 0) return [];

  const slices: ExpenseChartSlice[] = [];
  if (projCents > 0 && nonProjCents > 0) {
    const projShare = Math.round((projCents / total) * 100);
    const nonProjShare = Math.max(0, 100 - projShare);
    slices.push({
      key: '__scope_projects__',
      projectId: null,
      isOther: false,
      otherCount: 0,
      name: '项目支出',
      isArchived: false,
      netExpenseCents: projCents,
      expenseCount: params.projectsExpenseCount,
      sharePercent: projShare,
      colorToken: 'blue',
    });
    slices.push({
      key: '__scope_non_project__',
      projectId: null,
      isOther: false,
      otherCount: 0,
      name: '非项目支出',
      isArchived: false,
      netExpenseCents: nonProjCents,
      expenseCount: params.nonProjectExpenseCount,
      sharePercent: nonProjShare,
      colorToken: 'purple',
    });
  } else if (projCents > 0) {
    slices.push({
      key: '__scope_projects__',
      projectId: null,
      isOther: false,
      otherCount: 0,
      name: '项目支出',
      isArchived: false,
      netExpenseCents: projCents,
      expenseCount: params.projectsExpenseCount,
      sharePercent: 100,
      colorToken: 'blue',
    });
  } else {
    slices.push({
      key: '__scope_non_project__',
      projectId: null,
      isOther: false,
      otherCount: 0,
      name: '非项目支出',
      isArchived: false,
      netExpenseCents: nonProjCents,
      expenseCount: params.nonProjectExpenseCount,
      sharePercent: 100,
      colorToken: 'purple',
    });
  }

  return slices;
}

export function evaluateBackupReminder(
  meta: BackupMeta | null,
  currentEntryCount: number,
  nowMs: number = Date.now(),
): BackupReminderStatus {
  if (currentEntryCount <= 0) {
    return {
      shouldRemind: false,
      statusText: meta ? formatRelativeBackupTime(meta.lastExportedAt, nowMs) : '暂无流水',
      detailText: '导出后会打开系统分享面板，请选择“存储到文件”保存到 iCloud 云盘或安全位置。',
      daysSinceLastExport: meta ? daysSinceTimestamp(meta.lastExportedAt, nowMs) : null,
      newEntriesSinceLastExport: 0,
    };
  }

  if (!meta) {
    const shouldRemind = currentEntryCount >= 3;
    return {
      shouldRemind,
      statusText: '尚未备份',
      detailText: shouldRemind
        ? `当前已有 ${currentEntryCount} 笔流水且尚未导出备份，建议导出一份到 iCloud 云盘，防止重装或换机丢失数据。`
        : '导出后会打开系统分享面板，请选择“存储到文件”保存到 iCloud 云盘。恢复备份前会自动留存一份旧账本地快照。',
      daysSinceLastExport: null,
      newEntriesSinceLastExport: currentEntryCount,
    };
  }

  const days = daysSinceTimestamp(meta.lastExportedAt, nowMs);
  const newEntries = Math.max(0, currentEntryCount - meta.lastExportedEntryCount);
  const timeText = formatRelativeBackupTime(meta.lastExportedAt, nowMs);
  const overdueDays = Number.isFinite(days) && days >= 7;
  const manyNewEntries = newEntries >= 15;
  const shouldRemind = overdueDays || manyNewEntries;

  let detailText: string;
  if (overdueDays && newEntries > 0) {
    detailText = `距上次导出已过 ${days} 天，且新增了 ${newEntries} 笔流水，建议顺手导出一份存到 iCloud 云盘。`;
  } else if (overdueDays) {
    detailText = `距上次导出已过 ${days} 天，建议定期导出一份到 iCloud 云盘备用。`;
  } else if (manyNewEntries) {
    detailText = `上次备份后新增了 ${newEntries} 笔流水，建议再导出一份最新备份存到 iCloud 云盘。`;
  } else if (newEntries > 0) {
    detailText = `上次备份后新增 ${newEntries} 笔流水。导出时请在分享面板点“存储到文件”确认保存。`;
  } else {
    detailText = '已为最新记录导出过备份。恢复备份前会自动留存一份旧账本地快照。';
  }

  return {
    shouldRemind,
    statusText: newEntries > 0 ? `${timeText} · 新增 ${newEntries} 笔` : timeText,
    detailText,
    daysSinceLastExport: Number.isFinite(days) ? days : null,
    newEntriesSinceLastExport: newEntries,
  };
}
