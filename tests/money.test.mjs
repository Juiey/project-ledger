import assert from 'node:assert/strict';
import test from 'node:test';

import { loadModule } from './helpers.mjs';

const {
  parseMoneyToCents,
  parseExchangeRate,
  convertCentsWithRate,
  formatCents,
  formatCashDelta,
  formatEntryAmount,
  centsToEditableString,
  formatUnitPrice,
  computeUsagePercent,
  computeProgressValue,
} = loadModule('ledger/money.js');

const { getSuggestedExchangeRate, getCurrencyMeta } = loadModule('ledger/currencies.js');

const {
  isValidDateString,
  resolveDatePresetRange,
  formatDaySectionHeader,
  isValidTimeString,
  parseTimeToMinutes,
  dateToTimeString,
  timeStringToLocalDate,
  subtractMinutesFromTimeString,
  computeRoomSessionDuration,
  formatDurationMinutes,
  formatCheckOutPreview,
  formatRoomSessionRange,
  isTimeFormatPreference,
  splitTime24,
  buildTime24,
  time24To12,
  time12To24,
  formatTimeDisplay,
} = loadModule('ledger/dates.js');

const { PAYMENT_CHANNELS } = loadModule('ledger/types.js');

const {
  isPaymentChannel,
  paymentChannelLabel,
  isGroupBuyingChannel,
  normalizePaymentChannel,
  CHANNEL_COLOR_MAP,
  normalizeRoomName,
  normalizeRequiredRoomName,
  formatRoomDisplayLabel,
  generateRoomIncomeTitle,
  resolveIncomeTitle,
  normalizeRoomSessionFields,
} = loadModule('ledger/rules.js');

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

test('multi-currency formatting, exchange rate parsing, and exact BigInt conversion work accurately', () => {
  assert.equal(formatCents(10_000, 'USD'), '$100.00');
  assert.equal(formatCents(-8_850, 'HKD'), '−HK$88.50');
  assert.equal(formatCents(500_000, 'JPY'), 'JP¥5,000');
  assert.equal(formatCents(500_050, 'JPY'), 'JP¥5,000.50');
  assert.equal(formatCents(1_200_000, 'KRW'), '₩12,000');
  assert.equal(formatCashDelta(2_550, 'EUR'), '+€25.50');
  assert.equal(formatUnitPrice(500_000, 2, 'JPY'), '约 JP¥2,500 / 件');
  assert.equal(getCurrencyMeta('CNY').name, '人民币');

  assert.deepEqual(parseExchangeRate('7.2500'), {
    ok: true,
    micros: 7_250_000,
    normalized: '7.25',
  });
  assert.deepEqual(parseExchangeRate('0.048500'), {
    ok: true,
    micros: 48_500,
    normalized: '0.0485',
  });
  assert.deepEqual(parseExchangeRate('1'), {
    ok: true,
    micros: 1_000_000,
    normalized: '1',
  });

  for (const bad of ['', '0', '0.00', '-1.2', '1.1234567', '1000001', 'abc']) {
    assert.equal(parseExchangeRate(bad).ok, false, `expected "${bad}" to be rejected`);
  }

  // $50.00 * 7.25 = ¥362.50
  assert.deepEqual(convertCentsWithRate(5_000, 7_250_000), { ok: true, cents: 36_250 });
  // JP¥5,000 * 0.048 = ¥240.00
  assert.deepEqual(convertCentsWithRate(500_000, 48_000), { ok: true, cents: 24_000 });
  // Half-up rounding: $1.00 * 7.255 = ¥7.255 -> ¥7.26
  assert.deepEqual(convertCentsWithRate(100, 7_255_000), { ok: true, cents: 726 });

  assert.equal(getSuggestedExchangeRate('CNY', 'CNY'), '1');
  assert.equal(parseExchangeRate(getSuggestedExchangeRate('USD', 'CNY')).ok, true);
  assert.equal(parseExchangeRate(getSuggestedExchangeRate('JPY', 'USD')).ok, true);
});

