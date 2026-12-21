import type { CSSProperties } from 'react';

export type CellColorPresetId = 'rose' | 'amber' | 'emerald' | 'sky' | 'violet' | 'slate';

export interface CellColorPreset {
  id: CellColorPresetId;
  label: string;
  rgb: readonly [number, number, number];
  swatchLight: string;
  swatchDark: string;
}

export const CELL_COLOR_PRESETS: readonly CellColorPreset[] = [
  {
    id: 'rose',
    label: '红色',
    rgb: [244, 63, 94],
    swatchLight: '#F43F5E',
    swatchDark: '#FB7185',
  },
  {
    id: 'amber',
    label: '黄色',
    rgb: [245, 158, 11],
    swatchLight: '#F59E0B',
    swatchDark: '#FBBF24',
  },
  {
    id: 'emerald',
    label: '绿色',
    rgb: [16, 185, 129],
    swatchLight: '#10B981',
    swatchDark: '#34D399',
  },
  {
    id: 'sky',
    label: '蓝色',
    rgb: [59, 130, 246],
    swatchLight: '#3B82F6',
    swatchDark: '#60A5FA',
  },
  {
    id: 'violet',
    label: '紫色',
    rgb: [139, 92, 246],
    swatchLight: '#8B5CF6',
    swatchDark: '#A78BFA',
  },
  {
    id: 'slate',
    label: '灰色',
    rgb: [100, 116, 139],
    swatchLight: '#64748B',
    swatchDark: '#94A3B8',
  },
] as const;

const PRESET_BY_ID = new Map<string, CellColorPreset>(
  CELL_COLOR_PRESETS.map((preset) => [preset.id, preset]),
);

const HEX_COLOR_REGEX = /^#[0-9a-f]{6}$/;

export function normalizeCellColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (PRESET_BY_ID.has(trimmed)) {
    return trimmed;
  }
  if (HEX_COLOR_REGEX.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function hexToRgb(hex: string): readonly [number, number, number] | null {
  const normalized = hex.trim().toLowerCase();
  if (!HEX_COLOR_REGEX.test(normalized)) return null;
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

export function resolveCellColorRgb(color: string | null | undefined): readonly [number, number, number] | null {
  const normalized = normalizeCellColor(color);
  if (!normalized) return null;
  const preset = PRESET_BY_ID.get(normalized);
  if (preset) return preset.rgb;
  return hexToRgb(normalized);
}

export function getCellColorHex(
  color: string | null | undefined,
  resolvedTheme: 'light' | 'dark' = 'light',
): string | null {
  const normalized = normalizeCellColor(color);
  if (!normalized) return null;
  const preset = PRESET_BY_ID.get(normalized);
  if (preset) {
    return resolvedTheme === 'dark' ? preset.swatchDark : preset.swatchLight;
  }
  return normalized;
}

export function getCellColorLabel(color: string | null | undefined): string {
  const normalized = normalizeCellColor(color);
  if (!normalized) return '无颜色';
  const preset = PRESET_BY_ID.get(normalized);
  if (preset) return preset.label;
  return normalized.toUpperCase();
}

/**
 * Generates a semi-transparent frosted-glass cell background that preserves
 * crisp readability for primary/secondary text across both light and dark modes.
 */
export function buildFrostedCellStyle(
  color: string | null | undefined,
  resolvedTheme: 'light' | 'dark',
): CSSProperties | undefined {
  const rgb = resolveCellColorRgb(color);
  if (!rgb) return undefined;

  const [r, g, b] = rgb;
  const isDark = resolvedTheme === 'dark';

  const bgAlphaTop = isDark ? 0.27 : 0.2;
  const bgAlphaBottom = isDark ? 0.19 : 0.13;
  const borderAlpha = isDark ? 0.38 : 0.3;
  const sheenTop = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.58)';
  const shadowColor = isDark ? 'rgba(2, 6, 23, 0.25)' : 'rgba(15, 23, 42, 0.05)';

  return {
    backgroundColor: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.23 : 0.16})`,
    backgroundImage: `linear-gradient(135deg, rgba(${r}, ${g}, ${b}, ${bgAlphaTop}) 0%, rgba(${r}, ${g}, ${b}, ${bgAlphaBottom}) 100%)`,
    border: `1px solid rgba(${r}, ${g}, ${b}, ${borderAlpha})`,
    boxShadow: `inset 0 1px 0 ${sheenTop}, 0 1px 2px ${shadowColor}`,
    backdropFilter: 'blur(8px) saturate(135%)',
    WebkitBackdropFilter: 'blur(8px) saturate(135%)',
  };
}

export function clampContextMenuPosition(
  clientX: number,
  clientY: number,
  menuWidth: number,
  menuHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 12,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin);

  const preferredLeft =
    clientX + menuWidth + margin > viewportWidth ? clientX - menuWidth : clientX;
  const preferredTop =
    clientY + menuHeight + margin > viewportHeight ? clientY - menuHeight : clientY;

  return {
    left: Math.round(Math.min(Math.max(margin, preferredLeft), maxLeft)),
    top: Math.round(Math.min(Math.max(margin, preferredTop), maxTop)),
  };
}
