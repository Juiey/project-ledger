import { type CurrencyCode, DEFAULT_CURRENCY, isSupportedCurrency } from './currencies';
import { compareDateStrings, isValidDateString } from './dates';
import {
  assertValidCents,
  computeUsagePercent,
  formatCents,
  parseExchangeRate,
} from './money';
import {
  type EntryKind,
  type ForeignCurrencyFields,
  type ImpactPreview,
  type ImpactWarning,
  LedgerError,
  type OptionalForeignCurrencyInput,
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
