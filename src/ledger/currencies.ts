export const SUPPORTED_CURRENCY_CODES = [
  'CNY',
  'USD',
  'HKD',
  'EUR',
  'GBP',
  'JPY',
  'TWD',
  'SGD',
  'AUD',
  'CAD',
  'KRW',
  'MOP',
] as const;

export type CurrencyCode = (typeof SUPPORTED_CURRENCY_CODES)[number];

export const DEFAULT_CURRENCY: CurrencyCode = 'CNY';

export type CurrencyMeta = {
  code: CurrencyCode;
  name: string;
  symbol: string;
  /** Display precision (storage is always uniform hundredths / 1/100 of 1 unit). */
  displayDecimals: 0 | 2;
  /** Offline reference rate to 1 CNY (editable by user when recording foreign entries). */
  referenceRateToCny: number;
};

export const CURRENCIES: readonly CurrencyMeta[] = [
  { code: 'CNY', name: '人民币', symbol: '¥', displayDecimals: 2, referenceRateToCny: 1 },
  { code: 'USD', name: '美元', symbol: '$', displayDecimals: 2, referenceRateToCny: 7.25 },
  { code: 'HKD', name: '港币', symbol: 'HK$', displayDecimals: 2, referenceRateToCny: 0.93 },
  { code: 'EUR', name: '欧元', symbol: '€', displayDecimals: 2, referenceRateToCny: 7.85 },
  { code: 'GBP', name: '英镑', symbol: '£', displayDecimals: 2, referenceRateToCny: 9.2 },
  { code: 'JPY', name: '日元', symbol: 'JP¥', displayDecimals: 0, referenceRateToCny: 0.048 },
  { code: 'TWD', name: '新台币', symbol: 'NT$', displayDecimals: 2, referenceRateToCny: 0.225 },
  { code: 'SGD', name: '新加坡元', symbol: 'S$', displayDecimals: 2, referenceRateToCny: 5.4 },
  { code: 'AUD', name: '澳元', symbol: 'A$', displayDecimals: 2, referenceRateToCny: 4.7 },
  { code: 'CAD', name: '加元', symbol: 'C$', displayDecimals: 2, referenceRateToCny: 5.15 },
  { code: 'KRW', name: '韩元', symbol: '₩', displayDecimals: 0, referenceRateToCny: 0.0052 },
  { code: 'MOP', name: '澳门元', symbol: 'MOP$', displayDecimals: 2, referenceRateToCny: 0.9 },
] as const;

const CURRENCY_MAP = new Map<CurrencyCode, CurrencyMeta>(CURRENCIES.map(c => [c.code, c]));

export function isSupportedCurrency(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && CURRENCY_MAP.has(value as CurrencyCode);
}

export function getCurrencyMeta(code: CurrencyCode = DEFAULT_CURRENCY): CurrencyMeta {
  return CURRENCY_MAP.get(code) ?? CURRENCIES[0];
}

export function formatCurrencyPickerLabel(code: CurrencyCode): string {
  const meta = getCurrencyMeta(code);
  return `${meta.name}（${meta.code} ${meta.symbol}）`;
}

export function formatCurrencyShortLabel(code: CurrencyCode): string {
  const meta = getCurrencyMeta(code);
  return `${meta.name} ${meta.code}`;
}

/**
 * Returns an offline reference exchange rate string: "1 <from> = <rate> <to>".
 */
export function getSuggestedExchangeRate(from: CurrencyCode, to: CurrencyCode): string {
  if (from === to) return '1';
  const fromMeta = getCurrencyMeta(from);
  const toMeta = getCurrencyMeta(to);
  const raw = fromMeta.referenceRateToCny / toMeta.referenceRateToCny;
  const decimals = raw < 0.1 ? 4 : raw < 1 ? 4 : raw < 10 ? 3 : 2;
  return raw.toFixed(decimals).replace(/\.?0+$/, '');
}
