interface ThinkingToggleProps {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  disabled?: boolean;
}

export function ThinkingToggle({
  enabled,
  onChange,
  disabled = false,
}: ThinkingToggleProps) {
  return (
    <div className="relative isolate inline-flex rounded-lg">
      {enabled && (
        <div
          aria-hidden="true"
          className="apple-ai-halo absolute -inset-[2px] z-0 rounded-[10px] blur-[6px] opacity-60 pointer-events-none"
        />
      )}
      <div
        className={`relative z-10 inline-flex rounded-lg ${
          enabled ? 'apple-ai-ring p-[1.5px]' : ''
        }`}
      >
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="思考开关"
          disabled={disabled}
          onClick={() => onChange(!enabled)}
          className={`inline-flex items-center gap-2 px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 ${
            enabled
              ? 'h-[29px] rounded-[6.5px] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              : 'h-8 rounded-lg border border-[var(--accent-ring)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft-fill)] text-[var(--accent-text)]'
          }`}
        >
          <span className={enabled ? 'thinking-rainbow-text font-semibold' : ''}>
            思考
          </span>

          {/* Pill toggle track: theme-colored when off, unchanged flowing 4-color gradient when on */}
          <span
            aria-hidden="true"
            className={`relative inline-flex items-center w-8 h-[18px] rounded-full p-[2px] transition-all duration-200 ease-out shrink-0 ${
              enabled
                ? 'thinking-rainbow-fill'
                : 'bg-[var(--bg-card)] border border-[var(--accent-ring)]'
            }`}
          >
            <span
              className={`block w-[14px] h-[14px] rounded-full shadow-sm transition-transform duration-200 ease-out ${
                enabled
                  ? 'translate-x-[14px] bg-white'
                  : 'translate-x-0 bg-[var(--accent)]'
              }`}
            />
          </span>
        </button>
      </div>
    </div>
  );
}
