import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  buildCalendarGrid,
  CALENDAR_WEEKDAY_HEADERS,
  getTodayYmd,
  getWeekdayLabelZh,
  parseYmdDate,
  shiftYearMonth,
} from '../utils/datePicker';

interface DatePickerInputProps {
  id: string;
  value: string;
  onChange: (nextDate: string) => void;
  disabled?: boolean;
}

export function DatePickerInput({
  id,
  value,
  onChange,
  disabled = false,
}: DatePickerInputProps) {
  const [open, setOpen] = useState(false);
  const todayStr = getTodayYmd();
  const parsedValue = parseYmdDate(value) ?? parseYmdDate(todayStr)!;

  const [viewYear, setViewYear] = useState(parsedValue.year);
  const [viewMonth0, setViewMonth0] = useState(parsedValue.monthIndex0);
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      const target = parseYmdDate(value) ?? parseYmdDate(getTodayYmd())!;
      setViewYear(target.year);
      setViewMonth0(target.monthIndex0);
    }
  }, [open, value]);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const popoverWidth = 276;
      const estimatedHeight = 310;
      const margin = 12;

      const spaceBelow = window.innerHeight - rect.bottom - margin;
      const openAbove = spaceBelow < estimatedHeight && rect.top > estimatedHeight + margin;

      const top = openAbove
        ? Math.max(margin, rect.top - estimatedHeight - 6)
        : Math.min(window.innerHeight - estimatedHeight - margin, rect.bottom + 6);

      const maxLeft = Math.max(margin, window.innerWidth - popoverWidth - margin);
      const left = Math.min(Math.max(margin, rect.left), maxLeft);

      setPopoverPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDownCapture, true);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDownCapture, true);
    };
  }, [open]);

  const cells = buildCalendarGrid(viewYear, viewMonth0, value, todayStr);
  const weekdayLabel = getWeekdayLabelZh(value);

  function handleSelectDate(dateStr: string) {
    onChange(dateStr);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleSelectToday() {
    const today = getTodayYmd();
    onChange(today);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function handleShiftMonth(delta: number) {
    const next = shiftYearMonth(viewYear, viewMonth0, delta);
    setViewYear(next.year);
    setViewMonth0(next.monthIndex0);
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`选择小测日期，当前为 ${value || '未选择'}`}
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full h-10 px-3 inline-flex items-center justify-between gap-2 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border rounded-lg transition-colors focus:outline-none disabled:opacity-50 ${
          open
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent-ring)]'
            : 'border-[var(--border-default)] hover:border-[var(--border-hover)] focus:border-[var(--accent)]'
        }`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Calendar
            className="w-4 h-4 shrink-0 transition-colors"
            style={{ color: open ? 'var(--accent-text)' : 'var(--text-muted)' }}
          />
          <span className="font-mono-num tabular-nums truncate">
            {value || '请选择日期'}
          </span>
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {weekdayLabel && (
            <span className="text-[11px] text-[var(--text-faint)] whitespace-nowrap">
              {weekdayLabel}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="选择日期"
            data-testid="quiz-date-popover"
            className="fixed z-[70] w-[276px] p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-default)] shadow-xl select-none"
            style={{
              top: `${popoverPos.top}px`,
              left: `${popoverPos.left}px`,
            }}
          >
            {/* Month / year header */}
            <div className="flex items-center justify-between gap-2 pb-2.5 mb-2 border-b border-[var(--border-subtle)]">
              <button
                type="button"
                aria-label="上个月"
                onClick={() => handleShiftMonth(-1)}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-[var(--text-primary)] font-mono-num tabular-nums">
                {viewYear}年 {viewMonth0 + 1}月
              </span>
              <button
                type="button"
                aria-label="下个月"
                onClick={() => handleShiftMonth(1)}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {CALENDAR_WEEKDAY_HEADERS.map((label) => (
                <div
                  key={label}
                  className="text-center text-[11px] font-medium text-[var(--text-faint)] py-1"
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Day grid */}
            <div className="grid grid-cols-7 gap-1">
              {cells.map((cell) => (
                <button
                  key={cell.dateStr}
                  type="button"
                  aria-label={cell.dateStr}
                  aria-pressed={cell.isSelected}
                  onClick={() => handleSelectDate(cell.dateStr)}
                  className={`h-8 rounded-lg text-xs font-mono-num tabular-nums flex items-center justify-center transition-colors ${
                    cell.isSelected
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : cell.isToday
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-semibold ring-1 ring-inset ring-[var(--accent-ring)]'
                        : cell.inCurrentMonth
                          ? 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          : 'text-[var(--text-faint)] opacity-55 hover:bg-[var(--bg-subtle)] hover:opacity-90'
                  }`}
                >
                  {cell.day}
                </button>
              ))}
            </div>

            {/* Footer */}
            <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--text-faint)] font-mono-num tabular-nums">
                {value || '未选择'}
              </span>
              <button
                type="button"
                onClick={handleSelectToday}
                className="px-2 py-1 text-xs font-medium rounded-md transition-colors hover:bg-[var(--accent-soft)]"
                style={{ color: 'var(--accent-text)' }}
              >
                今天
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
