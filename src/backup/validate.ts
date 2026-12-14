import { addDaysToDateString, compareDateStrings, getTodayDateString, isValidDateString } from '../ledger/dates';
import { type CurrencyCode, DEFAULT_CURRENCY, isSupportedCurrency } from '../ledger/currencies';
import { assertSafeCentsSum, assertValidCents, formatCents } from '../ledger/money';
import {
  assertLedgerAccountingIdentity,
  normalizeForeignCurrencyFields,
} from '../ledger/rules';
import {
  type BackupDocumentV2,
  type EntryKind,
  type EntryRecord,
  type LedgerConfig,
  LedgerError,
  type ProjectRecord,
  type ValidatedBackupSummary,
} from '../ledger/types';

export const BACKUP_FORMAT = 'project-ledger-backup' as const;
export const BACKUP_VERSION = 2 as const;
export const MAX_BACKUP_BYTES = 10 * 1024 * 1024; // 10 MB

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireNonEmptyString(value: unknown, label: string, maxLength = 200): string {
  if (typeof value !== 'string') {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}必须是文本`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}不能为空`);
  }
  if (trimmed.length > maxLength) {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}长度超出限制`);
  }
  return trimmed;
}

function optionalString(value: unknown, label: string, maxLength = 200): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}格式无效`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}长度超出限制`);
  }
  return trimmed;
}

function requireSafeInt(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}必须是有效整数`);
  }
  return value;
}

function optionalTimestamp(value: unknown, label: string): number | null {
  if (value === null || value === undefined) return null;
  const n = requireSafeInt(value, label);
  if (n < 0) {
    throw new LedgerError('INVALID_BACKUP', `备份文件损坏：${label}不能为负数`);
  }
  return n;
}

export function parseBackupJson(
  rawText: string,
  options: { todayStr?: string } = {},
): ValidatedBackupSummary {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new LedgerError('INVALID_BACKUP', '备份文件内容为空');
  }

  if (rawText.length * 3 > MAX_BACKUP_BYTES * 3 || rawText.length > MAX_BACKUP_BYTES) {
    throw new LedgerError('INVALID_BACKUP', '备份文件体积超过 10 MB 上限，无法导入');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new LedgerError('INVALID_BACKUP', '无法解析该文件，请确认选择的是有效的 JSON 备份文件');
  }

  return validateBackupDocument(parsed, options);
}

/**
 * Validates both v1 (legacy CNY-only) and v2 (multi-currency) backup documents,
 * returning a normalized v2 document and verified summary totals.
 */
