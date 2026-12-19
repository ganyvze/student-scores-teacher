import { useEffect, useRef, useState } from 'react';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import {
  ACCENT_OPTIONS,
  type AccentColor,
  type ThemeMode,
  type ThemePreferences,
} from '../utils/theme';

interface ThemePopoverProps {
  preferences: ThemePreferences;
  resolvedMode: 'light' | 'dark';
  onChangeMode: (mode: ThemeMode) => void;
  onChangeAccent: (accent: AccentColor) => void;
}

const MODE_OPTIONS: Array<{
  id: ThemeMode;
  label: string;
  Icon: typeof Sun;
}> = [
  { id: 'light', label: '浅色', Icon: Sun },
  { id: 'dark', label: '深色', Icon: Moon },
  { id: 'system', label: '跟随系统', Icon: Monitor },
];

export function ThemePopover({
  preferences,
  resolvedMode,
  onChangeMode,
  onChangeAccent,
}: ThemePopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="调节主题"
        className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
      >
        <Palette className="w-3.5 h-3.5 text-[var(--text-muted)]" />
        <span className="hidden sm:inline">主题</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="主题设置"
          className="absolute right-0 mt-2 w-60 bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl shadow-lg p-3.5 z-40 space-y-3.5"
        >
          <div>
            <div className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
              外观模式
            </div>
            <div
              className="grid grid-cols-3 gap-1 p-1 bg-[var(--bg-subtle)] rounded-lg"
              role="radiogroup"
              aria-label="外观模式"
            >
              {MODE_OPTIONS.map(({ id, label, Icon }) => {
                const active = preferences.mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => onChangeMode(id)}
                    className={`inline-flex flex-col items-center justify-center gap-1 py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3">
            <div className="text-[11px] font-medium text-[var(--text-muted)] mb-2">
              主题色
            </div>
            <div
              className="flex items-center justify-between gap-2"
              role="radiogroup"
              aria-label="主题色"
            >
              {ACCENT_OPTIONS.map((option) => {
                const active = preferences.accent === option.id;
                const swatch =
                  resolvedMode === 'dark' ? option.swatchDark : option.swatchLight;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={option.label}
                    onClick={() => onChangeAccent(option.id)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                      active
                        ? 'scale-105 ring-2 ring-offset-2 ring-offset-[var(--bg-card)] ring-[var(--accent)]'
                        : 'hover:scale-105 opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: swatch }}
                  >
                    {active && <Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
