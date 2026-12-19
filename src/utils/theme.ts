export type ThemeMode = 'light' | 'dark' | 'system';

export type AccentColor = 'blue' | 'slate' | 'emerald' | 'violet' | 'amber';

export interface ThemePreferences {
  mode: ThemeMode;
  accent: AccentColor;
}

export interface AccentOption {
  id: AccentColor;
  label: string;
  swatchLight: string;
  swatchDark: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  { id: 'blue', label: '靛蓝', swatchLight: '#2563EB', swatchDark: '#3B82F6' },
  { id: 'slate', label: '炭灰', swatchLight: '#334155', swatchDark: '#64748B' },
  { id: 'emerald', label: '青绿', swatchLight: '#059669', swatchDark: '#10B981' },
  { id: 'violet', label: '紫罗兰', swatchLight: '#7C3AED', swatchDark: '#8B5CF6' },
  { id: 'amber', label: '琥珀', swatchLight: '#D97706', swatchDark: '#F59E0B' },
];

export const DEFAULT_THEME_PREFERENCES: ThemePreferences = {
  mode: 'system',
  accent: 'blue',
};

const THEME_STORAGE_KEY = 'jianji_theme_v1';

const VALID_MODES = new Set<ThemeMode>(['light', 'dark', 'system']);
const VALID_ACCENTS = new Set<AccentColor>(['blue', 'slate', 'emerald', 'violet', 'amber']);

export function parseThemePreferences(raw: string | null): ThemePreferences {
  if (!raw) return { ...DEFAULT_THEME_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    const mode =
      parsed.mode && VALID_MODES.has(parsed.mode)
        ? parsed.mode
        : DEFAULT_THEME_PREFERENCES.mode;
    const accent =
      parsed.accent && VALID_ACCENTS.has(parsed.accent)
        ? parsed.accent
        : DEFAULT_THEME_PREFERENCES.accent;
    return { mode, accent };
  } catch {
    return { ...DEFAULT_THEME_PREFERENCES };
  }
}

export function loadThemePreferences(): ThemePreferences {
  try {
    return parseThemePreferences(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_THEME_PREFERENCES };
  }
}

export function saveThemePreferences(prefs: ThemePreferences): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function resolveThemeMode(
  mode: ThemeMode,
  prefersDark: boolean,
): 'light' | 'dark' {
  if (mode === 'system') return prefersDark ? 'dark' : 'light';
  return mode;
}

export function applyThemeToDocument(
  prefs: ThemePreferences,
  prefersDark: boolean,
): 'light' | 'dark' {
  const resolved = resolveThemeMode(prefs.mode, prefersDark);
  const root = document.documentElement;
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-accent', prefs.accent);
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  return resolved;
}