test('room session time validation, cross-midnight duration, and formatting match spec', () => {
  assert.equal(isValidTimeString('00:00'), true);
  assert.equal(isValidTimeString('09:05'), true);
  assert.equal(isValidTimeString('22:00'), true);
  assert.equal(isValidTimeString('23:59'), true);
  for (const bad of ['', '24:00', '9:00', '12:60', '-01:00', '12:00:00', 'ab:cd']) {
    assert.equal(isValidTimeString(bad), false, `expected "${bad}" to be invalid`);
  }

  assert.equal(parseTimeToMinutes('00:00'), 0);
  assert.equal(parseTimeToMinutes('02:30'), 150);
  assert.equal(parseTimeToMinutes('22:00'), 1320);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.throws(() => parseTimeToMinutes('25:00'), err => err.code === 'INVALID_INPUT');

  assert.equal(subtractMinutesFromTimeString('02:30', 240), '22:30');
  assert.equal(subtractMinutesFromTimeString('18:30', 240), '14:30');
  assert.equal(subtractMinutesFromTimeString('00:00', 1), '23:59');

  const localTime = timeStringToLocalDate('09:05', '2026-12-14');
  assert.equal(localTime.getHours(), 9);
  assert.equal(localTime.getMinutes(), 5);
  assert.equal(dateToTimeString(localTime), '09:05');

  assert.deepEqual(computeRoomSessionDuration('22:00', '02:30'), {
    durationMinutes: 270,
    isCrossMidnight: true,
  });
  assert.deepEqual(computeRoomSessionDuration('22:00', '22:00'), {
    durationMinutes: 1440,
    isCrossMidnight: true,
  });
  assert.deepEqual(computeRoomSessionDuration('14:00', '18:30'), {
    durationMinutes: 270,
    isCrossMidnight: false,
  });
  assert.deepEqual(computeRoomSessionDuration('09:00', '10:15'), {
    durationMinutes: 75,
    isCrossMidnight: false,
  });
  assert.deepEqual(computeRoomSessionDuration('23:59', '00:00'), {
    durationMinutes: 1,
    isCrossMidnight: true,
  });

  assert.equal(formatDurationMinutes(45), '45分钟');
  assert.equal(formatDurationMinutes(60), '1小时');
  assert.equal(formatDurationMinutes(240), '4小时');
  assert.equal(formatDurationMinutes(270), '4小时30分');
  assert.equal(formatDurationMinutes(75), '1小时15分');
  assert.equal(formatDurationMinutes(1440), '24小时');

  assert.equal(formatCheckOutPreview('22:00', '02:30'), '次日 02:30 · 共 4小时30分');
  assert.equal(formatCheckOutPreview('14:00', '18:30'), '18:30 · 共 4小时30分');
  assert.equal(formatCheckOutPreview('22:00', '22:00'), '次日 22:00 · 共 24小时');

  assert.equal(formatRoomSessionRange('22:00', '02:30'), '22:00-次日 02:30（4小时30分）');
  assert.equal(formatRoomSessionRange('14:00', '18:30'), '14:00-18:30（4小时30分）');
  assert.equal(formatRoomSessionRange('09:00', '10:15', 75), '09:00-10:15（1小时15分）');

  // 12h / 24h conversion and display formatting (lossless across all 24 hours)
  assert.equal(isTimeFormatPreference('24h'), true);
  assert.equal(isTimeFormatPreference('12h'), true);
  assert.equal(isTimeFormatPreference('auto'), false);

  for (let h = 0; h < 24; h += 1) {
    for (const m of [0, 5, 30, 59]) {
      const hhmm = buildTime24(h, m);
      assert.deepEqual(splitTime24(hhmm), { hour24: h, minute: m });
      const parts12 = time24To12(hhmm);
      assert.equal(parts12.hour12 >= 1 && parts12.hour12 <= 12, true);
      assert.equal(time12To24(parts12.period, parts12.hour12, parts12.minute), hhmm);
    }
  }
  assert.deepEqual(time24To12('00:05'), { period: 'am', hour12: 12, minute: 5 });
  assert.deepEqual(time24To12('12:00'), { period: 'pm', hour12: 12, minute: 0 });
  assert.deepEqual(time24To12('22:30'), { period: 'pm', hour12: 10, minute: 30 });
  assert.throws(() => buildTime24(24, 0), err => err.code === 'INVALID_INPUT');
  assert.throws(() => buildTime24(10, 60), err => err.code === 'INVALID_INPUT');
  assert.throws(() => time12To24('am', 0, 0), err => err.code === 'INVALID_INPUT');
  assert.throws(() => time12To24('pm', 13, 0), err => err.code === 'INVALID_INPUT');

  assert.equal(formatTimeDisplay('00:05', '24h'), '00:05');
  assert.equal(formatTimeDisplay('00:05', '12h'), '上午 12:05');
  assert.equal(formatTimeDisplay('09:15', '12h'), '上午 9:15');
  assert.equal(formatTimeDisplay('12:00', '12h'), '下午 12:00');
  assert.equal(formatTimeDisplay('22:30', '12h'), '下午 10:30');

  assert.equal(formatCheckOutPreview('22:00', '02:30', '12h'), '次日 上午 2:30 · 共 4小时30分');
  assert.equal(formatCheckOutPreview('14:00', '18:30', '12h'), '下午 6:30 · 共 4小时30分');
  assert.equal(
    formatRoomSessionRange('22:00', '02:30', null, '12h'),
    '下午 10:00-次日 上午 2:30（4小时30分）',
  );
  assert.equal(
    formatRoomSessionRange('09:00', '10:15', 75, '12h'),
    '上午 9:00-上午 10:15（1小时15分）',
  );

  assert.deepEqual(resolveDatePresetRange('today', '2026-12-14'), {
    startDate: '2026-12-14',
    endDate: '2026-12-14',
  });
});

