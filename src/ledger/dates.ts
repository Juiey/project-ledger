const DATE_STRING_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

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

export type DatePreset = 'all' | 'thisWeek' | 'thisMonth' | 'lastMonth' | 'last30Days';

export function resolveDatePresetRange(
  preset: DatePreset,
  todayStr: string = getTodayDateString(),
): { startDate: string | null; endDate: string | null } {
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
