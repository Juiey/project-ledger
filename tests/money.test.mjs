import assert from 'node:assert/strict';
import test from 'node:test';

import { loadModule } from './helpers.mjs';

const {
  parseMoneyToCents,
  formatCents,
  formatEntryAmount,
  centsToEditableString,
  formatUnitPrice,
  computeUsagePercent,
  computeProgressValue,
} = loadModule('ledger/money.js');

const { isValidDateString, resolveDatePresetRange, formatDaySectionHeader } = loadModule(
  'ledger/dates.js',
);

test('parseMoneyToCents parses valid integer and 1-2 decimal yuan inputs exactly', () => {
  assert.deepEqual(parseMoneyToCents('19'), { ok: true, cents: 1900 });
  assert.deepEqual(parseMoneyToCents('19.9'), { ok: true, cents: 1990 });
  assert.deepEqual(parseMoneyToCents('19.90'), { ok: true, cents: 1990 });
  assert.deepEqual(parseMoneyToCents('0.01'), { ok: true, cents: 1 });
  assert.deepEqual(parseMoneyToCents(' 380 '), { ok: true, cents: 38000 });
  assert.deepEqual(parseMoneyToCents('999999999.99'), { ok: true, cents: 99_999_999_999 });
  assert.deepEqual(parseMoneyToCents('0', { allowZero: true }), { ok: true, cents: 0 });
  assert.deepEqual(parseMoneyToCents('0.00', { allowZero: true }), { ok: true, cents: 0 });
});

test('parseMoneyToCents avoids floating point precision bugs like 19.99 * 100', () => {
  assert.deepEqual(parseMoneyToCents('19.99'), { ok: true, cents: 1999 });
  assert.deepEqual(parseMoneyToCents('1.15'), { ok: true, cents: 115 });
  assert.deepEqual(parseMoneyToCents('29.99'), { ok: true, cents: 2999 });
  assert.deepEqual(parseMoneyToCents('100.29'), { ok: true, cents: 10029 });
});

test('parseMoneyToCents rejects invalid, negative, scientific, >2 decimals, empty, and overflow inputs', () => {
  const invalidCases = [
    '',
    '   ',
    '0',
    '0.00',
    '-10',
    '+10',
    '1e3',
    '1E2',
    '19.999',
    '19.',
    '.5',
    '1,000',
    'abc',
    '¥100',
    '1000000000',
    '1000000000.00',
    '9999999999.99',
  ];
  for (const raw of invalidCases) {
    const res = parseMoneyToCents(raw);
    assert.equal(res.ok, false, `expected "${raw}" to be rejected`);
  }
});

test('formatCents, formatEntryAmount, formatUnitPrice, and usage calculations match design spec', () => {
  assert.equal(formatCents(1_668_000), '¥16,680.00');
  assert.equal(formatCents(0), '¥0.00');
  assert.equal(formatCents(-20_000), '−¥200.00');
  assert.equal(formatEntryAmount(38_000, 'expense'), '−¥380.00');
  assert.equal(formatEntryAmount(16_000, 'refund'), '+¥160.00');
  assert.equal(formatEntryAmount(300_000, 'income'), '+¥3,000.00');
  assert.equal(centsToEditableString(38_000), '380');
  assert.equal(centsToEditableString(1990), '19.90');

  // Quantity only displays average unit price; never multiplies total
  assert.equal(formatUnitPrice(38_000, 1), null);
  assert.equal(formatUnitPrice(38_000, 3), '约 ¥126.67 / 件');

  // Spec examples: 4720/6000 -> 79%, 1600/3000 -> 53%, 6200/6000 -> 103%
  assert.equal(computeUsagePercent(472_000, 600_000), 79);
  assert.equal(computeUsagePercent(160_000, 300_000), 53);
  assert.equal(computeUsagePercent(620_000, 600_000), 103);
  assert.equal(computeProgressValue(620_000, 600_000), 1);
  assert.equal(computeProgressValue(0, 600_000), 0);
});

test('date helpers validate Gregorian dates strictly', () => {
  assert.equal(isValidDateString('2026-12-14'), true);
  assert.equal(isValidDateString('2024-02-29'), true);
  assert.equal(isValidDateString('2025-02-29'), false);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(isValidDateString('2026-13-01'), false);
  assert.equal(isValidDateString('2026-1-5'), false);

  const month = resolveDatePresetRange('thisMonth', '2026-12-14');
  assert.deepEqual(month, { startDate: '2026-12-01', endDate: '2026-12-31' });
  const prevMonth = resolveDatePresetRange('lastMonth', '2026-01-10');
  assert.deepEqual(prevMonth, { startDate: '2025-12-01', endDate: '2025-12-31' });
  assert.equal(formatDaySectionHeader('2026-12-14', '2026-12-14'), '今天 · 12月14日');
  assert.equal(formatDaySectionHeader('2026-12-13', '2026-12-14'), '昨天 · 12月13日');
});