test('payment channel validation, room labels, auto-generated room income titles, and session normalization', () => {
  assert.deepEqual(PAYMENT_CHANNELS, ['cash', 'wechat', 'alipay', 'douyin', 'meituan']);
  for (const ch of PAYMENT_CHANNELS) {
    assert.equal(isPaymentChannel(ch), true);
  }
  assert.equal(isPaymentChannel('bank'), false);
  assert.equal(isPaymentChannel(null), false);

  assert.equal(paymentChannelLabel('cash'), '现金');
  assert.equal(paymentChannelLabel('wechat'), '微信');
  assert.equal(paymentChannelLabel('alipay'), '支付宝');
  assert.equal(paymentChannelLabel('douyin'), '抖音团购');
  assert.equal(paymentChannelLabel('meituan'), '美团');

  assert.equal(isGroupBuyingChannel('douyin'), true);
  assert.equal(isGroupBuyingChannel('meituan'), true);
  assert.equal(isGroupBuyingChannel('wechat'), false);
  assert.equal(isGroupBuyingChannel(null), false);

  assert.equal(normalizePaymentChannel(null), null);
  assert.equal(normalizePaymentChannel(undefined), null);
  assert.equal(normalizePaymentChannel('wechat'), 'wechat');
  assert.throws(() => normalizePaymentChannel('card'), err => err.code === 'INVALID_INPUT');

  assert.equal(CHANNEL_COLOR_MAP.cash, 'teal');
  assert.equal(CHANNEL_COLOR_MAP.wechat, 'green');
  assert.equal(CHANNEL_COLOR_MAP.alipay, 'blue');
  assert.equal(CHANNEL_COLOR_MAP.douyin, 'pink');
  assert.equal(CHANNEL_COLOR_MAP.meituan, 'orange');

  assert.equal(normalizeRoomName(null), null);
  assert.equal(normalizeRoomName('   '), null);
  assert.equal(normalizeRoomName('  888  '), '888');
  assert.throws(() => normalizeRoomName('a'.repeat(31)), err => err.code === 'INVALID_INPUT');
  assert.throws(() => normalizeRequiredRoomName('   '), err => err.code === 'INVALID_INPUT');
  assert.equal(normalizeRequiredRoomName(' VIP1 '), 'VIP1');

  assert.equal(formatRoomDisplayLabel('888'), '888房');
  assert.equal(formatRoomDisplayLabel('VIP包'), 'VIP包');
  assert.equal(generateRoomIncomeTitle('888'), '888房 · 房费');
  assert.equal(generateRoomIncomeTitle('VIP包'), 'VIP包 · 房费');
  assert.equal(generateRoomIncomeTitle('大室'), '大室 · 房费');
  assert.equal(generateRoomIncomeTitle('1号桌'), '1号桌 · 房费');

  assert.equal(resolveIncomeTitle('', '888'), '888房 · 房费');
  assert.equal(resolveIncomeTitle('   ', 'VIP包'), 'VIP包 · 房费');
  assert.equal(resolveIncomeTitle('包夜套餐', '888'), '包夜套餐');
  assert.equal(resolveIncomeTitle('  茶水费  ', null), '茶水费');
  assert.throws(() => resolveIncomeTitle('   ', null), err => err.code === 'INVALID_INPUT');

  assert.deepEqual(normalizeRoomSessionFields({}), {
    checkInTime: null,
    checkOutTime: null,
    durationMinutes: null,
  });
  assert.throws(
    () => normalizeRoomSessionFields({ checkInTime: '22:00', checkOutTime: null }),
    err => err.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => normalizeRoomSessionFields({ checkInTime: null, checkOutTime: '02:30' }),
    err => err.code === 'INVALID_INPUT',
  );
  assert.deepEqual(
    normalizeRoomSessionFields({ checkInTime: '22:00', checkOutTime: '02:30' }),
    { checkInTime: '22:00', checkOutTime: '02:30', durationMinutes: 270 },
  );
});
