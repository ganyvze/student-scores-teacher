import type { ParentAccessStatus, Student } from '../types/gradebook';

// 32-character charset excluding easily confused characters (0, O, 1, I).
// Because 32 divides 256 evenly, byte % 32 produces zero modulo bias.
export const PARENT_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PARENT_CODE_LENGTH = 8;
export const PARENT_CODE_SALT_BYTES = 16;

const textEncoder = new TextEncoder();

export function normalizeParentCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function formatParentCode(raw: string): string {
  const normalized = normalizeParentCode(raw);
  if (normalized.length <= 4) return normalized;
  return `${normalized.slice(0, 4)}-${normalized.slice(4, 8)}`;
}

export function generateParentCode(): string {
  const bytes = new Uint8Array(PARENT_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < PARENT_CODE_LENGTH; i++) {
    raw += PARENT_CODE_CHARSET[bytes[i] % PARENT_CODE_CHARSET.length];
  }
  return formatParentCode(raw);
}

export function bytesToLowerHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function generateParentCodeSalt(): string {
  const bytes = new Uint8Array(PARENT_CODE_SALT_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToLowerHex(bytes);
}

export async function hashParentCode(salt: string, code: string): Promise<string> {
  const normalizedCode = normalizeParentCode(code);
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`${salt}:${normalizedCode}`),
  );
  return bytesToLowerHex(new Uint8Array(digest));
}

export function getParentAccessStatus(
  student: Pick<Student, 'hasParentCode' | 'parentEnabled'>,
): ParentAccessStatus {
  if (!student.hasParentCode) return 'unset';
  return student.parentEnabled === false ? 'disabled' : 'enabled';
}

function escapeCsvCell(cell: string): string {
  // Neutralize spreadsheet formula injection for untrusted names starting with =, +, -, @, tab, CR
  const safe = /^[=+\-@\t\r]/.test(cell) ? `'${cell}` : cell;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function generateParentCodeCsv(
  items: Array<{ name: string; code: string }>,
): string {
  const headers = ['学生姓名', '家长端专属访问码'];
  const rows = items.map((item) => [item.name, item.code]);
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}`;
}

export const QR_TOKEN_BYTES = 24;

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateQrToken(): string {
  const bytes = new Uint8Array(QR_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function hashQrToken(salt: string, qrToken: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`${salt}:${qrToken}`),
  );
  return bytesToLowerHex(new Uint8Array(digest));
}

export function normalizeParentAppUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isValidParentAppUrl(raw: string): boolean {
  const trimmed = normalizeParentAppUrl(raw);
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildParentQrUrl(
  parentAppUrl: string,
  studentId: string,
  qrToken: string,
): string {
  const base = normalizeParentAppUrl(parentAppUrl);
  if (!base) return '';
  return `${base}/?sid=${encodeURIComponent(studentId)}&qt=${encodeURIComponent(qrToken)}`;
}
