import { LedgerError } from './types';

const DATE_STRING_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const TIME_STRING_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidDateString(value: string): boolean {
  const match = DATE_STRING_RE.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function localDateToDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDateString(now: Date = new Date()): string {
  return localDateToDateString(now);
}

/**
 * Converts YYYY-MM-DD to a local noon Date so timezone/DST shifts never roll the day.
 */
export function dateStringToLocalDate(value: string): Date {
  const match = DATE_STRING_RE.exec(value);
  if (!match) {
    return new Date();
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

/**
 * Converts YYYY-MM-DD to local start of day (00:00:00.000) for inclusive DatePicker range.start.
 */
export function dateStringToStartOfDay(value: string): Date {
  const match = DATE_STRING_RE.exec(value);
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 0, 0, 0, 0);
}

/**
 * Converts YYYY-MM-DD to local end of day (23:59:59.999) for inclusive DatePicker range.end.
 */
export function dateStringToEndOfDay(value: string): Date {
  const match = DATE_STRING_RE.exec(value);
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59, 999);
}

export function compareDateStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function addDaysToDateString(dateStr: string, deltaDays: number): string {
  const d = dateStringToLocalDate(dateStr);
  d.setDate(d.getDate() + deltaDays);
  return localDateToDateString(d);
}

export function getMonthDateRange(year: number, month: number): { start: string; end: string } {
  const first = new Date(year, month - 1, 1, 12, 0, 0, 0);
  const last = new Date(year, month, 0, 12, 0, 0, 0);
  return {
    start: localDateToDateString(first),
    end: localDateToDateString(last),
  };
}

export type DatePreset = 'today' | 'all' | 'thisWeek' | 'thisMonth' | 'lastMonth' | 'last30Days';

export function resolveDatePresetRange(
  preset: DatePreset,
  todayStr: string = getTodayDateString(),
): { startDate: string | null; endDate: string | null } {
  if (preset === 'today') {
    return { startDate: todayStr, endDate: todayStr };
  }
  if (preset === 'all') {
    return { startDate: null, endDate: null };
  }
  const today = dateStringToLocalDate(todayStr);
  const year = today.getFullYear();
  const month = today.getMonth() + 1;

  if (preset === 'thisWeek') {
    const daysSinceMonday = (today.getDay() + 6) % 7;
    const start = addDaysToDateString(todayStr, -daysSinceMonday);
    const end = addDaysToDateString(start, 6);
    return { startDate: start, endDate: end };
  }
  if (preset === 'thisMonth') {
    const { start, end } = getMonthDateRange(year, month);
    return { startDate: start, endDate: end };
  }
  if (preset === 'lastMonth') {
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const { start, end } = getMonthDateRange(prevYear, prevMonth);
    return { startDate: start, endDate: end };
  }
  return {
    startDate: addDaysToDateString(todayStr, -29),
    endDate: todayStr,
  };
}

export function formatChineseDate(dateStr: string, todayStr: string = getTodayDateString()): string {
  const match = DATE_STRING_RE.exec(dateStr);
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const todayYear = Number(todayStr.slice(0, 4));
  if (year === todayYear) {
    return `${month}月${day}日`;
  }
  return `${year}年${month}月${day}日`;
}

export function formatDaySectionHeader(
  dateStr: string,
  todayStr: string = getTodayDateString(),
): string {
  const formatted = formatChineseDate(dateStr, todayStr);
  if (dateStr === todayStr) {
    return `今天 · ${formatted}`;
  }
  if (dateStr === addDaysToDateString(todayStr, -1)) {
    return `昨天 · ${formatted}`;
  }
  return formatted;
}

export type MonthBucket = {
  monthKey: string;
  year: number;
  month: number;
  label: string;
  startDate: string;
  endDate: string;
};

export function getRecentMonthBuckets(
  todayStr: string = getTodayDateString(),
  count = 6,
): MonthBucket[] {
  const safeCount = Math.max(1, Math.floor(count));
  const today = dateStringToLocalDate(todayStr);
  const baseYear = today.getFullYear();
  const baseMonthIndex = today.getMonth();
  const buckets: MonthBucket[] = [];

  for (let offset = safeCount - 1; offset >= 0; offset -= 1) {
    const d = new Date(baseYear, baseMonthIndex - offset, 1, 12, 0, 0, 0);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const { start, end } = getMonthDateRange(year, month);
    buckets.push({
      monthKey: `${year}-${String(month).padStart(2, '0')}`,
      year,
      month,
      label: `${month}月`,
      startDate: start,
      endDate: end,
    });
  }

  return buckets;
}

export function daysSinceTimestamp(
  isoOrMs: string | number,
  nowMs: number = Date.now(),
): number {
  const target = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(target.getTime())) {
    return Number.POSITIVE_INFINITY;
  }
  const now = new Date(nowMs);
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate(),
    12,
    0,
    0,
    0,
  );
  const startOfNow = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const diffDays = Math.round((startOfNow.getTime() - startOfTarget.getTime()) / 86_400_000);
  return Math.max(0, diffDays);
}

export function formatRelativeBackupTime(
  isoOrMs: string | number,
  nowMs: number = Date.now(),
): string {
  const target = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(target.getTime())) {
    return '未知';
  }
  const diffMs = nowMs - target.getTime();
  if (diffMs >= 0 && diffMs < 60_000) {
    return '刚刚';
  }
  const hh = String(target.getHours()).padStart(2, '0');
  const mm = String(target.getMinutes()).padStart(2, '0');
  const days = daysSinceTimestamp(isoOrMs, nowMs);
  if (days === 0) {
    return `今天 ${hh}:${mm}`;
  }
  if (days === 1) {
    return `昨天 ${hh}:${mm}`;
  }
  if (days < 30) {
    return `${days} 天前`;
  }
  return localDateToDateString(target);
}

