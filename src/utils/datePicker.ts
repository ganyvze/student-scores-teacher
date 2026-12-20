export interface CalendarDayCell {
  dateStr: string;
  day: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
}

const WEEKDAY_NAMES_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export const CALENDAR_WEEKDAY_HEADERS = ['一', '二', '三', '四', '五', '六', '日'] as const;

export function formatDateYmd(year: number, monthIndex0: number, day: number): string {
  const d = new Date(year, monthIndex0, day);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

export function getTodayYmd(now = new Date()): string {
  return formatDateYmd(now.getFullYear(), now.getMonth(), now.getDate());
}

export function parseYmdDate(dateStr: string): { year: number; monthIndex0: number; day: number } | null {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIndex0: month - 1, day };
}

export function getWeekdayLabelZh(dateStr: string): string {
  const parsed = parseYmdDate(dateStr);
  if (!parsed) return '';
  const d = new Date(parsed.year, parsed.monthIndex0, parsed.day);
  return WEEKDAY_NAMES_ZH[d.getDay()] ?? '';
}

export function shiftYearMonth(
  year: number,
  monthIndex0: number,
  deltaMonths: number,
): { year: number; monthIndex0: number } {
  const d = new Date(year, monthIndex0 + deltaMonths, 1);
  return {
    year: d.getFullYear(),
    monthIndex0: d.getMonth(),
  };
}

export function buildCalendarGrid(
  viewYear: number,
  viewMonthIndex0: number,
  selectedDateStr: string,
  todayStr = getTodayYmd(),
): CalendarDayCell[] {
  const firstDayOfMonth = new Date(viewYear, viewMonthIndex0, 1);
  // Convert Sunday=0..Saturday=6 into Monday-first offset 0..6
  const startOffset = (firstDayOfMonth.getDay() + 6) % 7;
  const daysInMonth = new Date(viewYear, viewMonthIndex0 + 1, 0).getDate();
  const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dayNumber = i - startOffset + 1;
    const cellDate = new Date(viewYear, viewMonthIndex0, dayNumber);
    const cellYear = cellDate.getFullYear();
    const cellMonth0 = cellDate.getMonth();
    const cellDay = cellDate.getDate();
    const dateStr = formatDateYmd(cellYear, cellMonth0, cellDay);
    cells.push({
      dateStr,
      day: cellDay,
      inCurrentMonth: cellYear === viewYear && cellMonth0 === viewMonthIndex0,
      isToday: dateStr === todayStr,
      isSelected: dateStr === selectedDateStr,
    });
  }
  return cells;
}
