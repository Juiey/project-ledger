import { type CurrencyCode, DEFAULT_CURRENCY, getCurrencyMeta } from './currencies';
import { type EntryKind, LedgerError } from './types';

export const MAX_AMOUNT_CENTS = 99_999_999_999; // 999,999,999.99 in any currency's hundredths
const MAX_RATE_MICROS = 1_000_000_000_000; // 1,000,000.000000

export type MoneyParseResult =
  | { ok: true; cents: number }
  | { ok: false; error: string };

export type ExchangeRateParseResult =
  | { ok: true; normalized: string; micros: number }
  | { ok: false; error: string };

const INTEGER_PART_RE = /^\d+$/;
const DECIMAL_PART_RE = /^\d{1,2}$/;
const RATE_DECIMAL_RE = /^\d{1,6}$/;

/**
 * Strictly parses a decimal money string into integer hundredths ("cents") using string splitting.
 * Never uses floating-point multiplication to avoid precision drift.
 */
export function parseMoneyToCents(
  raw: string,
  options: { allowZero?: boolean; currency?: CurrencyCode } = {},
): MoneyParseResult {
  const { allowZero = false, currency = DEFAULT_CURRENCY } = options;
  const meta = getCurrencyMeta(currency);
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

  const [wholePart, fracPart] = parts;
  if (!INTEGER_PART_RE.test(wholePart)) {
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

  const normalizedWhole = wholePart.replace(/^0+(?=\d)/, '');
  if (normalizedWhole.length > 10) {
    return { ok: false, error: `单笔金额不能超过 ${meta.symbol}999,999,999.99` };
  }

  const paddedFrac = (fracPart ?? '').padEnd(2, '0');
  const cents = Number(normalizedWhole) * 100 + Number(paddedFrac);

  if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) {
    return { ok: false, error: `单笔金额不能超过 ${meta.symbol}999,999,999.99` };
  }

  if (!allowZero && cents === 0) {
    return { ok: false, error: `金额必须大于 ${formatCents(0, currency)}` };
  }

  return { ok: true, cents };
}

/**
 * Parses a positive exchange rate string with up to 6 decimal places into exact integer micro-units.
 */
export function parseExchangeRate(raw: string): ExchangeRateParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: '请输入汇率' };
  }
  if (trimmed.startsWith('-') || trimmed.startsWith('+')) {
    return { ok: false, error: '汇率必须为正数' };
  }
  if (/[eE]/.test(trimmed)) {
    return { ok: false, error: '请输入普通小数格式的汇率' };
  }

  const parts = trimmed.split('.');
  if (parts.length > 2) {
    return { ok: false, error: '汇率格式不正确' };
  }

  const [intPart, fracPart] = parts;
  if (!INTEGER_PART_RE.test(intPart)) {
    return { ok: false, error: '请输入有效的数字汇率' };
  }
  if (fracPart !== undefined) {
    if (fracPart.length === 0) {
      return { ok: false, error: '小数点后请输入 1 到 6 位数字' };
    }
    if (fracPart.length > 6 || !RATE_DECIMAL_RE.test(fracPart)) {
      return { ok: false, error: '汇率最多支持 6 位小数' };
    }
  }

  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  if (normalizedInt.length > 7) {
    return { ok: false, error: '汇率超出合理范围' };
  }

  const paddedFrac = (fracPart ?? '').padEnd(6, '0');
  const micros = Number(normalizedInt) * 1_000_000 + Number(paddedFrac);
  if (!Number.isSafeInteger(micros) || micros <= 0 || micros > MAX_RATE_MICROS) {
    return { ok: false, error: '汇率必须大于 0 且不超过 1,000,000' };
  }

  const trimmedFrac = (fracPart ?? '').replace(/0+$/, '');
  const normalized = trimmedFrac.length > 0 ? `${normalizedInt}.${trimmedFrac}` : normalizedInt;
  return { ok: true, normalized, micros };
}

/**
 * Converts an integer-hundredths amount in foreign currency into base-currency hundredths
 * using exact BigInt half-up rounding.
 */