export function formatTimestampLocal(isoOrMs: string | number): string {
  const d = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) {
    return String(isoOrMs);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function isValidTimeString(value: string): boolean {
  return TIME_STRING_RE.test(value);
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = TIME_STRING_RE.exec(hhmm);
  if (!match) {
    throw new LedgerError('INVALID_INPUT', '时间格式无效，请使用 HH:mm');
  }
  return Number(match[1]) * 60 + Number(match[2]);
}

export function dateToTimeString(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function timeStringToLocalDate(
  hhmm: string,
  baseDateStr: string = getTodayDateString(),
): Date {
  const totalMinutes = parseTimeToMinutes(hhmm);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const match = DATE_STRING_RE.exec(baseDateStr);
  if (!match) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, mins, 0, 0);
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), hours, mins, 0, 0);
}

export function subtractMinutesFromTimeString(hhmm: string, deltaMinutes: number): string {
  const startMinutes = parseTimeToMinutes(hhmm);
  const safeDelta = Math.trunc(deltaMinutes);
  const shifted = (((startMinutes - safeDelta) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(shifted / 60)).padStart(2, '0');
  const mm = String(shifted % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function computeRoomSessionDuration(
  checkInTime: string,
  checkOutTime: string,
): { durationMinutes: number; isCrossMidnight: boolean } {
  const start = parseTimeToMinutes(checkInTime);
  const end = parseTimeToMinutes(checkOutTime);
  if (end > start) {
    return {
      durationMinutes: end - start,
      isCrossMidnight: false,
    };
  }
  return {
    durationMinutes: 1440 - start + end,
    isCrossMidnight: true,
  };
}

export function formatDurationMinutes(durationMinutes: number): string {
  const safe = Math.max(0, Math.trunc(durationMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h >= 1 && m > 0) {
    return `${h}小时${m}分`;
  }
  if (h >= 1 && m === 0) {
    return `${h}小时`;
  }
  return `${m}分钟`;
}

export type TimeFormatPreference = '24h' | '12h';
export type Meridiem = 'am' | 'pm';

export function isTimeFormatPreference(value: unknown): value is TimeFormatPreference {
  return value === '24h' || value === '12h';
}

export function splitTime24(hhmm: string): { hour24: number; minute: number } {
  const totalMinutes = parseTimeToMinutes(hhmm);
  return {
    hour24: Math.floor(totalMinutes / 60),
    minute: totalMinutes % 60,
  };
}

export function buildTime24(hour24: number, minute: number): string {
  if (
    !Number.isInteger(hour24) ||
    hour24 < 0 ||
    hour24 > 23 ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59
  ) {
    throw new LedgerError('INVALID_INPUT', '时间超出有效范围（00:00-23:59）');
  }
  return `${String(hour24).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function time24To12(hhmm: string): {
  period: Meridiem;
  hour12: number;
  minute: number;
} {
  const { hour24, minute } = splitTime24(hhmm);
  const period: Meridiem = hour24 < 12 ? 'am' : 'pm';
  const mod = hour24 % 12;
  const hour12 = mod === 0 ? 12 : mod;
  return { period, hour12, minute };
}

export function time12To24(period: Meridiem, hour12: number, minute: number): string {
  if (!Number.isInteger(hour12) || hour12 < 1 || hour12 > 12) {
    throw new LedgerError('INVALID_INPUT', '12小时制小时必须为 1 到 12');
  }
  const hour24 =
    period === 'am' ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return buildTime24(hour24, minute);
}

export function formatTimeDisplay(
  hhmm: string,
  timeFormat: TimeFormatPreference = '24h',
): string {
  const { hour24, minute } = splitTime24(hhmm);
  const mm = String(minute).padStart(2, '0');
  if (timeFormat === '24h') {
    return `${String(hour24).padStart(2, '0')}:${mm}`;
  }
  const { period, hour12 } = time24To12(hhmm);
  return `${period === 'am' ? '上午' : '下午'} ${hour12}:${mm}`;
}

export function formatCheckOutPreview(
  checkInTime: string,
  checkOutTime: string,
  timeFormat: TimeFormatPreference = '24h',
): string {
  const { durationMinutes, isCrossMidnight } = computeRoomSessionDuration(checkInTime, checkOutTime);
  const durationText = formatDurationMinutes(durationMinutes);
  const endLabel = formatTimeDisplay(checkOutTime, timeFormat);
  return isCrossMidnight
    ? `次日 ${endLabel} · 共 ${durationText}`
    : `${endLabel} · 共 ${durationText}`;
}

export function formatRoomSessionRange(
  checkInTime: string,
  checkOutTime: string,
  durationMinutes?: number | null,
  timeFormat: TimeFormatPreference = '24h',
): string {
  const computed = computeRoomSessionDuration(checkInTime, checkOutTime);
  const mins = durationMinutes ?? computed.durationMinutes;
  const durationText = formatDurationMinutes(mins);
  const startLabel = formatTimeDisplay(checkInTime, timeFormat);
  const endLabel = formatTimeDisplay(checkOutTime, timeFormat);
  return computed.isCrossMidnight
    ? `${startLabel}-次日 ${endLabel}（${durationText}）`
    : `${startLabel}-${endLabel}（${durationText}）`;
}
