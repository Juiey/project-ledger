export type EntryKind = 'expense' | 'income' | 'refund';

export type LedgerConfig = {
  id: 1;
  openingCents: number;
  openedOn: string;
  currency: 'CNY';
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
  lastOccurredOn: string | null;
  lastActivityAt: number | null;
};

export type EntryRecord = {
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
};

export type EntryListItem = EntryRecord & {
  effectiveProjectId: string | null;
  effectiveProjectName: string | null;
  effectiveProjectArchived: boolean;
  cashDeltaCents: number;
  costDeltaCents: number;
  refundedCents: number;
  netCostCents: number;
  refundCount: number;
  isFullyRefunded: boolean;
  originalTitle: string | null;
  originalAmountCents: number | null;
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
};

export type ImpactWarning = {
  kind: 'over_budget' | 'negative_balance';
  message: string;
  projectId?: string;
  projectName?: string;
  amountCents: number;
};

export type ImpactPreview = {
  currentBalanceCents: number;
  projectedBalanceCents: number;
  balanceDeltaCents: number;
  cashShortfallCents: number;
  affectedProjects: ProjectImpact[];
  warnings: ImpactWarning[];
  requiresConfirmation: boolean;
};

export type EntryFilter = {
  search?: string;
  kind?: EntryKind | 'all';
  /** undefined = all entries, null = non-project only, string = specific project */
  projectId?: string | null;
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

export type SaveExpenseInput = {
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

export type SaveIncomeInput = {
  id: string;
  title: string;
  amountCents: number;
  merchant?: string | null;
  note?: string | null;
  occurredOn: string;
  /** When true, selecting an earlier valid past date automatically pulls ledger.openedOn back inside the same transaction. */
  autoExtendOpenedOn?: boolean;
};

export type SaveRefundInput = {
  id: string;
  refundOf: string;
  title: string;
  amountCents: number;
  note?: string | null;
  occurredOn: string;
};

export type UpdateEntryInput = {
  id: string;
  title: string;
  amountCents: number;
  projectId?: string | null;
  quantity?: number;
  merchant?: string | null;
  note?: string | null;
  occurredOn: string;
  /** When true (for expense/income), moving occurredOn earlier than ledger.openedOn automatically pulls openedOn back. */
  autoExtendOpenedOn?: boolean;
};

export type BackupDocumentV1 = {
  format: 'project-ledger-backup';
  version: 1;
  exportedAt: string;
  currency: 'CNY';
  ledger: LedgerConfig;
  projects: ProjectRecord[];
  entries: EntryRecord[];
};

export type ValidatedBackupSummary = {
  document: BackupDocumentV1;
  exportedAt: string;
  openedOn: string;
  openingCents: number;
  projectCount: number;
  activeProjectCount: number;
  archivedProjectCount: number;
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