export function convertCentsWithRate(
  originalAmountCents: number,
  rateMicros: number,
): MoneyParseResult {
  if (!Number.isSafeInteger(originalAmountCents) || originalAmountCents <= 0) {
    return { ok: false, error: '原币金额必须大于 0' };
  }
  if (!Number.isSafeInteger(rateMicros) || rateMicros <= 0) {
    return { ok: false, error: '汇率必须大于 0' };
  }
  const scaled = BigInt(originalAmountCents) * BigInt(rateMicros);
  const rounded = (scaled + 500_000n) / 1_000_000n;
  if (rounded < 1n) {
    return { ok: false, error: '按当前汇率折算后的入账金额过小（不足 0.01）' };
  }
  if (rounded > BigInt(MAX_AMOUNT_CENTS)) {
    return { ok: false, error: '折算后的金额超过单笔上限' };
  }
  return { ok: true, cents: Number(rounded) };
}

export function assertValidCents(
  cents: number,
  options: { allowZero?: boolean; label?: string; currency?: CurrencyCode } = {},
): void {
  const { allowZero = false, label = '金额', currency = DEFAULT_CURRENCY } = options;
  const min = allowZero ? 0 : 1;
  if (!Number.isSafeInteger(cents) || cents < min || cents > MAX_AMOUNT_CENTS) {
    const zeroText = formatCents(0, currency);
    const maxText = formatCents(MAX_AMOUNT_CENTS, currency);
    throw new LedgerError(
      'INVALID_AMOUNT',
      allowZero
        ? `${label}必须在 ${zeroText} 到 ${maxText} 之间`
        : `${label}必须大于 ${zeroText} 且不超过 ${maxText}`,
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
 * Formats integer hundredths ("cents") for the given currency with Unicode minus for negatives.
 * Examples: (1668000, 'CNY') -> "¥16,680.00", (5000, 'USD') -> "$50.00", (500000, 'JPY') -> "JP¥5,000"
 */
export function formatCents(cents: number, currency: CurrencyCode = DEFAULT_CURRENCY): string {
  const meta = getCurrencyMeta(currency);
  const safe = Math.trunc(cents);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const decimalStr =
    meta.displayDecimals === 0 && frac === 0 ? '' : `.${String(frac).padStart(2, '0')}`;
  const formatted = `${meta.symbol}${addThousandsSeparators(String(whole))}${decimalStr}`;
  return negative ? `−${formatted}` : formatted;
}

/**
 * Formats an entry amount with explicit direction sign:
 * expense -> "−¥380.00", income/refund -> "+¥160.00"
 */
export function formatEntryAmount(
  amountCents: number,
  kind: EntryKind,
  currency: CurrencyCode = DEFAULT_CURRENCY,
): string {
  const absFormatted = formatCents(Math.abs(amountCents), currency);
  return kind === 'expense' ? `−${absFormatted}` : `+${absFormatted}`;
}

/**
 * Formats a signed cash delta: positive with "+", negative with "−", zero as "¥0.00".
 */
export function formatCashDelta(
  deltaCents: number,
  currency: CurrencyCode = DEFAULT_CURRENCY,
): string {
  if (deltaCents > 0) {
    return `+${formatCents(deltaCents, currency)}`;
  }
  return formatCents(deltaCents, currency);
}

/**
 * Formats cents for prefilling an editable numeric text field (no currency symbol or commas).
 * Example: 38000 -> "380", 1990 -> "19.90", 0 -> "0"
 */
export function centsToEditableString(cents: number): string {
  const safe = Math.max(0, Math.trunc(cents));
  const whole = Math.floor(safe / 100);
  const frac = safe % 100;
  if (frac === 0) {
    return String(whole);
  }
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Computes display-only rounded average unit price when quantity > 1.
 * Never used for accounting storage.
 */
export function formatUnitPrice(
  totalCents: number,
  quantity: number,
  currency: CurrencyCode = DEFAULT_CURRENCY,
): string | null {
  if (!Number.isInteger(quantity) || quantity <= 1) {
    return null;
  }
  const avgCents = Math.round(totalCents / quantity);
  return `约 ${formatCents(avgCents, currency)} / 件`;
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
