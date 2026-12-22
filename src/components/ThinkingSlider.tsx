import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type { AiThinkingLevel } from '../types/gradebook';

interface ThinkingSliderProps {
  value: AiThinkingLevel;
  onChange: (value: AiThinkingLevel) => void;
  disabled?: boolean;
}

const LEVELS: Array<{ level: AiThinkingLevel; label: string; hint: string }> = [
  { level: 'off', label: '低', hint: 'Off · 关闭思考过程，极速响应' },
  { level: 'low', label: '中', hint: 'Low · 轻度思考推理' },
  { level: 'medium', label: '高', hint: 'Medium · 深度思考推理' },
  { level: 'high', label: '极高', hint: 'High · 最大深度思考推理' },
];

export function ThinkingSlider({ value, onChange, disabled = false }: ThinkingSliderProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const currentIndex = Math.max(
    0,
    LEVELS.findIndex((item) => item.level === value),
  );
  const current = LEVELS[currentIndex];
  const isMax = current.level === 'high';
  const ratio = currentIndex / (LEVELS.length - 1);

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

  // Outer track = 28px with 1px border (26px inner height), thumb = 20px, concentric inset = 3px
  const thumbLeftExpr = `calc(3px + (100% - 26px) * ${ratio})`;
  const fillWidthExpr = `calc(26px + (100% - 26px) * ${ratio})`;

  return (
    <div className="relative" ref={containerRef}>
      <div className="relative isolate inline-flex rounded-lg">
        {isMax && (
          <div
            aria-hidden="true"
            className="apple-ai-halo absolute -inset-[2px] z-0 rounded-[10px] blur-[6px] opacity-60 pointer-events-none"
          />
        )}
        <div
          className={`relative z-10 inline-flex rounded-lg ${
            isMax ? 'apple-ai-ring p-[1.5px]' : ''
          }`}
        >
          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((prev) => !prev)}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label="思考强度"
            className={`inline-flex items-center gap-1.5 px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
              isMax
                ? 'h-[29px] rounded-[6.5px] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                : 'h-8 rounded-lg border border-[var(--accent-ring)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-fill)] text-[var(--accent-text)]'
            }`}
          >
            <SlidersHorizontal
              className={`w-3.5 h-3.5 ${isMax ? 'text-[#3B82F6]' : 'text-[var(--accent-text)]'}`}
            />
            <span className={isMax ? 'thinking-rainbow-text font-semibold' : ''}>
              思考 · {current.label}
            </span>
          </button>
        </div>
      </div>

      {open && (
        <div className="absolute bottom-full left-0 mb-2.5 w-[264px] z-40 isolate">
          {isMax && (
            <div
              aria-hidden="true"
              className="apple-ai-halo absolute -inset-[3px] z-0 rounded-[19px] blur-[10px] opacity-55 pointer-events-none"
            />
          )}
          <div
            className={`relative z-10 w-full rounded-2xl shadow-xl ${
              isMax
                ? 'apple-ai-ring p-[2px]'
                : 'border border-[var(--border-default)] bg-[var(--bg-card)]'
            }`}
          >
            <div
              role="dialog"
              aria-label="思考强度设置"
              className={`w-full bg-[var(--bg-card)] p-4 space-y-3 ${
                isMax ? 'rounded-[14px]' : 'rounded-2xl'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  思考强度
                </span>
                <span
                  className={`text-xs font-semibold ${isMax ? 'thinking-rainbow-text' : ''}`}
                  style={isMax ? undefined : { color: 'var(--accent-text)' }}
                >
                  {current.label}
                </span>
              </div>

              {/* Slim pill track with inner solid white thumb */}
              <div className="relative h-[28px] w-full rounded-full bg-[var(--bg-subtle)] border border-[var(--border-default)]">
                {/* Inner filled capsule wrapping around the thumb */}
                <div
                  className={`absolute inset-y-0 left-0 rounded-full transition-all duration-200 ease-out ${
                    isMax ? 'thinking-rainbow-fill' : ''
                  }`}
                  style={{
                    width: fillWidthExpr,
                    ...(isMax ? {} : { backgroundColor: 'var(--accent)' }),
                  }}
                />

                {/* 4 subtle vertical tick bars centered on each stop */}
                {LEVELS.map((item, idx) => {
                  const tickRatio = idx / (LEVELS.length - 1);
                  const isThumbHere = idx === currentIndex;
                  const isCovered = idx < currentIndex;
                  return (
                    <span
                      key={item.level}
                      className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-[2px] h-2 rounded-full pointer-events-none transition-opacity duration-150"
                      style={{
                        left: `calc(13px + (100% - 26px) * ${tickRatio})`,
                        backgroundColor: isCovered
                          ? 'rgba(255, 255, 255, 0.78)'
                          : 'var(--text-faint)',
                        opacity: isThumbHere ? 0 : isCovered ? 0.9 : 0.65,
                      }}
                    />
                  );
                })}

                {/* Solid white circular thumb nested cleanly inside the capsule */}
                <div
                  className="absolute top-1/2 -translate-y-1/2 w-[20px] h-[20px] rounded-full bg-white shadow-sm pointer-events-none transition-all duration-200 ease-out"
                  style={{
                    left: thumbLeftExpr,
                  }}
                />

                {/* Accessible native range input overlay */}
                <input
                  type="range"
                  min={0}
                  max={LEVELS.length - 1}
                  step={1}
                  value={currentIndex}
                  disabled={disabled}
                  aria-label="思考强度滑块"
                  aria-valuetext={`${current.label}（${current.hint}）`}
                  onChange={(e) => {
                    const idx = Math.min(
                      LEVELS.length - 1,
                      Math.max(0, Number(e.target.value)),
                    );
                    onChange(LEVELS[idx].level);
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed m-0"
                />
              </div>

              {/* 4 clickable level labels */}
              <div className="grid grid-cols-4 gap-1">
                {LEVELS.map((item, idx) => {
                  const active = idx === currentIndex;
                  const isItemMax = item.level === 'high';
                  return (
                    <button
                      key={item.level}
                      type="button"
                      onClick={() => onChange(item.level)}
                      className={`py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? isItemMax
                            ? 'thinking-rainbow-text font-semibold bg-[var(--bg-subtle)]'
                            : 'text-[var(--text-primary)] bg-[var(--bg-subtle)] font-semibold'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
