import { type EntryKind, LedgerError } from './types';

export const MAX_AMOUNT_CENTS = 99_999_999_999; // ¥999,999,999.99

export type MoneyParseResult =
  | { ok: true; cents: number }
  | { ok: false; error: string };

const INTEGER_PART_RE = /^\d+$/;
const DECIMAL_PART_RE = /^\d{1,2}$/;

/**
 * Strictly parses a CNY yuan string into integer cents using string splitting.
 * Never uses floating-point multiplication to avoid precision drift.
 */
export function parseMoneyToCents(
  raw: string,
  options: { allowZero?: boolean } = {},
): MoneyParseResult {
  const { allowZero = false } = options;
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    return { ok: false, error: '请输入金额' };
  }

  if (trimmed.startsWith('-')) {
    return { ok: false, error: '金额不能为负数' };
  }

  if (trimmed.startsWith('+')) {
    return { ok: false, error: '请输入纯数字金额，无需填写正负号' };
  }

  if (/[eE]/.test(trimmed)) {
    return { ok: false, error: '不支持科学计数法，请输入普通数字金额' };
  }

  const parts = trimmed.split('.');
  if (parts.length > 2) {
    return { ok: false, error: '金额格式不正确，只能包含一个小数点' };
  }

  const [yuanPart, fracPart] = parts;
  if (!INTEGER_PART_RE.test(yuanPart)) {
    return { ok: false, error: '请输入有效的数字金额' };
  }

  if (fracPart !== undefined) {
    if (fracPart.length === 0) {
      return { ok: false, error: '小数点后请输入 1 到 2 位数字' };
    }
    if (fracPart.length > 2) {
      return { ok: false, error: '金额最多支持两位小数' };
    }
    if (!DECIMAL_PART_RE.test(fracPart)) {
      return { ok: false, error: '请输入有效的数字金额' };
    }
  }

  const normalizedYuan = yuanPart.replace(/^0+(?=\d)/, '');
  if (normalizedYuan.length > 10) {
    return { ok: false, error: '单笔金额不能超过 ¥999,999,999.99' };
  }

  const paddedFrac = (fracPart ?? '').padEnd(2, '0');
  const cents = Number(normalizedYuan) * 100 + Number(paddedFrac);

  if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) {
    return { ok: false, error: '单笔金额不能超过 ¥999,999,999.99' };
  }

  if (!allowZero && cents === 0) {
    return { ok: false, error: '金额必须大于 ¥0.00' };
  }

  return { ok: true, cents };
}

export function assertValidCents(
  cents: number,
  options: { allowZero?: boolean; label?: string } = {},
): void {
  const { allowZero = false, label = '金额' } = options;
  const min = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(cents) || cents < min || cents > MAX_AMOUNT_CENTS) {
    throw new LedgerError(
      'INVALID_AMOUNT',
      allowZero
        ? `${label}必须在 ¥0.00 到 ¥999,999,999.99 之间`
        : `${label}必须大于 ¥0.00 且不超过 ¥999,999,999.99`,
    );
  }
}

export function assertSafeCentsSum(value: number, label = '汇总金额'): void {
  if (!Number.isSafeInteger(value)) {
    throw new LedgerError('CONSISTENCY_ERROR', `${label}超出安全整数范围`);
  }
}

function addThousandsSeparators(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Formats integer cents as CNY with 2 decimals and Unicode minus for negative values.
 * Example: 1668000 -> "¥16,680.00", -20000 -> "−¥200.00"
 */
export function formatCents(cents: number): string {
  const safe = Math.trunc(cents);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const yuan = Math.floor(abs / 100);
  const fen = abs % 100;
  const formatted = `¥${addThousandsSeparators(String(yuan))}.${String(fen).padStart(2, '0')}`;
  return negative ? `−${formatted}` : formatted;
}

/**
 * Formats an entry amount with explicit direction sign:
 * expense -> "−¥380.00", income/refund -> "+¥160.00"
 */
export function formatEntryAmount(amountCents: number, kind: EntryKind): string {
  const absFormatted = formatCents(Math.abs(amountCents));
  return kind === 'expense' ? `−${absFormatted}` : `+${absFormatted}`;
}

/**
 * Formats a signed cash delta: positive with "+", negative with "−", zero as "¥0.00".
 */
export function formatCashDelta(deltaCents: number): string {
  if (deltaCents > 0) {
    return `+${formatCents(deltaCents)}`;
  }
  return formatCents(deltaCents);
}

/**
 * Formats cents for prefilling an editable numeric text field (no currency symbol or commas).
 * Example: 38000 -> "380", 1990 -> "19.90", 0 -> "0"
 */
export function centsToEditableString(cents: number): string {
  const safe = Math.max(0, Math.trunc(cents));
  const yuan = Math.floor(safe / 100);
  const fen = safe % 100;
  if (fen === 0) {
    return String(yuan);
  }
  return `${yuan}.${String(fen).padStart(2, '0')}`;
}

/**
 * Computes display-only rounded average unit price when quantity > 1.
 * Never used for accounting storage.
 */
export function formatUnitPrice(totalCents: number, quantity: number): string | null {
  if (!Number.isInteger(quantity) || quantity <= 1) {
    return null;
  }
  const avgCents = Math.round(totalCents / quantity);
  return `约 ${formatCents(avgCents)} / 件`;
}

export function computeUsagePercent(costCents: number, budgetCents: number): number {
  if (budgetCents <= 0) {
    return 0;
  }
  return Math.round((costCents / budgetCents) * 100);
}

export function computeProgressValue(costCents: number, budgetCents: number): number {
  if (budgetCents <= 0 || costCents <= 0) {
    return 0;
  }
  return Math.min(1, costCents / budgetCents);
}
