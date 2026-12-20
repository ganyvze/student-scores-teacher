import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCalendarGrid,
  getWeekdayLabelZh,
  parseYmdDate,
  shiftYearMonth,
} from './datePicker';

test('parseYmdDate validates calendar dates and rejects invalid days', () => {
  assert.deepEqual(parseYmdDate('2026-12-19'), {
    year: 2026,
    monthIndex0: 11,
    day: 19,
  });
  assert.equal(parseYmdDate('2026-02-30'), null);
  assert.equal(parseYmdDate('2026-13-01'), null);
  assert.equal(parseYmdDate('invalid'), null);
});

test('getWeekdayLabelZh returns accurate Chinese weekday label', () => {
  // 2026-12-19 is Saturday (周六), 2026-12-20 is Sunday (周日), 2026-12-21 is Monday (周一)
  assert.equal(getWeekdayLabelZh('2026-12-19'), '周六');
  assert.equal(getWeekdayLabelZh('2026-12-20'), '周日');
  assert.equal(getWeekdayLabelZh('2026-12-21'), '周一');
  assert.equal(getWeekdayLabelZh(''), '');
});

test('shiftYearMonth rolls across December and January properly', () => {
  assert.deepEqual(shiftYearMonth(2026, 0, -1), { year: 2025, monthIndex0: 11 });
  assert.deepEqual(shiftYearMonth(2026, 11, 1), { year: 2027, monthIndex0: 0 });
});

test('buildCalendarGrid builds Monday-first calendar cells with selection and today flags', () => {
  // Dec 2026 starts on Tuesday (offset = 1 from Monday), 31 days -> 35 cells total
  const cells = buildCalendarGrid(2026, 11, '2026-12-19', '2026-12-20');
  assert.equal(cells.length, 35);
  assert.equal(cells[0].dateStr, '2026-11-30');
  assert.equal(cells[0].inCurrentMonth, false);
  assert.equal(cells[1].dateStr, '2026-12-01');
  assert.equal(cells[1].inCurrentMonth, true);

  const selected = cells.find((c) => c.dateStr === '2026-12-19');
  assert.equal(selected?.isSelected, true);
  assert.equal(selected?.isToday, false);

  const today = cells.find((c) => c.dateStr === '2026-12-20');
  assert.equal(today?.isToday, true);
  assert.equal(today?.isSelected, false);

  // Aug 2026 starts on Saturday (offset = 5) and has 31 days -> 5 + 31 = 36 -> 42 cells
  const augCells = buildCalendarGrid(2026, 7, '2026-08-10', '2026-08-10');
  assert.equal(augCells.length, 42);
});
