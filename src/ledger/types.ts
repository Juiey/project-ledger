import { type CurrencyCode } from './currencies';
import { type DatePreset } from './dates';

export type EntryKind = 'expense' | 'income' | 'refund';

export const PAYMENT_CHANNELS = ['cash', 'wechat', 'alipay', 'douyin', 'meituan'] as const;
export type PaymentChannel = (typeof PAYMENT_CHANNELS)[number];

export type RoomRecord = {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type LedgerConfig = {
  id: 1;
  openingCents: number;
  openedOn: string;
  currency: CurrencyCode;
};

export type ProjectRecord = {
  id: string;
  name: string;
  budgetCents: number;
  archivedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

export type ProjectSummary = ProjectRecord & {
  costCents: number;
  remainingCents: number;
  overBudgetCents: number;
  usagePercent: number;
  progressValue: number;
  expenseCount: number;
  incomeCents: number;
  incomeCount: number;
  netProfitCents: number;
  paybackPercent: number;
  paybackProgressValue: number;
  lastOccurredOn: string | null;
  lastActivityAt: number | null;
};

export type ForeignCurrencyFields = {
  originalCurrency: CurrencyCode | null;
  originalAmountCents: number | null;
  exchangeRate: string | null;
};

export type EntryRecord = ForeignCurrencyFields & {
  id: string;
  kind: EntryKind;
  title: string;
  amountCents: number;
  projectId: string | null;
  refundOf: string | null;
  quantity: number;
  merchant: string | null;
  note: string | null;
  occurredOn: string;
  createdAt: number;
  updatedAt: number;
  paymentChannel: PaymentChannel | null;
  roomName: string | null;
  checkInTime: string | null;
  checkOutTime: string | null;
  durationMinutes: number | null;
};

export type EntryListItem = EntryRecord & {
  effectiveProjectId: string | null;
  effectiveProjectName: string | null;
  effectiveProjectArchived: boolean;
  cashDeltaCents: number;
  costDeltaCents: number;
  incomeDeltaCents: number;
  refundedCents: number;
  netCostCents: number;
  refundCount: number;
  isFullyRefunded: boolean;
  originalTitle: string | null;
  originalAmountCentsOfParent: number | null;
  originalOccurredOn: string | null;
};

export type EntryDetail = {
  entry: EntryListItem;
  originalEntry: EntryListItem | null;
  refunds: EntryListItem[];
  refundableRemainingCents: number;
};

export type LedgerOverview = {
  ledger: LedgerConfig;
  balanceCents: number;
  totalIncomeCents: number;
  totalExpenseCents: number;
  totalRefundCents: number;
  netExpenseCents: number;
  allProjectsNetCostCents: number;
  nonProjectNetExpenseCents: number;
  activeProjectsRemainingCents: number;
  unallocatedCashCents: number;
  activeProjectsCount: number;
  archivedProjectsCount: number;
  entryCount: number;
  topProjects: ProjectSummary[];
  recentEntries: EntryListItem[];
};

export type ProjectImpact = {
  projectId: string;
  projectName: string;
  budgetCents: number;
  currentCostCents: number;
  projectedCostCents: number;
  projectedRemainingCents: number;
  overBudgetCents: number;
  usagePercent: number;
  currentIncomeCents: number;
  projectedIncomeCents: number;
  currentNetProfitCents: number;
  projectedNetProfitCents: number;
  incomeDeltaCents: number;
};

export type ImpactWarning = {
  kind: 'over_budget' | 'negative_balance';
  message: string;
  projectId?: string;
  projectName?: string;
  amountCents: number;
};

export type ImpactPreview = {
  currency: CurrencyCode;
  currentBalanceCents: number;
  projectedBalanceCents: number;
  balanceDeltaCents: number;
  cashShortfallCents: number;
  affectedProjects: ProjectImpact[];
  warnings: ImpactWarning[];
  requiresConfirmation: boolean;
};

export type EntryScopeFilter = 'all' | 'project' | 'nonProject';

export type EntryFilter = {
  search?: string;
  kind?: EntryKind | 'all';
  /** High-level scope filter: all entries, project-only entries, or non-project entries */
  scope?: EntryScopeFilter;
  /** undefined = all entries, null = non-project only, string = specific project */
  projectId?: string | null;
  paymentChannel?: PaymentChannel | 'all';
  /** undefined = all rooms, null = non-room entries only, string = exact roomName */
  roomName?: string | null;
  startDate?: string | null;
  endDate?: string | null;
};

export type EntryPageCursor = {
  occurredOn: string;
  createdAt: number;
  id: string;
};

export type FilteredEntriesResult = {
  items: EntryListItem[];
  nextCursor: EntryPageCursor | null;
  hasMore: boolean;
  totalCount: number;
  filteredIncomeCents: number;
  filteredExpenseCents: number;
  filteredRefundCents: number;
  filteredNetCashDeltaCents: number;
};

export type ExpenseSliceColorToken =
  | 'blue'
  | 'teal'
  | 'orange'
  | 'indigo'
  | 'pink'
  | 'green'
  | 'purple'
  | 'gray';

export type ExpenseBreakdownSlice = {
  /** Project ID, or null for non-project expenses */
  projectId: string | null;
  name: string;
  isArchived: boolean;
  netExpenseCents: number;
  expenseCount: number;
  /** Rounded integer share (0..100) of positiveSlicesTotalCents */
  sharePercent: number;
};

export type ExpenseChartSlice = {
  key: string;
  projectId: string | null;
  isOther: boolean;
  otherCount: number;
  name: string;
  isArchived: boolean;
  netExpenseCents: number;
  expenseCount: number;
  sharePercent: number;
  colorToken: ExpenseSliceColorToken;
};

export type MonthlyExpensePoint = {
  monthKey: string;
  label: string;
  netExpenseCents: number;
  projectNetExpenseCents: number;
  nonProjectNetExpenseCents: number;
  expenseCents: number;
  refundCents: number;
  incomeCents: number;
  entryCount: number;
};

export type ExpenseAnalytics = {
  currency: CurrencyCode;
  period: DatePreset;
  startDate: string | null;
  endDate: string | null;
  expenseCents: number;
  refundCents: number;
  netExpenseCents: number;
  incomeCents: number;
  expenseCount: number;
  refundCount: number;
  projectsNetExpenseCents: number;
  projectsExpenseCount: number;
  nonProjectNetExpenseCents: number;
  nonProjectExpenseCount: number;
  topNonProjectExpenses: EntryListItem[];
  slices: ExpenseBreakdownSlice[];
  positiveSlicesTotalCents: number;
  crossPeriodRefundOffsetCents: number;
  monthlyTrend: MonthlyExpensePoint[];
  averageMonthlyNetExpenseCents: number;
  averageProjectMonthlyNetExpenseCents: number;
  averageNonProjectMonthlyNetExpenseCents: number;
  averageMonthCount: number;
};

export type RevenueChannelSummary = {
  channel: PaymentChannel | null;
  label: string;
  incomeCents: number;
  entryCount: number;
  sharePercent: number;
  colorToken: ExpenseSliceColorToken;
};

export type RevenueRoomSummary = {
  roomName: string | null;
  label: string;
  incomeCents: number;
  entryCount: number;
  sessionCount: number;
  totalDurationMinutes: number;
};

export type RevenueAnalytics = {
  currency: CurrencyCode;
  period: DatePreset;
  startDate: string | null;
  endDate: string | null;
  totalIncomeCents: number;
  incomeCount: number;
  sessionCount: number;
  totalDurationMinutes: number;
  channels: RevenueChannelSummary[];
  rooms: RevenueRoomSummary[];
};

export type BackupMeta = {
  lastExportedAt: string;
  lastExportedFileName: string;
  lastExportedEntryCount: number;
  lastExportedProjectCount: number;
};

export type BackupReminderStatus = {
  shouldRemind: boolean;
  statusText: string;
  detailText: string;
  daysSinceLastExport: number | null;
  newEntriesSinceLastExport: number;
};

export type CreateProjectInput = {
  id?: string;
  name: string;
  budgetCents: number;
};

export type UpdateProjectInput = {
  id: string;
  name: string;
  budgetCents: number;
};

export type CreateRoomInput = {
  id?: string;
  name: string;
};

export type UpdateRoomInput = {
  id: string;
  name: string;
};

export type OptionalForeignCurrencyInput = {
  originalCurrency?: CurrencyCode | null;
  originalAmountCents?: number | null;
  exchangeRate?: string | null;
};

export type SaveExpenseInput = OptionalForeignCurrencyInput & {
  id: string;
  title: string;
  amountCents: number;
  projectId: string | null;
  quantity?: number;
  merchant?: string | null;
  note?: string | null;
  occurredOn: string;
  /** When true, selecting an earlier valid past date automatically pulls ledger.openedOn back inside the same transaction. */
  autoExtendOpenedOn?: boolean;
};

export type SaveIncomeInput = OptionalForeignCurrencyInput & {
  id: string;
  title: string;
  amountCents: number;
  projectId?: string | null;
  paymentChannel?: PaymentChannel | null;
  roomName?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  merchant?: string | null;
  note?: string | null;
  occurredOn: string;
  /** When true, selecting an earlier valid past date automatically pulls ledger.openedOn back inside the same transaction. */
  autoExtendOpenedOn?: boolean;
};

export type SaveRefundInput = OptionalForeignCurrencyInput & {
  id: string;
  refundOf: string;
  title: string;
  amountCents: number;
  note?: string | null;
  occurredOn: string;
};

export type UpdateEntryInput = OptionalForeignCurrencyInput & {
  id: string;
  title: string;
  amountCents: number;
  projectId?: string | null;
  paymentChannel?: PaymentChannel | null;
  roomName?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  quantity?: number;
  merchant?: string | null;
  note?: string | null;
  occurredOn: string;
  /** When true (for expense/income), moving occurredOn earlier than ledger.openedOn automatically pulls openedOn back. */
  autoExtendOpenedOn?: boolean;
};

export type BackupDocumentV3 = {
  format: 'project-ledger-backup';
  version: 3;
  exportedAt: string;
  currency: CurrencyCode;
  ledger: LedgerConfig;
  projects: ProjectRecord[];
  rooms: RoomRecord[];
  entries: EntryRecord[];
};

export type BackupDocumentV2 = {
  format: 'project-ledger-backup';
  version: 2;
  exportedAt: string;
  currency: CurrencyCode;
  ledger: LedgerConfig;
  projects: ProjectRecord[];
  entries: EntryRecord[];
};

/** Backward-compatible alias for exported backup payload. */
export type BackupDocumentV1 = BackupDocumentV2;

export type ValidatedBackupSummary = {
  document: BackupDocumentV3;
  currency: CurrencyCode;
  exportedAt: string;
  openedOn: string;
  openingCents: number;
  projectCount: number;
  activeProjectCount: number;
  archivedProjectCount: number;
  roomCount: number;
  entryCount: number;
  expectedBalanceCents: number;
  totalIncomeCents: number;
  netExpenseCents: number;
};

export type LedgerErrorCode =
  | 'NOT_INITIALIZED'
  | 'ALREADY_INITIALIZED'
  | 'INVALID_AMOUNT'
  | 'INVALID_DATE'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'PROJECT_ARCHIVED'
  | 'REFUND_EXCEEDS_ORIGINAL'
  | 'REFUND_BEFORE_ORIGINAL'
  | 'HAS_LINKED_REFUNDS'
  | 'CONFLICT'
  | 'INVALID_BACKUP'
  | 'CONSISTENCY_ERROR';

export class LedgerError extends Error {
  readonly code: LedgerErrorCode;

  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = 'LedgerError';
    this.code = code;
  }
}