export function validateBackupDocument(
  raw: unknown,
  options: { todayStr?: string } = {},
): ValidatedBackupSummary {
  if (!isRecord(raw)) {
    throw new LedgerError('INVALID_BACKUP', '备份文件结构无效');
  }

  if (raw.format !== BACKUP_FORMAT) {
    throw new LedgerError('INVALID_BACKUP', '不是“项目账本”生成的备份文件');
  }

  if (raw.version !== 1 && raw.version !== BACKUP_VERSION) {
    throw new LedgerError(
      'INVALID_BACKUP',
      `不支持的备份版本（v${String(raw.version)}），当前支持 v1 与 v${BACKUP_VERSION}`,
    );
  }

  if (!isSupportedCurrency(raw.currency)) {
    throw new LedgerError('INVALID_BACKUP', `不支持的币种（${String(raw.currency)}）`);
  }
  if (raw.version === 1 && raw.currency !== DEFAULT_CURRENCY) {
    throw new LedgerError('INVALID_BACKUP', `v1 备份文件仅支持人民币 CNY（检测到 ${String(raw.currency)}）`);
  }
  const baseCurrency: CurrencyCode = raw.currency;

  const exportedAt = requireNonEmptyString(raw.exportedAt, '导出时间', 64);
  if (Number.isNaN(Date.parse(exportedAt))) {
    throw new LedgerError('INVALID_BACKUP', '备份文件的导出时间无效');
  }

  if (!isRecord(raw.ledger)) {
    throw new LedgerError('INVALID_BACKUP', '备份文件缺少账本基础配置');
  }

  const openingCents = requireSafeInt(raw.ledger.openingCents, '初始资金');
  try {
    assertValidCents(openingCents, {
      allowZero: true,
      label: '初始资金',
      currency: baseCurrency,
    });
  } catch (err) {
    throw new LedgerError(
      'INVALID_BACKUP',
      err instanceof Error ? `备份文件损坏：${err.message}` : '备份文件初始资金无效',
    );
  }

  const openedOn = requireNonEmptyString(raw.ledger.openedOn, '开户日期', 20);
  if (!isValidDateString(openedOn)) {
    throw new LedgerError('INVALID_BACKUP', `备份文件开户日期无效（${openedOn}）`);
  }

  const todayStr = options.todayStr ?? getTodayDateString();
  const maxAllowedDate = addDaysToDateString(todayStr, 1);
  if (compareDateStrings(openedOn, maxAllowedDate) > 0) {
    throw new LedgerError('INVALID_BACKUP', `备份文件开户日期超出合理范围（${openedOn}）`);
  }

  if (raw.ledger.currency !== baseCurrency) {
    throw new LedgerError('INVALID_BACKUP', '备份文件中的账本币种与顶层币种不一致');
  }

  const ledger: LedgerConfig = {
    id: 1,
    openingCents,
    openedOn,
    currency: baseCurrency,
  };

  if (!Array.isArray(raw.projects)) {
    throw new LedgerError('INVALID_BACKUP', '备份文件缺少项目列表');
  }
  if (!Array.isArray(raw.entries)) {
    throw new LedgerError('INVALID_BACKUP', '备份文件缺少流水列表');
  }

  const projectMap = new Map<string, ProjectRecord>();
  const projects: ProjectRecord[] = [];
  let activeProjectCount = 0;
  let archivedProjectCount = 0;

  for (let i = 0; i < raw.projects.length; i += 1) {
    const item = raw.projects[i];
    if (!isRecord(item)) {
      throw new LedgerError('INVALID_BACKUP', `第 ${i + 1} 个项目记录格式无效`);
    }
    const id = requireNonEmptyString(item.id, `第 ${i + 1} 个项目编号`, 64);
    if (projectMap.has(id)) {
      throw new LedgerError('INVALID_BACKUP', `备份文件中存在重复的项目编号（${id}）`);
    }
    const name = requireNonEmptyString(item.name, `第 ${i + 1} 个项目名称`, 80);
    const budgetCents = requireSafeInt(item.budgetCents, `项目“${name}”预算`);
    try {
      assertValidCents(budgetCents, {
        allowZero: false,
        label: `项目“${name}”预算`,
        currency: baseCurrency,
      });
    } catch (err) {
      throw new LedgerError(
        'INVALID_BACKUP',
        err instanceof Error ? `备份文件损坏：${err.message}` : '项目预算无效',
      );
    }
    const archivedAt = optionalTimestamp(item.archivedAt, `项目“${name}”归档时间`);
    const createdAt = requireSafeInt(item.createdAt, `项目“${name}”创建时间`);
    const updatedAt = requireSafeInt(item.updatedAt, `项目“${name}”更新时间`);
    if (createdAt < 0 || updatedAt < 0) {
      throw new LedgerError('INVALID_BACKUP', `项目“${name}”时间戳无效`);
    }

    const record: ProjectRecord = {
      id,
      name,
      budgetCents,
      archivedAt,
      createdAt,
      updatedAt,
    };
    projectMap.set(id, record);
    projects.push(record);
    if (archivedAt === null) {
      activeProjectCount += 1;
    } else {
      archivedProjectCount += 1;
    }
  }

  const entryMap = new Map<string, EntryRecord>();
  const entries: EntryRecord[] = [];

  for (let i = 0; i < raw.entries.length; i += 1) {
    const item = raw.entries[i];
    if (!isRecord(item)) {
      throw new LedgerError('INVALID_BACKUP', `第 ${i + 1} 条流水格式无效`);
    }
    const id = requireNonEmptyString(item.id, `第 ${i + 1} 条流水编号`, 64);
    if (entryMap.has(id)) {
      throw new LedgerError('INVALID_BACKUP', `备份文件中存在重复的流水编号（${id}）`);
    }

    const kind = item.kind as EntryKind;
    if (kind !== 'expense' && kind !== 'income' && kind !== 'refund') {
      throw new LedgerError('INVALID_BACKUP', `第 ${i + 1} 条流水类型无效（${String(item.kind)}）`);
    }

    const title = requireNonEmptyString(item.title, `第 ${i + 1} 条流水名称`, 80);
    const amountCents = requireSafeInt(item.amountCents, `流水“${title}”金额`);
    try {
      assertValidCents(amountCents, {
        allowZero: false,
        label: `流水“${title}”金额`,
        currency: baseCurrency,
      });
    } catch (err) {
      throw new LedgerError(
        'INVALID_BACKUP',
        err instanceof Error ? `备份文件损坏：${err.message}` : '流水金额无效',
      );
    }

    const occurredOn = requireNonEmptyString(item.occurredOn, `流水“${title}”日期`, 20);
    if (!isValidDateString(occurredOn)) {
      throw new LedgerError('INVALID_BACKUP', `流水“${title}”日期无效（${occurredOn}）`);
    }
    if (compareDateStrings(occurredOn, openedOn) < 0) {
      throw new LedgerError(
        'INVALID_BACKUP',
        `流水“${title}”日期（${occurredOn}）早于开户日期（${openedOn}）`,
      );
    }
    if (compareDateStrings(occurredOn, maxAllowedDate) > 0) {
      throw new LedgerError(
        'INVALID_BACKUP',
        `流水“${title}”日期超出合理范围（${occurredOn}）`,
      );
    }

    const projectId =
      item.projectId === null || item.projectId === undefined
        ? null
        : requireNonEmptyString(item.projectId, `流水“${title}”所属项目`, 64);
    const refundOf =
      item.refundOf === null || item.refundOf === undefined
        ? null
        : requireNonEmptyString(item.refundOf, `流水“${title}”关联原单`, 64);
    const quantity = requireSafeInt(item.quantity, `流水“${title}”数量`);
    const merchant = optionalString(item.merchant, `流水“${title}”商家`, 60);
    const note = optionalString(item.note, `流水“${title}”备注`, 200);
    const createdAt = requireSafeInt(item.createdAt, `流水“${title}”创建时间`);
    const updatedAt = requireSafeInt(item.updatedAt, `流水“${title}”更新时间`);

    if (quantity < 1 || quantity > 999_999) {
      throw new LedgerError('INVALID_BACKUP', `流水“${title}”数量无效`);
    }
    if (createdAt < 0 || updatedAt < 0) {
      throw new LedgerError('INVALID_BACKUP', `流水“${title}”时间戳无效`);
    }

    let foreignFields: {
      originalCurrency: CurrencyCode | null;
      originalAmountCents: number | null;
      exchangeRate: string | null;
    } = {
      originalCurrency: null,
      originalAmountCents: null,
      exchangeRate: null,
    };

    if (
      item.originalCurrency !== null &&
      item.originalCurrency !== undefined
    ) {
      if (!isSupportedCurrency(item.originalCurrency)) {
        throw new LedgerError(
          'INVALID_BACKUP',
          `流水“${title}”原币种无效（${String(item.originalCurrency)}）`,
        );
      }
      const origCents = requireSafeInt(item.originalAmountCents, `流水“${title}”原币金额`);
      const rateStr = requireNonEmptyString(item.exchangeRate, `流水“${title}”汇率`, 32);
      try {
        foreignFields = normalizeForeignCurrencyFields(baseCurrency, {
          originalCurrency: item.originalCurrency,
          originalAmountCents: origCents,
          exchangeRate: rateStr,
        });
      } catch (err) {
        throw new LedgerError(
          'INVALID_BACKUP',
          err instanceof Error ? `备份文件损坏：${err.message}` : `流水“${title}”外币信息无效`,
        );
      }
    }

    if (kind === 'expense') {
      if (refundOf !== null) {
        throw new LedgerError('INVALID_BACKUP', `支出“${title}”不能包含关联原单字段`);
      }
      if (projectId !== null && !projectMap.has(projectId)) {
        throw new LedgerError('INVALID_BACKUP', `支出“${title}”引用了不存在的项目（${projectId}）`);
      }
    } else if (kind === 'income') {
      if (projectId !== null || refundOf !== null || quantity !== 1) {
        throw new LedgerError('INVALID_BACKUP', `收入“${title}”字段不符合规则`);
      }
    } else {
      if (projectId !== null || quantity !== 1) {
        throw new LedgerError('INVALID_BACKUP', `退款“${title}”字段不符合规则`);
      }
      if (refundOf === null || refundOf === id) {
        throw new LedgerError('INVALID_BACKUP', `退款“${title}”缺少有效的原支出关联`);
      }
    }

    const record: EntryRecord = {
      id,
      kind,
      title,
      amountCents,
      projectId,
      refundOf,
      quantity,
      merchant,
      note,
      occurredOn,
      createdAt,
      updatedAt,
      ...foreignFields,
    };
    entryMap.set(id, record);
    entries.push(record);
  }

  const refundSumsByOrigin = new Map<string, number>();
  let totalIncomeCents = 0;
  let totalExpenseCents = 0;
  let totalRefundCents = 0;
  let allProjectsNetCostCents = 0;
  let nonProjectNetExpenseCents = 0;

  for (const entry of entries) {
    if (entry.kind === 'income') {
      totalIncomeCents += entry.amountCents;
      assertSafeCentsSum(totalIncomeCents, '累计收入');
    } else if (entry.kind === 'expense') {
      totalExpenseCents += entry.amountCents;
      assertSafeCentsSum(totalExpenseCents, '累计支出');
      if (entry.projectId !== null) {
        allProjectsNetCostCents += entry.amountCents;
      } else {
        nonProjectNetExpenseCents += entry.amountCents;
      }
    } else {
      const origin = entry.refundOf ? entryMap.get(entry.refundOf) : undefined;
      if (!origin || origin.kind !== 'expense') {
        throw new LedgerError(
          'INVALID_BACKUP',
          `退款“${entry.title}”关联的原支出不存在（${entry.refundOf ?? ''}）`,
        );
      }
      if (compareDateStrings(entry.occurredOn, origin.occurredOn) < 0) {
        throw new LedgerError(
          'INVALID_BACKUP',
          `退款“${entry.title}”日期（${entry.occurredOn}）早于原支出日期（${origin.occurredOn}）`,
        );
      }
      const nextSum = (refundSumsByOrigin.get(origin.id) ?? 0) + entry.amountCents;
      if (nextSum > origin.amountCents) {
        throw new LedgerError(
          'INVALID_BACKUP',
          `原支出“${origin.title}”的累计退款（${formatCents(nextSum, baseCurrency)}）超过实付金额（${formatCents(origin.amountCents, baseCurrency)}）`,
        );
      }
      refundSumsByOrigin.set(origin.id, nextSum);

      totalRefundCents += entry.amountCents;
      assertSafeCentsSum(totalRefundCents, '累计退款');
      if (origin.projectId !== null) {
        allProjectsNetCostCents -= entry.amountCents;
      } else {
        nonProjectNetExpenseCents -= entry.amountCents;
      }
    }
  }

  const netExpenseCents = totalExpenseCents - totalRefundCents;
  const expectedBalanceCents = openingCents + totalIncomeCents + totalRefundCents - totalExpenseCents;

  assertSafeCentsSum(expectedBalanceCents, '预计资金余额');
  assertSafeCentsSum(allProjectsNetCostCents, '项目净成本合计');
  assertSafeCentsSum(nonProjectNetExpenseCents, '非项目净支出');

  assertLedgerAccountingIdentity({
    openingCents,
    totalIncomeCents,
    totalExpenseCents,
    totalRefundCents,
    allProjectsNetCostCents,
    nonProjectNetExpenseCents,
    balanceCents: expectedBalanceCents,
  });

  const document: BackupDocumentV2 = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    currency: baseCurrency,
    ledger,
    projects,
    entries,
  };

  return {
    document,
    currency: baseCurrency,
    exportedAt,
    openedOn,
    openingCents,
    projectCount: projects.length,
    activeProjectCount,
    archivedProjectCount,
    entryCount: entries.length,
    expectedBalanceCents,
    totalIncomeCents,
    netExpenseCents,
  };
}
