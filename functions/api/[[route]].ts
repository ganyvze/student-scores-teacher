export interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
  meta?: {
    last_row_id?: number;
    changes?: number;
    [key: string]: unknown;
  };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
}

export interface Env {
  DB?: D1Database;
  ACCESS_PASSWORD?: string;
  SESSION_SECRET?: string;
  COOKIE_SECRET?: string;
  PARENT_APP_URL?: string;
  OPENROUTER_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

export interface PagesContext {
  request: Request;
  env: Env;
  params?: Record<string, string | string[]>;
}

interface SessionPayload {
  role: 'teacher';
  iat: number;
  exp: number | null;
  nonce: string;
}

interface ClassRow {
  id: number;
  name: string;
  created_at: number | null;
}

interface StudentRow {
  id: number;
  class_id: number | null;
  name: string;
  parent_code_hash: string | null;
  parent_code_salt: string | null;
  qr_token_hash: string | null;
  qr_token_enc: string | null;
  code_version: number | null;
  parent_enabled: number | null;
  failed_attempts: number | null;
  lock_until: number | null;
  created_at: number | null;
}

interface QuizRow {
  id: number;
  class_id: number | null;
  title: string;
  quiz_date: string;
  max_score: number;
  created_at: number | null;
}

interface ScoreRow {
  id: number;
  student_id: number;
  quiz_id: number;
  score: number | null;
  cell_color: string | null;
  updated_at: number | null;
}

interface LoginAttemptRow {
  ip: string;
  failed_attempts: number | null;
  lock_until: number | null;
  updated_at: number | null;
}

const SESSION_COOKIE_NAME = 'jianji_session';
// 10 years in seconds (within signed 32-bit int; combined with exp: null and silent renewal for permanent login)
const SESSION_COOKIE_MAX_AGE_SECONDS = 10 * 365 * 24 * 60 * 60;
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

const DEFAULT_CLASS_NAME = '默认班级';
const CLASS_NAME_MAX_LENGTH = 40;
const STUDENT_NAME_MAX_LENGTH = 40;
const QUIZ_TITLE_MAX_LENGTH = 60;
const QUIZ_MAX_SCORE_LIMIT = 1000;
const QUIZ_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const NUMERIC_ID_REGEX = /^\d{1,18}$/;

// 32-char charset without confusing characters (0, O, 1, I) -> zero modulo bias with byte % 32
const PARENT_CODE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PARENT_CODE_LENGTH = 8;
const PARENT_CODE_SALT_BYTES = 16;
const QR_TOKEN_BYTES = 24;
const QR_AES_IV_BYTES = 12;

const REQUIRED_STUDENT_COLUMNS: Array<{ name: string; definition: string }> = [
  { name: 'class_id', definition: 'INTEGER DEFAULT 1' },
  { name: 'parent_code_hash', definition: 'TEXT' },
  { name: 'parent_code_salt', definition: 'TEXT' },
  { name: 'qr_token_hash', definition: 'TEXT' },
  { name: 'qr_token_enc', definition: 'TEXT' },
  { name: 'code_version', definition: 'INTEGER DEFAULT 1' },
  { name: 'parent_enabled', definition: 'INTEGER DEFAULT 1' },
  { name: 'failed_attempts', definition: 'INTEGER DEFAULT 0' },
  { name: 'lock_until', definition: 'INTEGER' },
  { name: 'created_at', definition: 'INTEGER' },
];

const CELL_COLOR_PRESET_IDS = new Set([
  'rose',
  'amber',
  'emerald',
  'sky',
  'violet',
  'slate',
]);
const CELL_COLOR_HEX_REGEX = /^#[0-9a-f]{6}$/;

function normalizeCellColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (CELL_COLOR_PRESET_IDS.has(trimmed)) return trimmed;
  if (CELL_COLOR_HEX_REGEX.test(trimmed)) return trimmed;
  return null;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, private',
  });
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
}

function bytesToLowerHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function normalizeParentCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function generateParentCode(): string {
  const bytes = new Uint8Array(PARENT_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < PARENT_CODE_LENGTH; i++) {
    raw += PARENT_CODE_CHARSET[bytes[i] % PARENT_CODE_CHARSET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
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

export function generateQrToken(): string {
  const bytes = new Uint8Array(QR_TOKEN_BYTES);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashQrToken(salt: string, qrToken: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`${salt}:${qrToken}`),
  );
  return bytesToLowerHex(new Uint8Array(digest));
}

function getQrEncryptionSecretSource(env: Env): string | null {
  const cookieSecret = env.COOKIE_SECRET?.trim();
  if (cookieSecret) return cookieSecret;
  const accessPassword = env.ACCESS_PASSWORD?.trim();
  if (accessPassword) return accessPassword;
  return null;
}

async function deriveQrAesKey(env: Env): Promise<CryptoKey> {
  const secret = getQrEncryptionSecretSource(env);
  if (!secret) {
    throw new Error('COOKIE_SECRET or ACCESS_PASSWORD is not configured');
  }
  const keyBytes = await crypto.subtle.digest('SHA-256', textEncoder.encode(secret));
  return crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptQrToken(qrToken: string, env: Env): Promise<string> {
  const key = await deriveQrAesKey(env);
  const iv = new Uint8Array(new ArrayBuffer(QR_AES_IV_BYTES));
  crypto.getRandomValues(iv);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(qrToken),
  );
  return `${toBase64Url(iv)}.${toBase64Url(new Uint8Array(cipherBuffer))}`;
}

export async function decryptQrToken(
  encrypted: string | null | undefined,
  env: Env,
): Promise<string | null> {
  if (!encrypted) return null;
  const parts = encrypted.split('.');
  if (parts.length !== 2) return null;
  const iv = fromBase64Url(parts[0]);
  const cipherBytes = fromBase64Url(parts[1]);
  if (!iv || !cipherBytes || iv.length !== QR_AES_IV_BYTES) return null;
  try {
    const key = await deriveQrAesKey(env);
    const plainBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      cipherBytes,
    );
    return textDecoder.decode(plainBuffer);
  } catch {
    return null;
  }
}

function normalizeParentAppUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function isValidParentAppUrl(raw: string): boolean {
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
  studentId: string | number,
  qrToken: string,
): string {
  const base = normalizeParentAppUrl(parentAppUrl);
  if (!base) return '';
  return `${base}/?sid=${encodeURIComponent(String(studentId))}&qt=${encodeURIComponent(qrToken)}`;
}

function resolveParentAppUrl(env: Env): string {
  const fromEnv =
    typeof env.PARENT_APP_URL === 'string' ? normalizeParentAppUrl(env.PARENT_APP_URL) : '';
  return fromEnv && isValidParentAppUrl(fromEnv) ? fromEnv : '';
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function timingSafeEqualStrings(a: string, b: string): Promise<boolean> {
  const digestA = new Uint8Array(
    await crypto.subtle.digest('SHA-256', textEncoder.encode(a)),
  );
  const digestB = new Uint8Array(
    await crypto.subtle.digest('SHA-256', textEncoder.encode(b)),
  );
  let diff = 0;
  for (let i = 0; i < digestA.length; i++) {
    diff |= digestA[i] ^ digestB[i];
  }
  return diff === 0;
}

async function deriveHmacKey(secretSource: string): Promise<CryptoKey> {
  const baseMaterial = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`jianji-gradebook-hmac-v1:${secretSource}`),
  );
  return crypto.subtle.importKey(
    'raw',
    baseMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

function getSigningSecretSource(env: Env): string | null {
  const sessionSecret = env.SESSION_SECRET?.trim();
  if (sessionSecret) return sessionSecret;
  const accessPassword = env.ACCESS_PASSWORD?.trim();
  if (accessPassword) return accessPassword;
  return null;
}

export async function createSessionToken(env: Env, nowMs = Date.now()): Promise<string> {
  const secretSource = getSigningSecretSource(env);
  if (!secretSource) {
    throw new Error('ACCESS_PASSWORD is not configured');
  }
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const payload: SessionPayload = {
    role: 'teacher',
    iat: nowMs,
    exp: null,
    nonce: toBase64Url(nonceBytes),
  };
  const payloadEncoded = toBase64Url(textEncoder.encode(JSON.stringify(payload)));
  const key = await deriveHmacKey(secretSource);
  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    textEncoder.encode(payloadEncoded),
  );
  const sigEncoded = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadEncoded}.${sigEncoded}`;
}

export async function verifySessionToken(
  token: string | null | undefined,
  env: Env,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!token) return false;
  const secretSource = getSigningSecretSource(env);
  if (!secretSource) return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadEncoded, sigEncoded] = parts;
  if (!payloadEncoded || !sigEncoded) return false;

  const sigBytes = fromBase64Url(sigEncoded);
  if (!sigBytes) return false;

  const key = await deriveHmacKey(secretSource);
  const isSigValid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    textEncoder.encode(payloadEncoded),
  );
  if (!isSigValid) return false;

  const payloadBytes = fromBase64Url(payloadEncoded);
  if (!payloadBytes) return false;
  try {
    const parsed = JSON.parse(textDecoder.decode(payloadBytes)) as Partial<SessionPayload>;
    if (
      parsed.role !== 'teacher' ||
      typeof parsed.iat !== 'number'
    ) {
      return false;
    }
    if (parsed.exp !== undefined && parsed.exp !== null) {
      if (
        typeof parsed.exp !== 'number' ||
        !Number.isFinite(parsed.exp) ||
        parsed.exp <= nowMs
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

function buildSessionCookieHeader(request: Request, token: string, maxAgeSeconds: number): string {
  const url = new URL(request.url);
  const isHttps =
    url.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function isSameOriginSafeMutation(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const origin = request.headers.get('origin');
  const host =
    request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  return true;
}

function getClientIp(request: Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp.slice(0, 64);
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded.slice(0, 64);
  return 'unknown';
}

export async function ensureSchema(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS classes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL DEFAULT 1,
        name TEXT NOT NULL,
        parent_code_hash TEXT,
        parent_code_salt TEXT,
        qr_token_hash TEXT,
        qr_token_enc TEXT,
        code_version INTEGER DEFAULT 1,
        parent_enabled INTEGER DEFAULT 1,
        failed_attempts INTEGER DEFAULT 0,
        lock_until INTEGER,
        created_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS quizzes (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        class_id INTEGER NOT NULL DEFAULT 1,
        title TEXT NOT NULL,
        quiz_date TEXT NOT NULL,
        max_score REAL NOT NULL DEFAULT 100,
        created_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS scores (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        student_id INTEGER NOT NULL,
        quiz_id INTEGER NOT NULL,
        score REAL,
        cell_color TEXT,
        updated_at INTEGER,
        UNIQUE(student_id, quiz_id)
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS login_attempts (
        ip TEXT PRIMARY KEY,
        failed_attempts INTEGER DEFAULT 0,
        lock_until INTEGER,
        updated_at INTEGER
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at INTEGER
      )`,
    ),
  ]);

  let migratedClassColumn = false;

  // Auto-migrate legacy students tables by checking PRAGMA table_info(students)
  const pragmaRes = await db
    .prepare('PRAGMA table_info(students)')
    .all<{ name: string }>();
  const existingColumns = new Set((pragmaRes.results ?? []).map((col) => col.name));

  for (const col of REQUIRED_STUDENT_COLUMNS) {
    if (!existingColumns.has(col.name)) {
      await db
        .prepare(`ALTER TABLE students ADD COLUMN ${col.name} ${col.definition}`)
        .run();
      if (col.name === 'class_id') migratedClassColumn = true;
    }
  }

  // Auto-migrate legacy quizzes tables by checking PRAGMA table_info(quizzes)
  const quizzesPragmaRes = await db
    .prepare('PRAGMA table_info(quizzes)')
    .all<{ name: string }>();
  const existingQuizColumns = new Set((quizzesPragmaRes.results ?? []).map((col) => col.name));
  if (!existingQuizColumns.has('class_id')) {
    await db.prepare('ALTER TABLE quizzes ADD COLUMN class_id INTEGER DEFAULT 1').run();
    migratedClassColumn = true;
  }

  // Auto-migrate legacy scores tables by checking PRAGMA table_info(scores)
  const scoresPragmaRes = await db
    .prepare('PRAGMA table_info(scores)')
    .all<{ name: string }>();
  const existingScoreColumns = new Set((scoresPragmaRes.results ?? []).map((col) => col.name));
  if (!existingScoreColumns.has('cell_color')) {
    await db.prepare('ALTER TABLE scores ADD COLUMN cell_color TEXT').run();
  }

  // Ensure at least one default class exists and backfill legacy rows with NULL class_id
  const classesRes = await db
    .prepare('SELECT id, name, created_at FROM classes ORDER BY id ASC')
    .all<ClassRow>();
  const existingClasses = classesRes.results ?? [];
  let defaultClassId: number | null =
    existingClasses.length > 0 ? Number(existingClasses[0].id) : null;

  if (defaultClassId === null) {
    const insertDefaultRes = await db
      .prepare('INSERT INTO classes (name, created_at) VALUES (?, ?)')
      .bind(DEFAULT_CLASS_NAME, Date.now())
      .run();
    defaultClassId = Number(insertDefaultRes.meta?.last_row_id ?? 1) || 1;
    migratedClassColumn = true;
  }

  if (migratedClassColumn) {
    await db.batch([
      db.prepare('UPDATE students SET class_id = ? WHERE class_id IS NULL').bind(defaultClassId),
      db.prepare('UPDATE quizzes SET class_id = ? WHERE class_id IS NULL').bind(defaultClassId),
    ]);
  }
}

interface ApiClassItem {
  id: string;
  name: string;
  createdAtMs: number;
}

function sortClassItemsByName(items: ApiClassItem[]): ApiClassItem[] {
  return [...items].sort((a, b) => {
    const cmp = a.name.trim().localeCompare(b.name.trim(), 'zh-Hans-CN', {
      numeric: true,
      sensitivity: 'base',
    });
    if (cmp !== 0) return cmp;
    return Number(a.id) - Number(b.id);
  });
}

function buildUniqueCopyClassName(sourceName: string, existingNames: string[]): string {
  const existingSet = new Set(existingNames.map((n) => n.trim()));
  const base = sourceName.trim() || DEFAULT_CLASS_NAME;

  const formatWithSuffix = (suffix: string): string => {
    const maxBaseLen = Math.max(1, CLASS_NAME_MAX_LENGTH - suffix.length);
    return `${base.slice(0, maxBaseLen).trimEnd()}${suffix}`.slice(0, CLASS_NAME_MAX_LENGTH);
  };

  const first = formatWithSuffix(' (副本)');
  if (!existingSet.has(first)) return first;

  for (let i = 2; i <= 500; i++) {
    const candidate = formatWithSuffix(` (副本 ${i})`);
    if (!existingSet.has(candidate)) return candidate;
  }
  return formatWithSuffix(` (${Date.now()})`);
}

async function listSortedClasses(db: D1Database): Promise<ApiClassItem[]> {
  const res = await db
    .prepare('SELECT id, name, created_at FROM classes ORDER BY id ASC')
    .all<ClassRow>();
  const now = Date.now();
  const items: ApiClassItem[] = (res.results ?? []).map((row) => ({
    id: String(row.id),
    name: row.name,
    createdAtMs: Number(row.created_at ?? now),
  }));
  return sortClassItemsByName(items);
}

async function resolveTargetClass(
  db: D1Database,
  rawClassId: unknown,
): Promise<
  | { ok: true; classId: number; targetClass: ApiClassItem; classes: ApiClassItem[] }
  | { ok: false; status: number; error: string }
> {
  const classes = await listSortedClasses(db);
  if (classes.length === 0) {
    return { ok: false, status: 500, error: '尚未初始化班级数据' };
  }

  const hasExplicit =
    (typeof rawClassId === 'string' && rawClassId.trim().length > 0) ||
    (typeof rawClassId === 'number' && Number.isFinite(rawClassId));

  if (!hasExplicit) {
    const first = classes[0];
    return {
      ok: true,
      classId: Number(first.id),
      targetClass: first,
      classes,
    };
  }

  const parsedId = parseFlexiblePositiveIntId(rawClassId);
  if (parsedId === null) {
    return { ok: false, status: 400, error: '无效的班级 ID' };
  }

  const found = classes.find((c) => Number(c.id) === parsedId);
  if (!found) {
    return { ok: false, status: 404, error: '班级不存在' };
  }

  return {
    ok: true,
    classId: parsedId,
    targetClass: found,
    classes,
  };
}

function roundToOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

function parsePositiveIntId(raw: string): number | null {
  if (!NUMERIC_ID_REGEX.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function sanitizeQuizPayload(
  raw: {
    title?: unknown;
    date?: unknown;
    maxScore?: unknown;
    scores?: unknown;
  },
) {
  const title =
    typeof raw.title === 'string' ? raw.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH) : '';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const maxScoreRaw = Number(raw.maxScore);

  if (!title) {
    return { error: '请填写名称' } as const;
  }
  if (!QUIZ_DATE_REGEX.test(date)) {
    return { error: '日期格式无效，需为 YYYY-MM-DD' } as const;
  }
  if (!Number.isFinite(maxScoreRaw) || maxScoreRaw <= 0 || maxScoreRaw > QUIZ_MAX_SCORE_LIMIT) {
    return { error: `满分需在 1 至 ${QUIZ_MAX_SCORE_LIMIT} 之间` } as const;
  }
  const maxScore = roundToOneDecimal(maxScoreRaw);
  const cleanScores: Record<number, number> = {};

  if (raw.scores && typeof raw.scores === 'object' && !Array.isArray(raw.scores)) {
    for (const [sid, val] of Object.entries(raw.scores as Record<string, unknown>)) {
      const studentId = parsePositiveIntId(sid);
      if (studentId === null) continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        if (val < 0 || val > maxScore) {
          return { error: `学生分数需在 0 至 ${maxScore} 之间` } as const;
        }
        cleanScores[studentId] = roundToOneDecimal(val);
      }
    }
  }

  return { title, date, maxScore, scores: cleanScores } as const;
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  if (!isSameOriginSafeMutation(request)) {
    return jsonResponse({ error: '跨域请求被拒绝' }, 403);
  }

  const configuredPassword = env.ACCESS_PASSWORD?.trim() ?? '';
  const passwordConfigured = configuredPassword.length > 0;

  // 1. Public health check
  if (path === '/api/health' && method === 'GET') {
    return jsonResponse({
      ok: true,
      mode: 'cloudflare-d1',
      passwordConfigured,
      dbBound: Boolean(env.DB),
    });
  }

  // 2. Public session status check (also refreshes permanent cookie Max-Age when active)
  if (path === '/api/auth/session' && method === 'GET') {
    const token = parseCookie(request.headers.get('cookie'), SESSION_COOKIE_NAME);
    const authenticated = await verifySessionToken(token, env);
    if (authenticated && token) {
      const refreshedCookie = buildSessionCookieHeader(
        request,
        token,
        SESSION_COOKIE_MAX_AGE_SECONDS,
      );
      return jsonResponse({ authenticated, passwordConfigured }, 200, {
        'Set-Cookie': refreshedCookie,
      });
    }
    return jsonResponse({ authenticated, passwordConfigured });
  }

  // 3. Login with ACCESS_PASSWORD (with IP rate limiting stored in login_attempts using Date.now() ms)
  if (path === '/api/auth/login' && method === 'POST') {
    if (!passwordConfigured) {
      return jsonResponse(
        { error: '尚未配置 ACCESS_PASSWORD 环境变量，请在 Cloudflare Pages 后台设置访问密码。' },
        503,
      );
    }

    const body = await readJsonBody<{ password?: unknown }>(request);
    const inputPassword = typeof body?.password === 'string' ? body.password : '';
    if (!inputPassword) {
      return jsonResponse({ error: '请输入访问密码' }, 400);
    }

    const now = Date.now();
    const clientIp = getClientIp(request);

    if (env.DB) {
      await ensureSchema(env.DB);
      const attempt = await env.DB
        .prepare('SELECT ip, failed_attempts, lock_until, updated_at FROM login_attempts WHERE ip = ?')
        .bind(clientIp)
        .first<LoginAttemptRow>();

      if (attempt && typeof attempt.lock_until === 'number' && attempt.lock_until > now) {
        const waitMinutes = Math.max(1, Math.ceil((attempt.lock_until - now) / 60000));
        return jsonResponse(
          { error: `尝试次数过多，请 ${waitMinutes} 分钟后再试` },
          429,
        );
      }
    }

    const matches = await timingSafeEqualStrings(inputPassword, configuredPassword);
    if (!matches) {
      if (env.DB) {
        const current = await env.DB
          .prepare('SELECT ip, failed_attempts, lock_until, updated_at FROM login_attempts WHERE ip = ?')
          .bind(clientIp)
          .first<LoginAttemptRow>();
        const prevFailed =
          current && (!current.lock_until || current.lock_until <= now)
            ? Number(current.failed_attempts ?? 0)
            : 0;
        const nextFailed = prevFailed + 1;
        const nextLockUntil =
          nextFailed >= LOGIN_MAX_FAILED_ATTEMPTS ? now + LOGIN_LOCK_DURATION_MS : null;

        await env.DB
          .prepare(
            `INSERT INTO login_attempts (ip, failed_attempts, lock_until, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(ip) DO UPDATE SET
               failed_attempts = excluded.failed_attempts,
               lock_until = excluded.lock_until,
               updated_at = excluded.updated_at`,
          )
          .bind(clientIp, nextFailed, nextLockUntil, now)
          .run();

        if (nextLockUntil) {
          return jsonResponse(
            { error: '密码连续错误次数过多，已锁定 15 分钟' },
            429,
          );
        }
      }
      return jsonResponse({ error: '访问密码不正确，请重试' }, 401);
    }

    if (env.DB) {
      await env.DB
        .prepare('DELETE FROM login_attempts WHERE ip = ?')
        .bind(clientIp)
        .run();
    }

    const token = await createSessionToken(env, now);
    const cookieHeader = buildSessionCookieHeader(request, token, SESSION_COOKIE_MAX_AGE_SECONDS);
    return jsonResponse({ ok: true, authenticated: true }, 200, {
      'Set-Cookie': cookieHeader,
    });
  }

  // 4. Logout
  if (path === '/api/auth/logout' && method === 'POST') {
    const cookieHeader = buildSessionCookieHeader(request, '', 0);
    return jsonResponse({ ok: true, authenticated: false }, 200, {
      'Set-Cookie': cookieHeader,
    });
  }

  // All remaining /api/* routes require valid HttpOnly session cookie
  const token = parseCookie(request.headers.get('cookie'), SESSION_COOKIE_NAME);
  const authenticated = await verifySessionToken(token, env);
  if (!authenticated) {
    return jsonResponse({ error: '未登录或会话已过期，请重新输入访问密码' }, 401);
  }

  if (!env.DB) {
    return jsonResponse({ error: '未绑定 Cloudflare D1 数据库（变量名需为 DB）' }, 500);
  }

  const db = env.DB;
  await ensureSchema(db);

  // GET /api/classes (sorted by class name)
  if (path === '/api/classes' && method === 'GET') {
    const classes = await listSortedClasses(db);
    return jsonResponse({ ok: true, classes });
  }

  // POST /api/classes (create a new independent class)
  if (path === '/api/classes' && method === 'POST') {
    const body = await readJsonBody<{ name?: unknown }>(request);
    const name =
      typeof body?.name === 'string' ? body.name.trim().slice(0, CLASS_NAME_MAX_LENGTH) : '';
    if (!name) {
      return jsonResponse({ error: '请输入班级名称' }, 400);
    }

    const duplicate = await db
      .prepare('SELECT id FROM classes WHERE TRIM(name) = ?')
      .bind(name)
      .first<{ id: number }>();
    if (duplicate) {
      return jsonResponse({ error: '已存在同名班级' }, 409);
    }

    const now = Date.now();
    const insertRes = await db
      .prepare('INSERT INTO classes (name, created_at) VALUES (?, ?)')
      .bind(name, now)
      .run();
    const id = String(insertRes.meta?.last_row_id ?? 1);

    return jsonResponse(
      {
        ok: true,
        classItem: { id, name, createdAtMs: now },
      },
      201,
    );
  }

  // POST /api/classes/:id/copy (duplicate class students, quizzes, scores, and cell colors without parent credentials)
  const classCopyMatch = path.match(/^\/api\/classes\/(\d{1,18})\/copy$/);
  if (classCopyMatch && method === 'POST') {
    const sourceClassId = parsePositiveIntId(classCopyMatch[1]);
    if (sourceClassId === null) {
      return jsonResponse({ error: '无效的班级 ID' }, 400);
    }

    const classes = await listSortedClasses(db);
    const sourceClass = classes.find((c) => Number(c.id) === sourceClassId);
    if (!sourceClass) {
      return jsonResponse({ error: '班级不存在' }, 404);
    }

    const body = await readJsonBody<{ name?: unknown }>(request);
    let targetName = '';
    if (typeof body?.name === 'string' && body.name.trim()) {
      targetName = body.name.trim().slice(0, CLASS_NAME_MAX_LENGTH);
      const duplicate = await db
        .prepare('SELECT id FROM classes WHERE TRIM(name) = ?')
        .bind(targetName)
        .first<{ id: number }>();
      if (duplicate) {
        return jsonResponse({ error: '已存在同名班级' }, 409);
      }
    } else {
      targetName = buildUniqueCopyClassName(
        sourceClass.name,
        classes.map((c) => c.name),
      );
    }

    const [srcStudentsRes, srcQuizzesRes, srcScoresRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, name, created_at
           FROM students
           WHERE class_id = ?
           ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
        )
        .bind(sourceClassId)
        .all<{ id: number; name: string; created_at: number | null }>(),
      db
        .prepare(
          `SELECT id, title, quiz_date, max_score, created_at
           FROM quizzes
           WHERE class_id = ?
           ORDER BY quiz_date ASC, COALESCE(created_at, 0) ASC, id ASC`,
        )
        .bind(sourceClassId)
        .all<{
          id: number;
          title: string;
          quiz_date: string;
          max_score: number;
          created_at: number | null;
        }>(),
      db
        .prepare(
          `SELECT sc.student_id, sc.quiz_id, sc.score, sc.cell_color
           FROM scores sc
           INNER JOIN quizzes q ON q.id = sc.quiz_id
           INNER JOIN students st ON st.id = sc.student_id
           WHERE q.class_id = ? AND st.class_id = ?`,
        )
        .bind(sourceClassId, sourceClassId)
        .all<{
          student_id: number;
          quiz_id: number;
          score: number | null;
          cell_color: string | null;
        }>(),
    ]);

    const now = Date.now();
    const insertClassRes = await db
      .prepare('INSERT INTO classes (name, created_at) VALUES (?, ?)')
      .bind(targetName, now)
      .run();
    const newClassId = Number(insertClassRes.meta?.last_row_id ?? 0);
    if (!Number.isSafeInteger(newClassId) || newClassId <= 0) {
      return jsonResponse({ error: '复制班级失败' }, 500);
    }

    const studentIdMap = new Map<number, number>();
    const srcStudents = srcStudentsRes.results ?? [];
    for (let i = 0; i < srcStudents.length; i++) {
      const stu = srcStudents[i];
      const res = await db
        .prepare(
          `INSERT INTO students (
             class_id, name, code_version, parent_enabled, failed_attempts, lock_until, created_at
           ) VALUES (?, ?, 1, 1, 0, NULL, ?)`,
        )
        .bind(newClassId, stu.name, Number(stu.created_at ?? now + i))
        .run();
      const newStudentId = Number(res.meta?.last_row_id ?? 0);
      if (Number.isSafeInteger(newStudentId) && newStudentId > 0) {
        studentIdMap.set(Number(stu.id), newStudentId);
      }
    }

    const quizIdMap = new Map<number, number>();
    const srcQuizzes = srcQuizzesRes.results ?? [];
    for (let i = 0; i < srcQuizzes.length; i++) {
      const qz = srcQuizzes[i];
      const res = await db
        .prepare(
          'INSERT INTO quizzes (class_id, title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(newClassId, qz.title, qz.quiz_date, Number(qz.max_score), Number(qz.created_at ?? now + i))
        .run();
      const newQuizId = Number(res.meta?.last_row_id ?? 0);
      if (Number.isSafeInteger(newQuizId) && newQuizId > 0) {
        quizIdMap.set(Number(qz.id), newQuizId);
      }
    }

    const scoreStatements: D1PreparedStatement[] = [];
    for (const sc of srcScoresRes.results ?? []) {
      const mappedStudentId = studentIdMap.get(Number(sc.student_id));
      const mappedQuizId = quizIdMap.get(Number(sc.quiz_id));
      if (!mappedStudentId || !mappedQuizId) continue;
      const cleanColor = normalizeCellColor(sc.cell_color);
      const cleanScore =
        sc.score !== null && sc.score !== undefined && Number.isFinite(Number(sc.score))
          ? Number(sc.score)
          : null;
      if (cleanScore === null && cleanColor === null) continue;
      scoreStatements.push(
        db
          .prepare(
            'INSERT INTO scores (student_id, quiz_id, score, cell_color, updated_at) VALUES (?, ?, ?, ?, ?)',
          )
          .bind(mappedStudentId, mappedQuizId, cleanScore, cleanColor, now),
      );
    }

    if (scoreStatements.length > 0) {
      await db.batch(scoreStatements);
    }

    return jsonResponse(
      {
        ok: true,
        classItem: { id: String(newClassId), name: targetName, createdAtMs: now },
      },
      201,
    );
  }

  // PATCH or DELETE /api/classes/:id
  const classMatch = path.match(/^\/api\/classes\/(\d{1,18})$/);
  if (classMatch) {
    const targetClassId = parsePositiveIntId(classMatch[1]);
    if (targetClassId === null) {
      return jsonResponse({ error: '无效的班级 ID' }, 400);
    }

    const allClasses = await listSortedClasses(db);
    const existingClass = allClasses.find((c) => Number(c.id) === targetClassId);
    if (!existingClass) {
      return jsonResponse({ error: '班级不存在' }, 404);
    }

    if (method === 'PATCH') {
      const body = await readJsonBody<{ name?: unknown }>(request);
      const name =
        typeof body?.name === 'string' ? body.name.trim().slice(0, CLASS_NAME_MAX_LENGTH) : '';
      if (!name) {
        return jsonResponse({ error: '请输入班级名称' }, 400);
      }

      const duplicate = await db
        .prepare('SELECT id FROM classes WHERE TRIM(name) = ? AND id != ?')
        .bind(name, targetClassId)
        .first<{ id: number }>();
      if (duplicate) {
        return jsonResponse({ error: '已存在同名班级' }, 409);
      }

      await db
        .prepare('UPDATE classes SET name = ? WHERE id = ?')
        .bind(name, targetClassId)
        .run();

      return jsonResponse({
        ok: true,
        classItem: {
          id: String(targetClassId),
          name,
          createdAtMs: existingClass.createdAtMs,
        },
      });
    }

    if (method === 'DELETE') {
      if (allClasses.length <= 1) {
        return jsonResponse({ error: '至少保留一个班级' }, 400);
      }

      await db.batch([
        db
          .prepare(
            `DELETE FROM scores
             WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)
                OR quiz_id IN (SELECT id FROM quizzes WHERE class_id = ?)`,
          )
          .bind(targetClassId, targetClassId),
        db.prepare('DELETE FROM quizzes WHERE class_id = ?').bind(targetClassId),
        db.prepare('DELETE FROM students WHERE class_id = ?').bind(targetClassId),
        db.prepare('DELETE FROM classes WHERE id = ?').bind(targetClassId),
      ]);

      const remaining = allClasses.filter((c) => Number(c.id) !== targetClassId);
      return jsonResponse({
        ok: true,
        deletedClassId: String(targetClassId),
        nextClassId: remaining[0]?.id ?? null,
        classes: remaining,
      });
    }
  }

  // GET /api/gradebook (scoped strictly by classId; never returns parent_code_hash or parent_code_salt)
  if (path === '/api/gradebook' && method === 'GET') {
    const resolved = await resolveTargetClass(db, url.searchParams.get('classId'));
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId, classes } = resolved;

    const now = Date.now();
    const [studentsRes, quizzesRes, scoresRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, class_id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
                  code_version, parent_enabled, failed_attempts, lock_until, created_at
           FROM students
           WHERE class_id = ?
           ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
        )
        .bind(classId)
        .all<StudentRow>(),
      db
        .prepare(
          `SELECT id, class_id, title, quiz_date, max_score, created_at
           FROM quizzes
           WHERE class_id = ?
           ORDER BY quiz_date ASC, COALESCE(created_at, 0) ASC, id ASC`,
        )
        .bind(classId)
        .all<QuizRow>(),
      db
        .prepare(
          `SELECT sc.id, sc.student_id, sc.quiz_id, sc.score, sc.cell_color, sc.updated_at
           FROM scores sc
           INNER JOIN quizzes q ON q.id = sc.quiz_id
           INNER JOIN students st ON st.id = sc.student_id
           WHERE q.class_id = ? AND st.class_id = ?`,
        )
        .bind(classId, classId)
        .all<ScoreRow>(),
    ]);

    const scoreMapByQuiz = new Map<string, Record<string, number>>();
    const colorMapByQuiz = new Map<string, Record<string, string>>();
    for (const row of scoresRes.results ?? []) {
      const quizKey = String(row.quiz_id);
      const studentKey = String(row.student_id);

      if (row.score !== null && row.score !== undefined) {
        const numeric = Number(row.score);
        if (Number.isFinite(numeric)) {
          let bucket = scoreMapByQuiz.get(quizKey);
          if (!bucket) {
            bucket = {};
            scoreMapByQuiz.set(quizKey, bucket);
          }
          bucket[studentKey] = numeric;
        }
      }

      const cellColor = normalizeCellColor(row.cell_color);
      if (cellColor) {
        let colorBucket = colorMapByQuiz.get(quizKey);
        if (!colorBucket) {
          colorBucket = {};
          colorMapByQuiz.set(quizKey, colorBucket);
        }
        colorBucket[studentKey] = cellColor;
      }
    }

    const students = (studentsRes.results ?? []).map((row) => {
      const hasParentCode = Boolean(row.parent_code_hash && row.parent_code_salt);
      const hasQrToken = Boolean(row.qr_token_hash && row.qr_token_enc);
      const createdAtMs = Number(row.created_at ?? now);
      return {
        id: String(row.id),
        classId: String(row.class_id ?? classId),
        ownerId: 'd1',
        name: row.name,
        isSample: false,
        hasParentCode,
        hasQrToken,
        parentEnabled: row.parent_enabled === null || row.parent_enabled === undefined
          ? true
          : Number(row.parent_enabled) !== 0,
        codeVersion: Number(row.code_version ?? 1),
        isParentLocked: Boolean(row.lock_until && Number(row.lock_until) > now),
        createdAtMs,
        updatedAtMs: createdAtMs,
      };
    });

    const quizzes = (quizzesRes.results ?? []).map((row) => {
      const quizKey = String(row.id);
      const createdAtMs = Number(row.created_at ?? now);
      const cellColors = colorMapByQuiz.get(quizKey);
      return {
        id: quizKey,
        classId: String(row.class_id ?? classId),
        ownerId: 'd1',
        title: row.title,
        date: row.quiz_date,
        maxScore: Number(row.max_score),
        scores: scoreMapByQuiz.get(quizKey) ?? {},
        ...(cellColors ? { cellColors } : {}),
        isSample: false,
        createdAtMs,
        updatedAtMs: createdAtMs,
      };
    });

    return jsonResponse({ classId: String(classId), classes, students, quizzes });
  }

  // POST /api/gradebook/restore (scoped strictly to target classId & preserves parent_code_* credentials!)
  if (path === '/api/gradebook/restore' && method === 'POST') {
    const body = await readJsonBody<{
      classId?: unknown;
      students?: unknown;
      quizzes?: unknown;
    }>(request);

    if (!body || !Array.isArray(body.students) || !Array.isArray(body.quizzes)) {
      return jsonResponse({ error: '恢复数据格式无效' }, 400);
    }

    const resolved = await resolveTargetClass(db, body.classId);
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    const [existingRes, existingQuizzesRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, class_id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
                  code_version, parent_enabled, failed_attempts, lock_until, created_at
           FROM students`,
        )
        .all<StudentRow>(),
      db.prepare('SELECT id, class_id FROM quizzes').all<{ id: number; class_id: number | null }>(),
    ]);

    const otherClassStudentIds = new Set<number>();
    const credsById = new Map<number, StudentRow>();
    const credsByName = new Map<string, StudentRow>();
    for (const row of existingRes.results ?? []) {
      const rowClassId = Number(row.class_id ?? classId);
      if (rowClassId !== classId) {
        otherClassStudentIds.add(Number(row.id));
      } else {
        credsById.set(Number(row.id), row);
        credsByName.set(row.name.trim(), row);
      }
    }

    const otherClassQuizIds = new Set<number>();
    for (const row of existingQuizzesRes.results ?? []) {
      const rowClassId = Number(row.class_id ?? classId);
      if (rowClassId !== classId) {
        otherClassQuizIds.add(Number(row.id));
      }
    }

    const now = Date.now();
    const cleanStudents: Array<{
      id: number;
      name: string;
      createdAtMs: number;
      creds: StudentRow | null;
    }> = [];
    const validStudentIds = new Set<number>();
    const seenNames = new Set<string>();

    for (const item of body.students.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const id = typeof raw.id === 'string' ? parsePositiveIntId(raw.id.trim()) : null;
      const name =
        typeof raw.name === 'string'
          ? raw.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : '';
      if (id === null || !name || validStudentIds.has(id) || otherClassStudentIds.has(id)) {
        return jsonResponse({ error: '学生恢复数据无效' }, 400);
      }
      if (seenNames.has(name)) {
        return jsonResponse({ error: '已存在同名学生' }, 409);
      }
      validStudentIds.add(id);
      seenNames.add(name);
      const createdAtMs =
        typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
          ? Math.trunc(raw.createdAtMs)
          : now;
      const creds = credsById.get(id) ?? credsByName.get(name) ?? null;
      cleanStudents.push({ id, name, createdAtMs, creds });
    }

    const cleanQuizzes: Array<{
      id: number;
      title: string;
      date: string;
      maxScore: number;
      scores: Record<number, number>;
      cellColors: Record<number, string>;
      createdAtMs: number;
    }> = [];
    const seenQuizIds = new Set<number>();

    for (const item of body.quizzes.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const id = typeof raw.id === 'string' ? parsePositiveIntId(raw.id.trim()) : null;
      if (id === null || seenQuizIds.has(id) || otherClassQuizIds.has(id)) {
        return jsonResponse({ error: '小测恢复数据无效' }, 400);
      }
      const parsed = sanitizeQuizPayload(raw);
      if ('error' in parsed) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      const cleanColors: Record<number, string> = {};
      if (raw.cellColors && typeof raw.cellColors === 'object' && !Array.isArray(raw.cellColors)) {
        for (const [sid, val] of Object.entries(raw.cellColors as Record<string, unknown>)) {
          const studentId = parsePositiveIntId(sid);
          const color = normalizeCellColor(val);
          if (studentId !== null && color) {
            cleanColors[studentId] = color;
          }
        }
      }
      seenQuizIds.add(id);
      const createdAtMs =
        typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
          ? Math.trunc(raw.createdAtMs)
          : now;
      cleanQuizzes.push({
        id,
        title: parsed.title,
        date: parsed.date,
        maxScore: parsed.maxScore,
        scores: parsed.scores,
        cellColors: cleanColors,
        createdAtMs,
      });
    }

    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          `DELETE FROM scores
           WHERE student_id IN (SELECT id FROM students WHERE class_id = ?)
              OR quiz_id IN (SELECT id FROM quizzes WHERE class_id = ?)`,
        )
        .bind(classId, classId),
      db.prepare('DELETE FROM quizzes WHERE class_id = ?').bind(classId),
      db.prepare('DELETE FROM students WHERE class_id = ?').bind(classId),
    ];

    for (const s of cleanStudents) {
      statements.push(
        db
          .prepare(
            `INSERT INTO students (
               id, class_id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
               code_version, parent_enabled, failed_attempts, lock_until, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            s.id,
            classId,
            s.name,
            s.creds?.parent_code_hash ?? null,
            s.creds?.parent_code_salt ?? null,
            s.creds?.qr_token_hash ?? null,
            s.creds?.qr_token_enc ?? null,
            s.creds?.code_version ?? 1,
            s.creds?.parent_enabled ?? 1,
            s.creds?.failed_attempts ?? 0,
            s.creds?.lock_until ?? null,
            s.createdAtMs,
          ),
      );
    }

    for (const q of cleanQuizzes) {
      statements.push(
        db
          .prepare(
            'INSERT INTO quizzes (id, class_id, title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .bind(q.id, classId, q.title, q.date, q.maxScore, q.createdAtMs),
      );
      const rowStudentIds = new Set<number>([
        ...Object.keys(q.scores).map((k) => Number(k)),
        ...Object.keys(q.cellColors).map((k) => Number(k)),
      ]);
      for (const studentId of rowStudentIds) {
        if (!validStudentIds.has(studentId)) continue;
        const hasScore = Object.prototype.hasOwnProperty.call(q.scores, studentId);
        const scoreVal = hasScore ? q.scores[studentId] : null;
        const colorVal = q.cellColors[studentId] ?? null;
        if (scoreVal === null && colorVal === null) continue;
        statements.push(
          db
            .prepare(
              'INSERT INTO scores (student_id, quiz_id, score, cell_color, updated_at) VALUES (?, ?, ?, ?, ?)',
            )
            .bind(studentId, q.id, scoreVal, colorVal, now),
        );
      }
    }

    await db.batch(statements);
    return jsonResponse({ ok: true });
  }

  // GET /api/settings/parent-url (reads strictly from PARENT_APP_URL env var)
  if (path === '/api/settings/parent-url' && method === 'GET') {
    const parentAppUrl = resolveParentAppUrl(env);
    return jsonResponse({ ok: true, parentAppUrl });
  }

  // GET /api/students/qr-codes/batch (scoped by classId; decrypt existing QR tokens without resetting codes)
  if (path === '/api/students/qr-codes/batch' && method === 'GET') {
    const resolved = await resolveTargetClass(db, url.searchParams.get('classId'));
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    const parentAppUrl = resolveParentAppUrl(env);
    const rowsRes = await db
      .prepare(
        `SELECT id, name, parent_code_salt, qr_token_hash, qr_token_enc
         FROM students
         WHERE class_id = ?
         ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
      )
      .bind(classId)
      .all<Pick<StudentRow, 'id' | 'name' | 'parent_code_salt' | 'qr_token_hash' | 'qr_token_enc'>>();

    const rows = rowsRes.results ?? [];
    const items: Array<{ studentId: string; name: string; qrUrl: string }> = [];
    const decryptFailedStudents: Array<{ studentId: string; name: string }> = [];
    const initStatements: D1PreparedStatement[] = [];

    for (const row of rows) {
      let qrToken: string | null = null;
      if (row.qr_token_enc) {
        qrToken = await decryptQrToken(row.qr_token_enc, env);
        if (!qrToken) {
          decryptFailedStudents.push({ studentId: String(row.id), name: row.name });
          continue;
        }
      } else {
        const salt = row.parent_code_salt?.trim() || generateParentCodeSalt();
        qrToken = generateQrToken();
        const qrHash = await hashQrToken(salt, qrToken);
        const qrEnc = await encryptQrToken(qrToken, env);
        initStatements.push(
          db
            .prepare(
              `UPDATE students
               SET parent_code_salt = COALESCE(NULLIF(parent_code_salt, ''), ?),
                   qr_token_hash = ?,
                   qr_token_enc = ?
               WHERE id = ?`,
            )
            .bind(salt, qrHash, qrEnc, row.id),
        );
      }

      if (qrToken) {
        items.push({
          studentId: String(row.id),
          name: row.name,
          qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, row.id, qrToken) : '',
        });
      }
    }

    if (initStatements.length > 0) {
      await db.batch(initStatements);
    }

    return jsonResponse({ ok: true, parentAppUrl, items, decryptFailedStudents });
  }

  // POST /api/students/parent-codes/batch (scoped by classId; also generates qr_token_hash & qr_token_enc)
  if (path === '/api/students/parent-codes/batch' && method === 'POST') {
    const body = await readJsonBody<{ classId?: unknown }>(request);
    const resolved = await resolveTargetClass(
      db,
      body?.classId ?? url.searchParams.get('classId'),
    );
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    const parentAppUrl = resolveParentAppUrl(env);
    const unsetRes = await db
      .prepare(
        `SELECT id, name, code_version
         FROM students
         WHERE class_id = ?
           AND (parent_code_hash IS NULL OR parent_code_hash = ''
            OR parent_code_salt IS NULL OR parent_code_salt = '')
         ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
      )
      .bind(classId)
      .all<{ id: number; name: string; code_version: number | null }>();

    const targets = unsetRes.results ?? [];
    if (targets.length === 0) {
      return jsonResponse({ ok: true, items: [] });
    }

    const statements: D1PreparedStatement[] = [];
    const items: Array<{
      studentId: string;
      name: string;
      code: string;
      codeVersion: number;
      qrUrl?: string;
    }> = [];

    for (const row of targets) {
      const code = generateParentCode();
      const salt = generateParentCodeSalt();
      const hash = await hashParentCode(salt, code);
      const qrToken = generateQrToken();
      const qrHash = await hashQrToken(salt, qrToken);
      const qrEnc = await encryptQrToken(qrToken, env);
      const nextVersion = Number(row.code_version ?? 0) + 1;

      statements.push(
        db
          .prepare(
            `UPDATE students
             SET parent_code_hash = ?,
                 parent_code_salt = ?,
                 qr_token_hash = ?,
                 qr_token_enc = ?,
                 code_version = COALESCE(code_version, 0) + 1,
                 failed_attempts = 0,
                 lock_until = NULL,
                 parent_enabled = 1
             WHERE id = ?`,
          )
          .bind(hash, salt, qrHash, qrEnc, row.id),
      );
      items.push({
        studentId: String(row.id),
        name: row.name,
        code,
        codeVersion: nextVersion,
        qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, row.id, qrToken) : undefined,
      });
    }

    await db.batch(statements);
    return jsonResponse({ ok: true, items });
  }

  // POST /api/students (enforces per-class trimmed unique student names)
  if (path === '/api/students' && method === 'POST') {
    const body = await readJsonBody<{ classId?: unknown; names?: unknown }>(request);
    const resolved = await resolveTargetClass(db, body?.classId);
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    const rawNames = Array.isArray(body?.names) ? body.names : [];
    const trimmedInput = rawNames
      .filter((n): n is string => typeof n === 'string')
      .map((n) => n.trim().slice(0, STUDENT_NAME_MAX_LENGTH))
      .filter((n) => n.length > 0)
      .slice(0, 200);

    if (trimmedInput.length === 0) {
      return jsonResponse({ error: '请提供至少一位有效学生姓名' }, 400);
    }

    const existingRes = await db
      .prepare('SELECT name FROM students WHERE class_id = ?')
      .bind(classId)
      .all<{ name: string }>();
    const existingSet = new Set((existingRes.results ?? []).map((r) => r.name.trim()));
    const seenInBatch = new Set<string>();
    const uniqueNewNames: string[] = [];

    for (const name of trimmedInput) {
      if (existingSet.has(name) || seenInBatch.has(name)) {
        continue;
      }
      seenInBatch.add(name);
      uniqueNewNames.push(name);
    }

    if (uniqueNewNames.length === 0) {
      return jsonResponse({ error: '已存在同名学生' }, 409);
    }

    const now = Date.now();
    const statements: D1PreparedStatement[] = uniqueNewNames.map((name, idx) =>
      db
        .prepare(
          `INSERT INTO students (
             class_id, name, code_version, parent_enabled, failed_attempts, lock_until, created_at
           ) VALUES (?, ?, 1, 1, 0, NULL, ?)`,
        )
        .bind(classId, name, now + idx),
    );

    const results = await db.batch(statements);
    const created = uniqueNewNames.map((name, idx) => ({
      id: String(results[idx]?.meta?.last_row_id ?? idx + 1),
      classId: String(classId),
      name,
    }));

    return jsonResponse(
      {
        ok: true,
        created,
        skippedDuplicates: trimmedInput.length - uniqueNewNames.length,
      },
      201,
    );
  }

  // GET /api/students/:id/qr-code (decrypt without invalidating existing code or QR)
  const studentQrMatch = path.match(/^\/api\/students\/(\d{1,18})\/qr-code$/);
  if (studentQrMatch && method === 'GET') {
    const studentId = parsePositiveIntId(studentQrMatch[1]);
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const existing = await db
      .prepare(
        `SELECT id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
                code_version, parent_enabled
         FROM students WHERE id = ?`,
      )
      .bind(studentId)
      .first<Pick<
        StudentRow,
        | 'id'
        | 'name'
        | 'parent_code_hash'
        | 'parent_code_salt'
        | 'qr_token_hash'
        | 'qr_token_enc'
        | 'code_version'
        | 'parent_enabled'
      >>();

    if (!existing) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }

    const parentAppUrl = resolveParentAppUrl(env);
    let qrToken: string | null = null;

    if (existing.qr_token_enc) {
      qrToken = await decryptQrToken(existing.qr_token_enc, env);
      if (!qrToken) {
        return jsonResponse({
          ok: false,
          studentId: String(studentId),
          name: existing.name,
          parentAppUrl,
          decryptFailed: true,
          error: '历史二维码凭据无法解密（可能已修改登录密码），请点击「重置凭据」生成新二维码。',
        });
      }
    } else {
      // Lazily initialize QR token while preserving existing parent_code_salt, parent_code_hash & code_version
      const salt = existing.parent_code_salt?.trim() || generateParentCodeSalt();
      qrToken = generateQrToken();
      const qrHash = await hashQrToken(salt, qrToken);
      const qrEnc = await encryptQrToken(qrToken, env);
      await db
        .prepare(
          `UPDATE students
           SET parent_code_salt = COALESCE(NULLIF(parent_code_salt, ''), ?),
               qr_token_hash = ?,
               qr_token_enc = ?
           WHERE id = ?`,
        )
        .bind(salt, qrHash, qrEnc, studentId)
        .run();
    }

    return jsonResponse({
      ok: true,
      studentId: String(studentId),
      name: existing.name,
      qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, studentId, qrToken) : '',
      parentAppUrl,
      hasParentCode: Boolean(existing.parent_code_hash && existing.parent_code_salt),
      parentEnabled:
        existing.parent_enabled === null || existing.parent_enabled === undefined
          ? true
          : Number(existing.parent_enabled) !== 0,
      codeVersion: Number(existing.code_version ?? 1),
      decryptFailed: false,
    });
  }

  // POST /api/students/:id/parent-code (unified generate / reset BOTH access code and QR token)
  const parentCodeMatch = path.match(/^\/api\/students\/(\d{1,18})\/parent-code$/);
  if (parentCodeMatch && method === 'POST') {
    const studentId = parsePositiveIntId(parentCodeMatch[1]);
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, name, code_version FROM students WHERE id = ?')
      .bind(studentId)
      .first<{ id: number; name: string; code_version: number | null }>();

    if (!existing) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }

    const code = generateParentCode();
    const salt = generateParentCodeSalt();
    const hash = await hashParentCode(salt, code);
    const qrToken = generateQrToken();
    const qrHash = await hashQrToken(salt, qrToken);
    const qrEnc = await encryptQrToken(qrToken, env);
    const nextVersion = Number(existing.code_version ?? 0) + 1;
    const parentAppUrl = resolveParentAppUrl(env);

    await db
      .prepare(
        `UPDATE students
         SET parent_code_hash = ?,
             parent_code_salt = ?,
             qr_token_hash = ?,
             qr_token_enc = ?,
             code_version = COALESCE(code_version, 0) + 1,
             failed_attempts = 0,
             lock_until = NULL,
             parent_enabled = 1
         WHERE id = ?`,
      )
      .bind(hash, salt, qrHash, qrEnc, studentId)
      .run();

    return jsonResponse({
      ok: true,
      studentId: String(studentId),
      name: existing.name,
      code,
      qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, studentId, qrToken) : undefined,
      parentAppUrl,
      codeVersion: nextVersion,
      hasParentCode: true,
      hasQrToken: true,
      parentEnabled: true,
    });
  }

  // PATCH /api/students/:id/parent-status (enable / disable parent access)
  const parentStatusMatch = path.match(/^\/api\/students\/(\d{1,18})\/parent-status$/);
  if (parentStatusMatch && method === 'PATCH') {
    const studentId = parsePositiveIntId(parentStatusMatch[1]);
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const body = await readJsonBody<{ enabled?: unknown }>(request);
    if (typeof body?.enabled !== 'boolean') {
      return jsonResponse({ error: '请提供有效的启用状态' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, parent_code_hash, parent_code_salt FROM students WHERE id = ?')
      .bind(studentId)
      .first<{ id: number; parent_code_hash: string | null; parent_code_salt: string | null }>();

    if (!existing) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }
    if (!existing.parent_code_hash || !existing.parent_code_salt) {
      return jsonResponse({ error: '请先为该学生生成家长访问码' }, 400);
    }

    const enabledInt = body.enabled ? 1 : 0;
    await db
      .prepare('UPDATE students SET parent_enabled = ? WHERE id = ?')
      .bind(enabledInt, studentId)
      .run();

    return jsonResponse({
      ok: true,
      studentId: String(studentId),
      parentEnabled: body.enabled,
    });
  }

  // PATCH or DELETE /api/students/:id
  const studentMatch = path.match(/^\/api\/students\/(\d{1,18})$/);
  if (studentMatch) {
    const studentId = parsePositiveIntId(studentMatch[1]);
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const studentRow = await db
      .prepare('SELECT id, class_id FROM students WHERE id = ?')
      .bind(studentId)
      .first<{ id: number; class_id: number | null }>();
    if (!studentRow) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }

    if (method === 'PATCH') {
      const body = await readJsonBody<{ classId?: unknown; name?: unknown }>(request);
      if (body?.classId !== undefined && body?.classId !== null && body?.classId !== '') {
        const reqClassId = parseFlexiblePositiveIntId(body.classId);
        if (reqClassId === null || Number(studentRow.class_id ?? 1) !== reqClassId) {
          return jsonResponse({ error: '学生不属于当前班级' }, 404);
        }
      }

      const name =
        typeof body?.name === 'string'
          ? body.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : '';
      if (!name) {
        return jsonResponse({ error: '学生姓名不能为空' }, 400);
      }

      const studentClassId = Number(studentRow.class_id ?? 1);
      const duplicate = await db
        .prepare('SELECT id FROM students WHERE class_id = ? AND TRIM(name) = ? AND id != ?')
        .bind(studentClassId, name, studentId)
        .first<{ id: number }>();

      if (duplicate) {
        return jsonResponse({ error: '已存在同名学生' }, 409);
      }

      await db
        .prepare('UPDATE students SET name = ? WHERE id = ?')
        .bind(name, studentId)
        .run();
      return jsonResponse({ ok: true });
    }

    if (method === 'DELETE') {
      const rawClassId = url.searchParams.get('classId');
      if (rawClassId) {
        const reqClassId = parseFlexiblePositiveIntId(rawClassId);
        if (reqClassId === null || Number(studentRow.class_id ?? 1) !== reqClassId) {
          return jsonResponse({ error: '学生不属于当前班级' }, 404);
        }
      }
      await db.batch([
        db.prepare('DELETE FROM scores WHERE student_id = ?').bind(studentId),
        db.prepare('DELETE FROM students WHERE id = ?').bind(studentId),
      ]);
      return jsonResponse({ ok: true });
    }
  }

  // POST /api/quizzes (scoped strictly by classId)
  if (path === '/api/quizzes' && method === 'POST') {
    const body = await readJsonBody<{
      classId?: unknown;
      title?: unknown;
      date?: unknown;
      maxScore?: unknown;
      scores?: unknown;
    }>(request);
    if (!body) return jsonResponse({ error: '请求体无效' }, 400);

    const resolved = await resolveTargetClass(db, body.classId);
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    const parsed = sanitizeQuizPayload(body);
    if ('error' in parsed) {
      return jsonResponse({ error: parsed.error }, 400);
    }

    const classStudentsRes = await db
      .prepare('SELECT id FROM students WHERE class_id = ?')
      .bind(classId)
      .all<{ id: number }>();
    const classStudentIds = new Set((classStudentsRes.results ?? []).map((s) => Number(s.id)));
    for (const sidStr of Object.keys(parsed.scores)) {
      if (!classStudentIds.has(Number(sidStr))) {
        return jsonResponse({ error: '包含不属于当前班级的学生成绩' }, 400);
      }
    }

    const now = Date.now();
    const insertRes = await db
      .prepare(
        'INSERT INTO quizzes (class_id, title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(classId, parsed.title, parsed.date, parsed.maxScore, now)
      .run();

    const quizId = Number(insertRes.meta?.last_row_id ?? 0);
    const scoreStatements: D1PreparedStatement[] = [];
    for (const [sidStr, score] of Object.entries(parsed.scores)) {
      scoreStatements.push(
        db
          .prepare(
            `INSERT INTO scores (student_id, quiz_id, score, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(student_id, quiz_id)
             DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
          )
          .bind(Number(sidStr), quizId, score, now),
      );
    }

    if (scoreStatements.length > 0) {
      await db.batch(scoreStatements);
    }

    return jsonResponse({ ok: true, id: String(quizId), classId: String(classId) }, 201);
  }

  // PATCH /api/quizzes/:id/score (NULL represents absent; enforces same-class student & quiz)
  const scoreMatch = path.match(/^\/api\/quizzes\/(\d{1,18})\/score$/);
  if (scoreMatch && method === 'PATCH') {
    const quizId = parsePositiveIntId(scoreMatch[1]);
    if (quizId === null) {
      return jsonResponse({ error: '无效的小测 ID' }, 400);
    }

    const body = await readJsonBody<{ classId?: unknown; studentId?: unknown; score?: unknown }>(request);
    const studentId =
      typeof body?.studentId === 'string'
        ? parsePositiveIntId(body.studentId.trim())
        : null;
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const [quizRow, studentRow] = await Promise.all([
      db
        .prepare('SELECT id, class_id, max_score FROM quizzes WHERE id = ?')
        .bind(quizId)
        .first<{ id: number; class_id: number | null; max_score: number }>(),
      db
        .prepare('SELECT id, class_id FROM students WHERE id = ?')
        .bind(studentId)
        .first<{ id: number; class_id: number | null }>(),
    ]);

    if (!quizRow) {
      return jsonResponse({ error: '小测不存在' }, 404);
    }
    if (!studentRow) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }
    if (Number(quizRow.class_id ?? 1) !== Number(studentRow.class_id ?? 1)) {
      return jsonResponse({ error: '学生与小测不属于同一班级' }, 400);
    }
    if (body?.classId !== undefined && body?.classId !== null && body?.classId !== '') {
      const reqClassId = parseFlexiblePositiveIntId(body.classId);
      if (reqClassId === null || Number(quizRow.class_id ?? 1) !== reqClassId) {
        return jsonResponse({ error: '小测不属于当前班级' }, 404);
      }
    }

    const now = Date.now();
    if (body?.score === null) {
      await db
        .prepare(
          `INSERT INTO scores (student_id, quiz_id, score, updated_at)
           VALUES (?, ?, NULL, ?)
           ON CONFLICT(student_id, quiz_id)
           DO UPDATE SET score = NULL, updated_at = excluded.updated_at`,
        )
        .bind(studentId, quizId, now)
        .run();
      return jsonResponse({ ok: true });
    }

    const numericScore = Number(body?.score);
    const maxScore = Number(quizRow.max_score);
    if (!Number.isFinite(numericScore) || numericScore < 0 || numericScore > maxScore) {
      return jsonResponse({ error: `分数需在 0 至 ${maxScore} 之间` }, 400);
    }

    const cleanScore = roundToOneDecimal(numericScore);
    await db
      .prepare(
        `INSERT INTO scores (student_id, quiz_id, score, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(student_id, quiz_id)
         DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
      )
      .bind(studentId, quizId, cleanScore, now)
      .run();

    return jsonResponse({ ok: true });
  }

  // PATCH /api/quizzes/:id/cell-color (NULL clears color while keeping score intact; enforces same-class)
  const cellColorMatch = path.match(/^\/api\/quizzes\/(\d{1,18})\/cell-color$/);
  if (cellColorMatch && method === 'PATCH') {
    const quizId = parsePositiveIntId(cellColorMatch[1]);
    if (quizId === null) {
      return jsonResponse({ error: '无效的小测 ID' }, 400);
    }

    const body = await readJsonBody<{ classId?: unknown; studentId?: unknown; color?: unknown }>(request);
    const studentId =
      typeof body?.studentId === 'string'
        ? parsePositiveIntId(body.studentId.trim())
        : null;
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const [quizRow, studentRow] = await Promise.all([
      db
        .prepare('SELECT id, class_id FROM quizzes WHERE id = ?')
        .bind(quizId)
        .first<{ id: number; class_id: number | null }>(),
      db
        .prepare('SELECT id, class_id FROM students WHERE id = ?')
        .bind(studentId)
        .first<{ id: number; class_id: number | null }>(),
    ]);
    if (!quizRow) {
      return jsonResponse({ error: '小测不存在' }, 404);
    }
    if (!studentRow) {
      return jsonResponse({ error: '学生不存在' }, 404);
    }
    if (Number(quizRow.class_id ?? 1) !== Number(studentRow.class_id ?? 1)) {
      return jsonResponse({ error: '学生与小测不属于同一班级' }, 400);
    }
    if (body?.classId !== undefined && body?.classId !== null && body?.classId !== '') {
      const reqClassId = parseFlexiblePositiveIntId(body.classId);
      if (reqClassId === null || Number(quizRow.class_id ?? 1) !== reqClassId) {
        return jsonResponse({ error: '小测不属于当前班级' }, 404);
      }
    }

    let nextColor: string | null = null;
    if (body?.color !== null && body?.color !== undefined && body?.color !== '') {
      nextColor = normalizeCellColor(body.color);
      if (!nextColor) {
        return jsonResponse({ error: '无效的单元格颜色' }, 400);
      }
    }

    const now = Date.now();
    if (nextColor === null) {
      const existingScore = await db
        .prepare('SELECT id, score FROM scores WHERE student_id = ? AND quiz_id = ?')
        .bind(studentId, quizId)
        .first<{ id: number; score: number | null }>();
      if (existingScore) {
        if (existingScore.score === null || existingScore.score === undefined) {
          await db
            .prepare('DELETE FROM scores WHERE student_id = ? AND quiz_id = ?')
            .bind(studentId, quizId)
            .run();
        } else {
          await db
            .prepare('UPDATE scores SET cell_color = NULL, updated_at = ? WHERE student_id = ? AND quiz_id = ?')
            .bind(now, studentId, quizId)
            .run();
        }
      }
      return jsonResponse({ ok: true, quizId: String(quizId), studentId: String(studentId), color: null });
    }

    await db
      .prepare(
        `INSERT INTO scores (student_id, quiz_id, score, cell_color, updated_at)
         VALUES (?, ?, NULL, ?, ?)
         ON CONFLICT(student_id, quiz_id)
         DO UPDATE SET cell_color = excluded.cell_color, updated_at = excluded.updated_at`,
      )
      .bind(studentId, quizId, nextColor, now)
      .run();

    return jsonResponse({
      ok: true,
      quizId: String(quizId),
      studentId: String(studentId),
      color: nextColor,
    });
  }

  // PUT or DELETE /api/quizzes/:id
  const quizMatch = path.match(/^\/api\/quizzes\/(\d{1,18})$/);
  if (quizMatch) {
    const quizId = parsePositiveIntId(quizMatch[1]);
    if (quizId === null) {
      return jsonResponse({ error: '无效的小测 ID' }, 400);
    }

    const quizRow = await db
      .prepare('SELECT id, class_id FROM quizzes WHERE id = ?')
      .bind(quizId)
      .first<{ id: number; class_id: number | null }>();
    if (!quizRow) {
      return jsonResponse({ error: '小测不存在' }, 404);
    }

    if (method === 'PUT') {
      const body = await readJsonBody<{
        classId?: unknown;
        title?: unknown;
        date?: unknown;
        maxScore?: unknown;
        scores?: unknown;
      }>(request);
      if (!body) return jsonResponse({ error: '请求体无效' }, 400);

      if (body.classId !== undefined && body.classId !== null && body.classId !== '') {
        const reqClassId = parseFlexiblePositiveIntId(body.classId);
        if (reqClassId === null || Number(quizRow.class_id ?? 1) !== reqClassId) {
          return jsonResponse({ error: '小测不属于当前班级' }, 404);
        }
      }

      const parsed = sanitizeQuizPayload(body);
      if ('error' in parsed) {
        return jsonResponse({ error: parsed.error }, 400);
      }

      const quizClassId = Number(quizRow.class_id ?? 1);
      const classStudentsRes = await db
        .prepare('SELECT id FROM students WHERE class_id = ?')
        .bind(quizClassId)
        .all<{ id: number }>();
      const classStudentIds = new Set((classStudentsRes.results ?? []).map((s) => Number(s.id)));
      for (const sidStr of Object.keys(parsed.scores)) {
        if (!classStudentIds.has(Number(sidStr))) {
          return jsonResponse({ error: '包含不属于当前班级的学生成绩' }, 400);
        }
      }

      const existingColorsRes = await db
        .prepare('SELECT student_id, cell_color FROM scores WHERE quiz_id = ? AND cell_color IS NOT NULL')
        .bind(quizId)
        .all<{ student_id: number; cell_color: string | null }>();
      const preservedColors = new Map<number, string>();
      for (const row of existingColorsRes.results ?? []) {
        const cleanColor = normalizeCellColor(row.cell_color);
        if (cleanColor) {
          preservedColors.set(Number(row.student_id), cleanColor);
        }
      }

      const now = Date.now();
      const statements: D1PreparedStatement[] = [
        db
          .prepare('UPDATE quizzes SET title = ?, quiz_date = ?, max_score = ? WHERE id = ?')
          .bind(parsed.title, parsed.date, parsed.maxScore, quizId),
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
      ];

      const rowStudentIds = new Set<number>([
        ...Object.keys(parsed.scores).map((k) => Number(k)),
        ...preservedColors.keys(),
      ]);
      for (const studentId of rowStudentIds) {
        const hasScore = Object.prototype.hasOwnProperty.call(parsed.scores, studentId);
        const scoreVal = hasScore ? parsed.scores[studentId] : null;
        const colorVal = preservedColors.get(studentId) ?? null;
        if (scoreVal === null && colorVal === null) continue;
        statements.push(
          db
            .prepare(
              'INSERT INTO scores (student_id, quiz_id, score, cell_color, updated_at) VALUES (?, ?, ?, ?, ?)',
            )
            .bind(studentId, quizId, scoreVal, colorVal, now),
        );
      }

      await db.batch(statements);
      return jsonResponse({ ok: true });
    }

    if (method === 'DELETE') {
      const rawClassId = url.searchParams.get('classId');
      if (rawClassId) {
        const reqClassId = parseFlexiblePositiveIntId(rawClassId);
        if (reqClassId === null || Number(quizRow.class_id ?? 1) !== reqClassId) {
          return jsonResponse({ error: '小测不属于当前班级' }, 404);
        }
      }
      await db.batch([
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
        db.prepare('DELETE FROM quizzes WHERE id = ?').bind(quizId),
      ]);
      return jsonResponse({ ok: true });
    }
  }

  // POST /api/ai/propose-edits (STRICTLY READ-ONLY & CLASS-ISOLATED — never reads or writes other classes)
  if (path === '/api/ai/propose-edits' && method === 'POST') {
    const openRouterApiKey = env.OPENROUTER_API_KEY?.trim() ?? '';
    const geminiApiKey = env.GEMINI_API_KEY?.trim() ?? '';

    const body = await readJsonBody<{
      classId?: unknown;
      prompt?: unknown;
      images?: unknown;
      thinkingLevel?: unknown;
      history?: unknown;
    }>(request);
    if (!body) {
      return jsonResponse({ error: '请求体无效' }, 400);
    }

    const resolved = await resolveTargetClass(db, body.classId);
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId, targetClass } = resolved;

    const prompt =
      typeof body.prompt === 'string' ? body.prompt.trim().slice(0, 4000) : '';
    const thinkingLevel = parseThinkingLevel(body.thinkingLevel);
    const sanitizedHistory = sanitizeAiHistory(body.history);

    const parsedImages = sanitizeAiImages(body.images);
    if ('error' in parsedImages) {
      return jsonResponse({ error: parsedImages.error }, 400);
    }

    if (!prompt) {
      return jsonResponse(
        {
          error:
            parsedImages.images.length > 0
              ? '请同时输入修改指令后再发送图片'
              : '请输入修改指令',
        },
        400,
      );
    }

    const hasImages = parsedImages.images.length > 0;
    if (hasImages && !geminiApiKey) {
      return jsonResponse(
        { error: '尚未配置 GEMINI_API_KEY 环境变量，请在 Cloudflare Pages 后台配置后重试。' },
        503,
      );
    }
    if (!hasImages && !openRouterApiKey && !geminiApiKey) {
      return jsonResponse(
        {
          error:
            '尚未配置 OPENROUTER_API_KEY 或 GEMINI_API_KEY 环境变量，请在 Cloudflare Pages 后台配置后重试。',
        },
        503,
      );
    }

    const [studentsRes, quizzesRes, scoresRes] = await Promise.all([
      db
        .prepare(
          'SELECT id, name FROM students WHERE class_id = ? ORDER BY COALESCE(created_at, 0) ASC, id ASC',
        )
        .bind(classId)
        .all<{ id: number; name: string }>(),
      db
        .prepare(
          'SELECT id, title, quiz_date, max_score FROM quizzes WHERE class_id = ? ORDER BY quiz_date ASC, COALESCE(created_at, 0) ASC, id ASC',
        )
        .bind(classId)
        .all<{ id: number; title: string; quiz_date: string; max_score: number }>(),
      db
        .prepare(
          `SELECT sc.student_id, sc.quiz_id, sc.score, sc.cell_color
           FROM scores sc
           INNER JOIN quizzes q ON q.id = sc.quiz_id
           INNER JOIN students st ON st.id = sc.student_id
           WHERE q.class_id = ? AND st.class_id = ?`,
        )
        .bind(classId, classId)
        .all<{ student_id: number; quiz_id: number; score: number | null; cell_color: string | null }>(),
    ]);

    const studentsList = (studentsRes.results ?? []).map((r) => ({
      id: Number(r.id),
      name: r.name,
    }));
    const quizzesList = (quizzesRes.results ?? []).map((r) => ({
      id: Number(r.id),
      title: r.title,
      quizDate: r.quiz_date,
      maxScore: Number(r.max_score),
    }));

    const studentById = new Map<string, string>();
    const studentIdByName = new Map<string, string>();
    for (const s of studentsList) {
      studentById.set(String(s.id), s.name);
      studentIdByName.set(s.name.trim(), String(s.id));
    }

    const quizById = new Map<string, { title: string; quizDate: string; maxScore: number }>();
    for (const q of quizzesList) {
      quizById.set(String(q.id), {
        title: q.title,
        quizDate: q.quizDate,
        maxScore: q.maxScore,
      });
    }

    const scoreLookup = new Map<string, number>();
    const cellColorLookup = new Map<string, string>();
    const scoresList: Array<{
      studentId: number;
      quizId: number;
      score: number | null;
      cellColor?: string;
    }> = [];

    for (const r of scoresRes.results ?? []) {
      const sidKey = String(r.student_id);
      const qidKey = String(r.quiz_id);
      if (!studentById.has(sidKey) || !quizById.has(qidKey)) continue;
      const hasScore =
        r.score !== null && r.score !== undefined && Number.isFinite(Number(r.score));
      const cleanColor = normalizeCellColor(r.cell_color);
      if (!hasScore && !cleanColor) continue;
      const numericScore = hasScore ? Number(r.score) : null;
      if (numericScore !== null) {
        scoreLookup.set(`${sidKey}:${qidKey}`, numericScore);
      }
      if (cleanColor) {
        cellColorLookup.set(`${sidKey}:${qidKey}`, cleanColor);
      }
      scoresList.push({
        studentId: Number(r.student_id),
        quizId: Number(r.quiz_id),
        score: numericScore,
        ...(cleanColor ? { cellColor: cleanColor } : {}),
      });
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const systemInstructionText = [
      '你是「小测成绩」教师端的数据录入与修正助手。你的职责是根据老师提供的文字指令和/或成绩单照片、表格截图，生成一份严格结构化的数据库变更提案 JSON。',
      '最终输出必须是合法的 JSON 对象（不要用 Markdown 代码块包裹，不要在 JSON 前后输出额外说明文字），格式为：{"summary": "...", "actions": [...]}。',
      '严禁返回任何 SQL 语句或解释性代码。',
      '班级隔离规则：你当前仅能读取并操作「当前所在班级」内的学生、测验、成绩与表格颜色数据，无法访问或修改其他任何班级的数据。',
      '你只能使用以下 9 种受控 action.type：',
      '1. add_student: {"type":"add_student","name":"学生姓名"}（去除首尾空格，若已存在于 students 则不要重复添加）。',
      '2. rename_student: {"type":"rename_student","studentId":"ID","oldName":"原姓名","newName":"新姓名"}。',
      '3. delete_student: {"type":"delete_student","studentId":"ID","studentName":"学生姓名"}（删除该学生及其全部测验成绩，仅在老师明确要求删除学生时使用）。',
      '4. create_quiz: {"type":"create_quiz","tempQuizKey":"new_quiz_1","title":"名称","quizDate":"YYYY-MM-DD","maxScore":100}（未指定日期时使用今天日期，未指定满分时默认 100）。',
      '5. update_quiz: {"type":"update_quiz","quizId":"ID","title":"名称","quizDate":"YYYY-MM-DD","maxScore":100}。',
      '6. delete_quiz: {"type":"delete_quiz","quizId":"ID","quizTitle":"小测名称","quizDate":"YYYY-MM-DD"}（删除该次测验及该次测验的所有学生成绩，仅在老师明确要求删除测验/小测/考试时使用）。',
      '7. upsert_score: {"type":"upsert_score","studentId":"ID或null","tempStudentName":"新学生名或null","quizId":"ID或null","tempQuizKey":"新建小测key或null","studentName":"学生名","quizTitle":"小测名","oldScore":原分数或null,"newScore":新分数或null}（newScore 为 null 表示缺考）。',
      '8. delete_score: {"type":"delete_score","studentId":"ID","quizId":"ID","studentName":"学生名","quizTitle":"小测名","oldScore":原分数或null}。',
      '9. set_cell_color: {"type":"set_cell_color","studentId":"ID或null","tempStudentName":"新学生名或null","quizId":"ID或null","tempQuizKey":"新建小测key或null","studentName":"学生名","quizTitle":"小测名","oldColor":原颜色或null,"newColor":"rose|amber|emerald|sky|violet|slate|null"}（颜色对应：rose=红色、amber=黄色、emerald=绿色、sky=蓝色、violet=紫色、slate=灰色，null 表示清除颜色；支持单独给单元格标色/去色，也可与 upsert_score 配合使用）。',
      '约束规则：',
      '- summary 使用简体中文简洁总结本次拟变更内容，可使用基础 Markdown（加粗、列表），不要编造未识别到的成绩；涉及删除学生或测验时，在 summary 中明确提醒该学生或测验的关联成绩也将一并移除。',
      '- 不要对同一个正在被删除的学生（delete_student）或测验（delete_quiz）同时生成改名、更新、改分或改色操作。',
      '- 如果照片中部分数字模糊或有疑问，请在 summary 中明确提醒老师核对。',
      '- 如果老师的指令只是提问或无需改动数据，请返回 actions: [] 并在 summary 中回答。',
      '- 如果附带了历史对话记录，请结合上下文理解老师的连续追问或补充修改，但所有学生 ID、测验 ID、当前分数与单元格颜色一律以最新一条用户消息中的「当前数据库快照」为准。',
      '- 严格比对上下文中的现有学生 ID、小测 ID 和已有成绩/颜色，避免重复建表或覆盖未提及的记录。',
    ].join('\n');

    const contextPayloadText = [
      `今天日期：${todayStr}`,
      `当前所在班级：${targetClass.name}`,
      '当前数据库快照（只读上下文，仅包含当前班级数据）：',
      JSON.stringify({
        className: targetClass.name,
        students: studentsList,
        quizzes: quizzesList,
        scores: scoresList,
      }),
      `老师指令：${prompt}`,
    ].join('\n\n');

    const routeStages = buildAiRouteStages(hasImages, thinkingLevel, {
      hasOpenRouterKey: Boolean(openRouterApiKey),
      hasGeminiKey: Boolean(geminiApiKey),
    });

    const requestOrigin = (() => {
      try {
        return new URL(request.url).origin;
      } catch {
        return '';
      }
    })();

    const openRouterHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${openRouterApiKey}`,
      'X-Title': 'Jianji Gradebook',
    };
    if (requestOrigin) {
      openRouterHeaders['HTTP-Referer'] = requestOrigin;
    }

    const buildNormalizedProposal = (
      rawContent: string,
      reasoningText: string,
      thinkingDurationMs: number,
      includeReasoning: boolean,
      respondedModel: string,
    ):
      | {
          ok: true;
          summary: string;
          actions: unknown[];
          model: string;
          reasoning?: string;
          thinkingDurationSec?: number;
        }
      | { ok: false; error: string } => {
      const cleanedReasoning = includeReasoning ? reasoningText.trim() : '';
      const parsed = extractJsonObjectFromText(rawContent);
      if (!parsed) {
        if (!rawContent.trim()) {
          return { ok: false, error: 'AI 未返回有效内容，请重试' };
        }
        return { ok: false, error: 'AI 返回的 JSON 格式无法解析，请重试' };
      }

      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 4000)
          : '已生成变更提案，请核对后决定是否写入。';

      const actions = normalizeProposedActions(
        parsed.actions,
        studentById,
        studentIdByName,
        quizById,
        scoreLookup,
        cellColorLookup,
        todayStr,
      );

      const durationSec =
        includeReasoning && cleanedReasoning && thinkingDurationMs > 0
          ? Math.max(1, Math.round(thinkingDurationMs / 1000))
          : undefined;

      return {
        ok: true,
        summary,
        actions,
        model: respondedModel.trim(),
        ...(cleanedReasoning ? { reasoning: cleanedReasoning.slice(0, 24_000) } : {}),
        ...(durationSec !== undefined ? { thinkingDurationSec: durationSec } : {}),
      };
    };

    const buildUpstreamRequest = (stage: AiRouteStage): { url: string; init: RequestInit } => {
      if (stage.provider === 'gemini') {
        const userParts: Array<Record<string, unknown>> = [{ text: contextPayloadText }];
        for (const img of parsedImages.images) {
          userParts.push({
            inlineData: {
              mimeType: img.mimeType,
              data: img.base64Data,
            },
          });
        }
        const geminiContents = [
          ...sanitizedHistory.map((item) => ({
            role: item.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: item.content }],
          })),
          { role: 'user', parts: userParts },
        ];
        const geminiPayload = {
          systemInstruction: {
            parts: [{ text: systemInstructionText }],
          },
          contents: geminiContents,
          generationConfig: {
            responseMimeType: 'application/json',
            thinkingConfig: stage.geminiThinkingConfig,
          },
        };
        return {
          url: GEMINI_API_STREAM_URL,
          init: {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': geminiApiKey,
            },
            body: JSON.stringify(geminiPayload),
          },
        };
      }

      const openRouterPayload: Record<string, unknown> = {
        model: stage.model,
        stream: true,
        messages: [
          { role: 'system', content: systemInstructionText },
          ...sanitizedHistory,
          { role: 'user', content: contextPayloadText },
        ],
        provider: { allow_fallbacks: true },
      };
      if (stage.openRouterReasoning) {
        openRouterPayload.reasoning = stage.openRouterReasoning;
      }
      return {
        url: OPENROUTER_API_URL,
        init: {
          method: 'POST',
          headers: openRouterHeaders,
          body: JSON.stringify(openRouterPayload),
        },
      };
    };

    const extractGeminiChunk = (
      chunk: Record<string, unknown>,
    ): {
      modelVersion?: string;
      thoughtParts: string[];
      textParts: string[];
      blockedReason?: string;
      errInfo?: GeminiErrorInfo;
    } => {
      if (chunk.error) {
        return {
          thoughtParts: [],
          textParts: [],
          errInfo: extractGeminiErrorInfo(chunk.error, 'Gemini 流式返回错误'),
        };
      }
      const modelVersion =
        typeof chunk.modelVersion === 'string' && chunk.modelVersion.trim()
          ? chunk.modelVersion.trim()
          : undefined;
      const feedback =
        chunk.promptFeedback && typeof chunk.promptFeedback === 'object'
          ? (chunk.promptFeedback as Record<string, unknown>)
          : null;
      if (feedback && typeof feedback.blockReason === 'string' && feedback.blockReason.trim()) {
        return {
          modelVersion,
          thoughtParts: [],
          textParts: [],
          blockedReason: `内容未通过安全检查（${sanitizeDiagnosticText(feedback.blockReason, 60)}）`,
        };
      }

      const candidates = Array.isArray(chunk.candidates) ? chunk.candidates : [];
      const first =
        candidates[0] && typeof candidates[0] === 'object'
          ? (candidates[0] as Record<string, unknown>)
          : null;
      if (!first) {
        return { modelVersion, thoughtParts: [], textParts: [] };
      }

      const contentObj =
        first.content && typeof first.content === 'object'
          ? (first.content as Record<string, unknown>)
          : null;
      const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : [];
      const thoughtParts: string[] = [];
      const textParts: string[] = [];
      for (const rawPart of parts) {
        if (!rawPart || typeof rawPart !== 'object') continue;
        const part = rawPart as Record<string, unknown>;
        if (typeof part.text !== 'string' || !part.text) continue;
        if (part.thought === true) {
          thoughtParts.push(part.text);
        } else {
          textParts.push(part.text);
        }
      }

      const finishReason =
        typeof first.finishReason === 'string' ? first.finishReason.trim().toUpperCase() : '';
      const blockedReason =
        textParts.length === 0 &&
        (finishReason === 'SAFETY' || finishReason === 'RECITATION' || finishReason === 'BLOCKLIST')
          ? `回复因安全策略被拦截（${finishReason}）`
          : undefined;

      return { modelVersion, thoughtParts, textParts, blockedReason };
    };

    const parseUpstreamHttpError = async (
      stage: AiRouteStage,
      res: Response,
    ): Promise<{ message: string; status: number; skipRemainingSameProvider: boolean }> => {
      if (stage.provider === 'gemini') {
        let errInfo = extractGeminiErrorInfo(null, `HTTP ${res.status}`);
        try {
          const errBody = (await res.json()) as { error?: unknown };
          errInfo = extractGeminiErrorInfo(errBody?.error, `HTTP ${res.status}`);
        } catch {
          // Keep HTTP status fallback
        }
        const isQuota =
          res.status === 429 ||
          errInfo.code === 429 ||
          errInfo.statusText === 'RESOURCE_EXHAUSTED';
        const isKeyError =
          res.status === 401 ||
          res.status === 403 ||
          errInfo.code === 401 ||
          errInfo.code === 403 ||
          errInfo.statusText === 'PERMISSION_DENIED' ||
          errInfo.statusText === 'API_KEY_INVALID' ||
          errInfo.message.toLowerCase().includes('api key not valid');
        return {
          message: isKeyError
            ? 'Gemini API Key 无效或无权访问，请检查 GEMINI_API_KEY 环境变量。'
            : errInfo.displayMessage
              ? `Gemini 接口返回错误：${errInfo.displayMessage}`
              : `Gemini 接口返回错误（${res.status}）`,
          status: isQuota ? 429 : 502,
          skipRemainingSameProvider: isKeyError,
        };
      }

      let errInfo = extractOpenRouterErrorInfo(null, `HTTP ${res.status}`);
      try {
        const errBody = (await res.json()) as { error?: unknown };
        errInfo = extractOpenRouterErrorInfo(errBody?.error, `HTTP ${res.status}`);
      } catch {
        // Keep HTTP status fallback
      }
      const isKeyError =
        res.status === 401 || res.status === 403 || errInfo.code === 401 || errInfo.code === 403;
      return {
        message: isKeyError
          ? 'OpenRouter API Key 无效或无权访问，请检查 OPENROUTER_API_KEY 环境变量。'
          : errInfo.displayMessage
            ? `OpenRouter 接口返回错误：${errInfo.displayMessage}`
            : `OpenRouter 接口返回错误（${res.status}）`,
        status: res.status === 429 || errInfo.code === 429 ? 429 : 502,
        skipRemainingSameProvider: isKeyError,
      };
    };

    const parseNonStreamStageResponse = async (
      stage: AiRouteStage,
      res: Response,
    ): Promise<
      | { ok: true; outcome: Record<string, unknown> }
      | { ok: false; error: string; status: number }
    > => {
      let rawJson: unknown;
      try {
        rawJson = await res.json();
      } catch {
        return {
          ok: false,
          error:
            stage.provider === 'gemini'
              ? 'Gemini 响应格式无法解析，请重试'
              : 'OpenRouter 响应格式无法解析，请重试',
          status: 502,
        };
      }

      if (stage.provider === 'gemini') {
        const chunks = Array.isArray(rawJson)
          ? rawJson.filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          : rawJson && typeof rawJson === 'object'
            ? [rawJson as Record<string, unknown>]
            : [];

        let rawContent = '';
        let rawReasoning = '';
        let responseModel = stage.model;
        let blockedReason = '';

        for (const chunk of chunks) {
          const extracted = extractGeminiChunk(chunk);
          if (extracted.errInfo) {
            const isQuota =
              extracted.errInfo.code === 429 ||
              extracted.errInfo.statusText === 'RESOURCE_EXHAUSTED';
            return {
              ok: false,
              error: extracted.errInfo.displayMessage
                ? `Gemini 接口返回错误：${extracted.errInfo.displayMessage}`
                : 'Gemini 接口返回错误',
              status: isQuota ? 429 : 502,
            };
          }
          if (extracted.modelVersion) responseModel = extracted.modelVersion;
          if (extracted.thoughtParts.length > 0) rawReasoning += extracted.thoughtParts.join('');
          if (extracted.textParts.length > 0) rawContent += extracted.textParts.join('');
          if (extracted.blockedReason) blockedReason = extracted.blockedReason;
        }

        if (!rawContent.trim() && blockedReason) {
          return { ok: false, error: blockedReason, status: 502 };
        }
        const { visibleText, thinkText } = splitInlineThinkTags(rawContent);
        const mergedReasoning = [rawReasoning, thinkText].filter(Boolean).join('\n').trim();
        const outcome = buildNormalizedProposal(
          visibleText,
          mergedReasoning,
          0,
          stage.includeReasoning,
          responseModel,
        );
        if (!outcome.ok) {
          return { ok: false, error: outcome.error, status: 502 };
        }
        return { ok: true, outcome };
      }

      const jsonBody =
        rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)
          ? (rawJson as Record<string, unknown>)
          : {};
      if (jsonBody.error) {
        const errInfo = extractOpenRouterErrorInfo(jsonBody.error, 'OpenRouter 接口返回错误');
        return {
          ok: false,
          error: errInfo.displayMessage
            ? `OpenRouter 接口返回错误：${errInfo.displayMessage}`
            : 'OpenRouter 接口返回错误',
          status: errInfo.code === 429 ? 429 : 502,
        };
      }
      const choices = Array.isArray(jsonBody.choices) ? jsonBody.choices : [];
      const firstChoice =
        choices[0] && typeof choices[0] === 'object'
          ? (choices[0] as Record<string, unknown>)
          : null;
      const messageObj =
        firstChoice?.message && typeof firstChoice.message === 'object'
          ? (firstChoice.message as Record<string, unknown>)
          : {};
      const rawContentStr = extractOpenRouterMessageText(messageObj.content);
      const rawReasoningStr = extractOpenRouterReasoningText(messageObj);
      const { visibleText, thinkText } = splitInlineThinkTags(rawContentStr);
      const mergedReasoning = [rawReasoningStr, thinkText].filter(Boolean).join('\n').trim();
      const responseModel =
        typeof jsonBody.model === 'string' && jsonBody.model.trim()
          ? jsonBody.model.trim()
          : stage.model;
      const outcome = buildNormalizedProposal(
        visibleText,
        mergedReasoning,
        0,
        stage.includeReasoning,
        responseModel,
      );
      if (!outcome.ok) {
        return { ok: false, error: outcome.error, status: 502 };
      }
      return { ok: true, outcome };
    };

    const isMultiAttemptRoute =
      routeStages.length > 1 || (routeStages[0]?.maxAttempts ?? 1) > 1;

    // Fast direct path for image requests (single Gemini attempt; frontend retry loop applies)
    if (!isMultiAttemptRoute) {
      const stage = routeStages[0];
      const { url, init } = buildUpstreamRequest(stage);
      let upstreamRes: Response | null = null;
      try {
        upstreamRes = await fetch(url, init);
      } catch {
        upstreamRes = null;
      }
      if (!upstreamRes) {
        return jsonResponse({ error: '连接 Gemini 服务失败，请稍后重试' }, 502);
      }
      if (!upstreamRes.ok) {
        const parsedErr = await parseUpstreamHttpError(stage, upstreamRes);
        return jsonResponse({ error: parsedErr.message }, parsedErr.status);
      }
      const upstreamType = (upstreamRes.headers.get('content-type') ?? '').toLowerCase();
      if (!upstreamType.includes('text/event-stream') || !upstreamRes.body) {
        const jsonOutcome = await parseNonStreamStageResponse(stage, upstreamRes);
        if (!jsonOutcome.ok) {
          return jsonResponse({ error: jsonOutcome.error }, jsonOutcome.status);
        }
        return jsonResponse(jsonOutcome.outcome);
      }

      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const streamBody = upstreamRes.body;
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const sendEvent = (event: string, data: unknown) => {
            controller.enqueue(
              encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
            );
          };
          const result = await consumeAiSseStream({
            stage,
            streamBody,
            decoder,
            sendEvent,
            extractGeminiChunk,
            buildNormalizedProposal,
          });
          if (result.ok && result.outcome) {
            sendEvent('result', result.outcome);
          } else {
            sendEvent('error', {
              error: result.error || 'Gemini 流式返回错误',
              status: result.status || 502,
            });
          }
          controller.close();
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store, private',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // Text-only automatic silent failover pipeline:
    // super-vl (3 consecutive failures) -> nano-omni (3 consecutive failures) -> gemini-2.5-flash-lite
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        };

        let lastError = 'AI 服务暂时不可用，请稍后重试';
        let lastStatus = 502;
        let emittedAnyReasoning = false;
        let skipProvider: AiRouteStage['provider'] | null = null;

        for (const stage of routeStages) {
          if (skipProvider && stage.provider === skipProvider) {
            continue;
          }

          for (let attempt = 1; attempt <= stage.maxAttempts; attempt++) {
            if (emittedAnyReasoning) {
              sendEvent('reasoning_reset', {});
              emittedAnyReasoning = false;
            }

            const { url, init } = buildUpstreamRequest(stage);
            let upstreamRes: Response | null = null;
            try {
              upstreamRes = await fetch(url, init);
            } catch {
              upstreamRes = null;
            }

            if (!upstreamRes) {
              lastError =
                stage.provider === 'gemini'
                  ? '连接 Gemini 服务失败，请稍后重试'
                  : '连接 OpenRouter 服务失败，请稍后重试';
              lastStatus = 502;
              continue;
            }

            if (!upstreamRes.ok) {
              const parsedErr = await parseUpstreamHttpError(stage, upstreamRes);
              lastError = parsedErr.message;
              lastStatus = parsedErr.status;
              if (parsedErr.skipRemainingSameProvider) {
                skipProvider = stage.provider;
                break;
              }
              continue;
            }

            const upstreamType = (upstreamRes.headers.get('content-type') ?? '').toLowerCase();
            if (!upstreamType.includes('text/event-stream') || !upstreamRes.body) {
              const jsonOutcome = await parseNonStreamStageResponse(stage, upstreamRes);
              if (jsonOutcome.ok) {
                sendEvent('result', jsonOutcome.outcome);
                controller.close();
                return;
              }
              lastError = jsonOutcome.error;
              lastStatus = jsonOutcome.status;
              continue;
            }

            const streamResult = await consumeAiSseStream({
              stage,
              streamBody: upstreamRes.body,
              decoder,
              sendEvent,
              extractGeminiChunk,
              buildNormalizedProposal,
            });
            if (streamResult.emittedReasoning) {
              emittedAnyReasoning = true;
            }
            if (streamResult.ok && streamResult.outcome) {
              sendEvent('result', streamResult.outcome);
              controller.close();
              return;
            }
            lastError =
              streamResult.error ||
              (stage.provider === 'gemini' ? 'Gemini 流式返回错误' : 'OpenRouter 流式返回错误');
            lastStatus = streamResult.status || 502;
          }
        }

        // All failover stages exhausted: mark noRetry so the client does not multiply attempts
        sendEvent('error', {
          error: lastError,
          status: lastStatus,
          noRetry: true,
        });
        controller.close();
      },
    });

    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, private',
        'X-Accel-Buffering': 'no',
      },
    });
  }

  // POST /api/ai/apply-edits (Strict server-side validation, class isolation + atomic D1 batch write)
  if (path === '/api/ai/apply-edits' && method === 'POST') {
    const body = await readJsonBody<{ classId?: unknown; actions?: unknown }>(request);
    if (!body || !Array.isArray(body.actions)) {
      return jsonResponse({ error: '变更清单格式无效' }, 400);
    }
    const resolved = await resolveTargetClass(db, body.classId);
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error }, resolved.status);
    }
    const { classId } = resolved;

    if (body.actions.length === 0) {
      return jsonResponse({ error: '没有需要写入的变更' }, 400);
    }
    if (body.actions.length > AI_MAX_ACTIONS) {
      return jsonResponse({ error: `单次最多应用 ${AI_MAX_ACTIONS} 条变更` }, 400);
    }

    const [studentsRes, quizzesRes] = await Promise.all([
      db
        .prepare('SELECT id, name FROM students WHERE class_id = ?')
        .bind(classId)
        .all<{ id: number; name: string }>(),
      db
        .prepare('SELECT id, title, quiz_date, max_score FROM quizzes WHERE class_id = ?')
        .bind(classId)
        .all<{
          id: number;
          title: string;
          quiz_date: string;
          max_score: number;
        }>(),
    ]);

    const existingStudentsById = new Map<number, string>();
    const simulatedNameById = new Map<number, string>();
    for (const row of studentsRes.results ?? []) {
      const id = Number(row.id);
      const name = row.name.trim();
      existingStudentsById.set(id, name);
      simulatedNameById.set(id, name);
    }

    const existingQuizzesById = new Map<
      number,
      { title: string; quizDate: string; maxScore: number }
    >();
    const simulatedQuizMaxById = new Map<number, number>();
    for (const row of quizzesRes.results ?? []) {
      const id = Number(row.id);
      const maxScore = Number(row.max_score);
      existingQuizzesById.set(id, {
        title: row.title,
        quizDate: row.quiz_date,
        maxScore,
      });
      simulatedQuizMaxById.set(id, maxScore);
    }

    const addStudents: Array<{ name: string }> = [];
    const addStudentNameSet = new Set<string>();
    const renameStudents: Array<{ studentId: number; newName: string }> = [];
    const deleteStudents: number[] = [];
    const deleteStudentIdSet = new Set<number>();
    const createQuizzes: Array<{
      tempQuizKey: string;
      title: string;
      quizDate: string;
      maxScore: number;
    }> = [];
    const createQuizByTempKey = new Map<string, { title: string; quizDate: string; maxScore: number }>();
    const updateQuizzes: Array<{
      quizId: number;
      title: string;
      quizDate: string;
      maxScore: number;
    }> = [];
    const deleteQuizzes: number[] = [];
    const deleteQuizIdSet = new Set<number>();
    const upsertScores: Array<{
      studentId: number | null;
      tempStudentName: string | null;
      quizId: number | null;
      tempQuizKey: string | null;
      newScore: number | null;
    }> = [];
    const deleteScores: Array<{ studentId: number; quizId: number }> = [];
    const setCellColors: Array<{
      studentId: number | null;
      tempStudentName: string | null;
      quizId: number | null;
      tempQuizKey: string | null;
      newColor: string | null;
    }> = [];

    // Pre-validate every action before any D1 write occurs
    for (let i = 0; i < body.actions.length; i++) {
      const rawItem = body.actions[i];
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        return jsonResponse({ error: `第 ${i + 1} 条变更格式无效` }, 400);
      }
      const item = rawItem as Record<string, unknown>;
      const type = typeof item.type === 'string' ? item.type : '';

      if (type === 'add_student') {
        const name =
          typeof item.name === 'string' ? item.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH) : '';
        if (!name) {
          return jsonResponse({ error: `第 ${i + 1} 条新增学生姓名为空` }, 400);
        }
        if (addStudentNameSet.has(name)) {
          return jsonResponse({ error: `已存在同名学生：${name}` }, 409);
        }
        addStudentNameSet.add(name);
        addStudents.push({ name });
      } else if (type === 'rename_student') {
        const studentId = parseFlexiblePositiveIntId(item.studentId);
        const newName =
          typeof item.newName === 'string'
            ? item.newName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
            : '';
        if (studentId === null || !existingStudentsById.has(studentId)) {
          return jsonResponse({ error: `第 ${i + 1} 条重命名学生不存在` }, 400);
        }
        if (!newName) {
          return jsonResponse({ error: `第 ${i + 1} 条学生新姓名不能为空` }, 400);
        }
        simulatedNameById.set(studentId, newName);
        renameStudents.push({ studentId, newName });
      } else if (type === 'create_quiz') {
        const tempQuizKey =
          typeof item.tempQuizKey === 'string' ? item.tempQuizKey.trim().slice(0, 64) : '';
        const title =
          typeof item.title === 'string' ? item.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH) : '';
        const quizDate = typeof item.quizDate === 'string' ? item.quizDate.trim() : '';
        const maxScoreRaw = Number(item.maxScore);
        if (!tempQuizKey) {
          return jsonResponse({ error: `第 ${i + 1} 条新建小测缺少 tempQuizKey` }, 400);
        }
        if (createQuizByTempKey.has(tempQuizKey)) {
          return jsonResponse({ error: `第 ${i + 1} 条新建小测 tempQuizKey 重复` }, 400);
        }
        if (!title) {
          return jsonResponse({ error: `第 ${i + 1} 条新建小测名称为空` }, 400);
        }
        if (!QUIZ_DATE_REGEX.test(quizDate)) {
          return jsonResponse({ error: `第 ${i + 1} 条新建小测日期格式无效` }, 400);
        }
        if (
          !Number.isFinite(maxScoreRaw) ||
          maxScoreRaw < 1 ||
          maxScoreRaw > QUIZ_MAX_SCORE_LIMIT
        ) {
          return jsonResponse(
            { error: `第 ${i + 1} 条新建小测满分需在 1 至 ${QUIZ_MAX_SCORE_LIMIT} 之间` },
            400,
          );
        }
        const maxScore = roundToOneDecimal(maxScoreRaw);
        const entry = { tempQuizKey, title, quizDate, maxScore };
        createQuizzes.push(entry);
        createQuizByTempKey.set(tempQuizKey, { title, quizDate, maxScore });
      } else if (type === 'update_quiz') {
        const quizId = parseFlexiblePositiveIntId(item.quizId);
        const title =
          typeof item.title === 'string' ? item.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH) : '';
        const quizDate = typeof item.quizDate === 'string' ? item.quizDate.trim() : '';
        const maxScoreRaw = Number(item.maxScore);
        if (quizId === null || !existingQuizzesById.has(quizId)) {
          return jsonResponse({ error: `第 ${i + 1} 条更新的小测不存在` }, 400);
        }
        if (!title) {
          return jsonResponse({ error: `第 ${i + 1} 条小测名称为空` }, 400);
        }
        if (!QUIZ_DATE_REGEX.test(quizDate)) {
          return jsonResponse({ error: `第 ${i + 1} 条小测日期格式无效` }, 400);
        }
        if (
          !Number.isFinite(maxScoreRaw) ||
          maxScoreRaw < 1 ||
          maxScoreRaw > QUIZ_MAX_SCORE_LIMIT
        ) {
          return jsonResponse(
            { error: `第 ${i + 1} 条小测满分需在 1 至 ${QUIZ_MAX_SCORE_LIMIT} 之间` },
            400,
          );
        }
        const maxScore = roundToOneDecimal(maxScoreRaw);
        simulatedQuizMaxById.set(quizId, maxScore);
        updateQuizzes.push({ quizId, title, quizDate, maxScore });
      } else if (type === 'upsert_score') {
        const studentId = parseFlexiblePositiveIntId(item.studentId);
        const tempStudentName =
          typeof item.tempStudentName === 'string'
            ? item.tempStudentName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
            : null;
        const quizId = parseFlexiblePositiveIntId(item.quizId);
        const tempQuizKey =
          typeof item.tempQuizKey === 'string' ? item.tempQuizKey.trim().slice(0, 64) : null;

        if (studentId === null && !tempStudentName) {
          return jsonResponse({ error: `第 ${i + 1} 条成绩缺少学生标识` }, 400);
        }
        if (studentId !== null && !existingStudentsById.has(studentId)) {
          return jsonResponse({ error: `第 ${i + 1} 条成绩对应的学生不存在` }, 400);
        }
        if (quizId === null && !tempQuizKey) {
          return jsonResponse({ error: `第 ${i + 1} 条成绩缺少小测标识` }, 400);
        }
        if (quizId !== null && !existingQuizzesById.has(quizId)) {
          return jsonResponse({ error: `第 ${i + 1} 条成绩对应的小测不存在` }, 400);
        }

        let newScore: number | null = null;
        if (item.newScore !== null && item.newScore !== undefined && item.newScore !== '') {
          const num = Number(item.newScore);
          if (!Number.isFinite(num)) {
            return jsonResponse({ error: `第 ${i + 1} 条分数值无效` }, 400);
          }
          newScore = roundToOneDecimal(num);
        }

        upsertScores.push({
          studentId,
          tempStudentName: studentId === null ? tempStudentName : null,
          quizId,
          tempQuizKey: quizId === null ? tempQuizKey : null,
          newScore,
        });
      } else if (type === 'delete_score') {
        const studentId = parseFlexiblePositiveIntId(item.studentId);
        const quizId = parseFlexiblePositiveIntId(item.quizId);
        if (
          studentId === null ||
          !existingStudentsById.has(studentId) ||
          quizId === null ||
          !existingQuizzesById.has(quizId)
        ) {
          return jsonResponse({ error: `第 ${i + 1} 条删除成绩的目标不存在` }, 400);
        }
        deleteScores.push({ studentId, quizId });
      } else if (type === 'delete_student') {
        const studentId = parseFlexiblePositiveIntId(item.studentId);
        if (studentId === null || !existingStudentsById.has(studentId)) {
          return jsonResponse({ error: `第 ${i + 1} 条删除的学生不存在` }, 400);
        }
        if (deleteStudentIdSet.has(studentId)) {
          return jsonResponse({ error: `第 ${i + 1} 条重复删除同一位学生` }, 400);
        }
        deleteStudentIdSet.add(studentId);
        deleteStudents.push(studentId);
      } else if (type === 'delete_quiz') {
        const quizId = parseFlexiblePositiveIntId(item.quizId);
        if (quizId === null || !existingQuizzesById.has(quizId)) {
          return jsonResponse({ error: `第 ${i + 1} 条删除的小测不存在` }, 400);
        }
        if (deleteQuizIdSet.has(quizId)) {
          return jsonResponse({ error: `第 ${i + 1} 条重复删除同一次小测` }, 400);
        }
        deleteQuizIdSet.add(quizId);
        deleteQuizzes.push(quizId);
      } else if (type === 'set_cell_color') {
        const studentId = parseFlexiblePositiveIntId(item.studentId);
        const tempStudentName =
          typeof item.tempStudentName === 'string'
            ? item.tempStudentName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
            : null;
        const quizId = parseFlexiblePositiveIntId(item.quizId);
        const tempQuizKey =
          typeof item.tempQuizKey === 'string' ? item.tempQuizKey.trim().slice(0, 64) : null;

        if (studentId === null && !tempStudentName) {
          return jsonResponse({ error: `第 ${i + 1} 条颜色设置缺少学生标识` }, 400);
        }
        if (studentId !== null && !existingStudentsById.has(studentId)) {
          return jsonResponse({ error: `第 ${i + 1} 条颜色设置对应的学生不存在` }, 400);
        }
        if (quizId === null && !tempQuizKey) {
          return jsonResponse({ error: `第 ${i + 1} 条颜色设置缺少小测标识` }, 400);
        }
        if (quizId !== null && !existingQuizzesById.has(quizId)) {
          return jsonResponse({ error: `第 ${i + 1} 条颜色设置对应的小测不存在` }, 400);
        }

        let newColor: string | null = null;
        if (item.newColor !== null && item.newColor !== undefined && item.newColor !== '') {
          const normalized = normalizeCellColor(item.newColor);
          if (!normalized) {
            return jsonResponse({ error: `第 ${i + 1} 条单元格颜色无效` }, 400);
          }
          newColor = normalized;
        }

        setCellColors.push({
          studentId,
          tempStudentName: studentId === null ? tempStudentName : null,
          quizId,
          tempQuizKey: quizId === null ? tempQuizKey : null,
          newColor,
        });
      } else {
        return jsonResponse({ error: `第 ${i + 1} 条包含不支持的操作类型：${type}` }, 400);
      }
    }

    // Check conflicts with deleted students or deleted quizzes before any write occurs
    for (const rn of renameStudents) {
      if (deleteStudentIdSet.has(rn.studentId)) {
        return jsonResponse({ error: '不能对同一位学生同时执行改名和删除操作' }, 400);
      }
    }
    for (const uq of updateQuizzes) {
      if (deleteQuizIdSet.has(uq.quizId)) {
        return jsonResponse({ error: '不能对同一次小测同时执行更新和删除操作' }, 400);
      }
    }
    for (const sc of upsertScores) {
      if (
        (sc.studentId !== null && deleteStudentIdSet.has(sc.studentId)) ||
        (sc.quizId !== null && deleteQuizIdSet.has(sc.quizId))
      ) {
        return jsonResponse({ error: '不能同时修改和删除同一学生或小测的成绩' }, 400);
      }
    }
    for (const del of deleteScores) {
      if (deleteStudentIdSet.has(del.studentId) || deleteQuizIdSet.has(del.quizId)) {
        return jsonResponse({ error: '不能对正在删除的学生或小测同时执行单独删分操作' }, 400);
      }
    }
    for (const cc of setCellColors) {
      if (
        (cc.studentId !== null && deleteStudentIdSet.has(cc.studentId)) ||
        (cc.quizId !== null && deleteQuizIdSet.has(cc.quizId))
      ) {
        return jsonResponse({ error: '不能同时修改颜色和删除同一学生或小测' }, 400);
      }
    }

    // Check student name uniqueness after applying deletes + renames + additions
    const finalNameSet = new Set<string>();
    for (const [sid, name] of simulatedNameById.entries()) {
      if (deleteStudentIdSet.has(sid)) continue;
      if (finalNameSet.has(name)) {
        return jsonResponse({ error: `已存在同名学生：${name}` }, 409);
      }
      finalNameSet.add(name);
    }
    for (const item of addStudents) {
      if (finalNameSet.has(item.name)) {
        return jsonResponse({ error: `已存在同名学生：${item.name}` }, 409);
      }
      finalNameSet.add(item.name);
    }

    // Check all score references and bounds before writing anything
    for (let i = 0; i < upsertScores.length; i++) {
      const sc = upsertScores[i];
      if (sc.studentId === null && (!sc.tempStudentName || !addStudentNameSet.has(sc.tempStudentName))) {
        return jsonResponse({ error: `新增学生引用无效：${sc.tempStudentName ?? ''}` }, 400);
      }
      if (sc.quizId === null && (!sc.tempQuizKey || !createQuizByTempKey.has(sc.tempQuizKey))) {
        return jsonResponse({ error: `新建小测引用无效：${sc.tempQuizKey ?? ''}` }, 400);
      }
      const maxScore =
        sc.quizId !== null
          ? (simulatedQuizMaxById.get(sc.quizId) ?? 100)
          : (createQuizByTempKey.get(sc.tempQuizKey!)?.maxScore ?? 100);
      if (sc.newScore !== null && (sc.newScore < 0 || sc.newScore > maxScore)) {
        return jsonResponse({ error: `分数 ${sc.newScore} 超出 0 至 ${maxScore} 范围` }, 400);
      }
    }
    for (let i = 0; i < setCellColors.length; i++) {
      const cc = setCellColors[i];
      if (cc.studentId === null && (!cc.tempStudentName || !addStudentNameSet.has(cc.tempStudentName))) {
        return jsonResponse({ error: `颜色设置引用了无效的新增学生：${cc.tempStudentName ?? ''}` }, 400);
      }
      if (cc.quizId === null && (!cc.tempQuizKey || !createQuizByTempKey.has(cc.tempQuizKey))) {
        return jsonResponse({ error: `颜色设置引用了无效的新建小测：${cc.tempQuizKey ?? ''}` }, 400);
      }
    }

    const now = Date.now();
    const createdStudentIdByName = new Map<string, number>();
    const createdQuizIdByTempKey = new Map<string, number>();

    // Phase 1: insert new students and quizzes to obtain real D1 row IDs
    for (let i = 0; i < addStudents.length; i++) {
      const st = addStudents[i];
      const res = await db
        .prepare(
          'INSERT INTO students (class_id, name, parent_enabled, code_version, failed_attempts, created_at) VALUES (?, ?, 1, 1, 0, ?)',
        )
        .bind(classId, st.name, now + i)
        .run();
      const newId = Number(res.meta?.last_row_id ?? 0);
      if (!Number.isSafeInteger(newId) || newId <= 0) {
        return jsonResponse({ error: `创建学生失败：${st.name}` }, 500);
      }
      createdStudentIdByName.set(st.name, newId);
    }

    for (let i = 0; i < createQuizzes.length; i++) {
      const qz = createQuizzes[i];
      const res = await db
        .prepare(
          'INSERT INTO quizzes (class_id, title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .bind(classId, qz.title, qz.quizDate, qz.maxScore, now + i)
        .run();
      const newId = Number(res.meta?.last_row_id ?? 0);
      if (!Number.isSafeInteger(newId) || newId <= 0) {
        return jsonResponse({ error: `创建小测失败：${qz.title}` }, 500);
      }
      createdQuizIdByTempKey.set(qz.tempQuizKey, newId);
    }

    // Phase 2: atomically batch all renames, quiz updates, score upserts, score deletes, and student/quiz deletions
    const batchStatements: D1PreparedStatement[] = [];

    for (const rn of renameStudents) {
      batchStatements.push(
        db.prepare('UPDATE students SET name = ? WHERE id = ?').bind(rn.newName, rn.studentId),
      );
    }

    for (const uq of updateQuizzes) {
      batchStatements.push(
        db
          .prepare('UPDATE quizzes SET title = ?, quiz_date = ?, max_score = ? WHERE id = ?')
          .bind(uq.title, uq.quizDate, uq.maxScore, uq.quizId),
      );
    }

    for (const sc of upsertScores) {
      const resolvedStudentId =
        sc.studentId !== null ? sc.studentId : createdStudentIdByName.get(sc.tempStudentName!)!;
      const resolvedQuizId =
        sc.quizId !== null ? sc.quizId : createdQuizIdByTempKey.get(sc.tempQuizKey!)!;
      batchStatements.push(
        db
          .prepare(
            `INSERT INTO scores (student_id, quiz_id, score, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(student_id, quiz_id)
             DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
          )
          .bind(resolvedStudentId, resolvedQuizId, sc.newScore, now),
      );
    }

    for (const del of deleteScores) {
      batchStatements.push(
        db
          .prepare('DELETE FROM scores WHERE student_id = ? AND quiz_id = ?')
          .bind(del.studentId, del.quizId),
      );
    }

    for (const cc of setCellColors) {
      const resolvedStudentId =
        cc.studentId !== null ? cc.studentId : createdStudentIdByName.get(cc.tempStudentName!)!;
      const resolvedQuizId =
        cc.quizId !== null ? cc.quizId : createdQuizIdByTempKey.get(cc.tempQuizKey!)!;
      if (cc.newColor === null) {
        batchStatements.push(
          db
            .prepare(
              'UPDATE scores SET cell_color = NULL, updated_at = ? WHERE student_id = ? AND quiz_id = ?',
            )
            .bind(now, resolvedStudentId, resolvedQuizId),
        );
      } else {
        batchStatements.push(
          db
            .prepare(
              `INSERT INTO scores (student_id, quiz_id, score, cell_color, updated_at)
               VALUES (?, ?, NULL, ?, ?)
               ON CONFLICT(student_id, quiz_id)
               DO UPDATE SET cell_color = excluded.cell_color, updated_at = excluded.updated_at`,
            )
            .bind(resolvedStudentId, resolvedQuizId, cc.newColor, now),
        );
      }
    }

    for (const studentId of deleteStudents) {
      batchStatements.push(
        db.prepare('DELETE FROM scores WHERE student_id = ?').bind(studentId),
        db.prepare('DELETE FROM students WHERE id = ?').bind(studentId),
      );
    }

    for (const quizId of deleteQuizzes) {
      batchStatements.push(
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
        db.prepare('DELETE FROM quizzes WHERE id = ?').bind(quizId),
      );
    }

    if (batchStatements.length > 0) {
      await db.batch(batchStatements);
    }

    return jsonResponse({
      ok: true,
      appliedCount:
        addStudents.length +
        renameStudents.length +
        deleteStudents.length +
        createQuizzes.length +
        updateQuizzes.length +
        deleteQuizzes.length +
        upsertScores.length +
        deleteScores.length +
        setCellColors.length,
      createdStudents: addStudents.length,
      renamedStudents: renameStudents.length,
      deletedStudents: deleteStudents.length,
      createdQuizzes: createQuizzes.length,
      updatedQuizzes: updateQuizzes.length,
      deletedQuizzes: deleteQuizzes.length,
      upsertedScores: upsertScores.length,
      deletedScores: deleteScores.length,
      updatedCellColors: setCellColors.length,
    });
  }

  return jsonResponse({ error: '未找到接口路径' }, 404);
}

const AI_MAX_IMAGES = 4;
const AI_MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const AI_MAX_TOTAL_IMAGE_BYTES = 6 * 1024 * 1024;
const AI_MAX_ACTIONS = 500;
const AI_MAX_HISTORY_MESSAGES = 20;
const AI_MAX_HISTORY_ITEM_CHARS = 2000;
const AI_MAX_HISTORY_TOTAL_CHARS = 16000;
const AI_ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const AI_BASE64_REGEX = /^[A-Za-z0-9+/]+={0,2}$/;

export type AiThinkingLevelValue = 'off' | 'low' | 'medium' | 'high';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_PRIMARY_TEXT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
export const OPENROUTER_FALLBACK_TEXT_MODEL = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free';

export const GEMINI_MODEL = 'gemini-2.5-flash-lite';
const GEMINI_API_STREAM_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse`;
// Official Gemini 2.5 Flash-Lite thinkingBudget values: 0 disables thinking,
// minimum positive budget is 512, maximum is 24576.
const GEMINI_THINKING_BUDGET_MAP: Record<AiThinkingLevelValue, number> = {
  off: 0,
  low: 1024,
  medium: 8192,
  high: 24576,
};

export interface AiRouteStage {
  provider: 'openrouter' | 'gemini';
  model: string;
  maxAttempts: number;
  includeReasoning: boolean;
  openRouterReasoning?: { effort: 'none' | 'low' | 'high' } | { enabled: boolean };
  geminiThinkingConfig?: { thinkingBudget: number; includeThoughts: boolean };
}

export function buildAiRouteStages(
  hasImages: boolean,
  thinkingLevel: AiThinkingLevelValue,
  keys: { hasOpenRouterKey: boolean; hasGeminiKey: boolean },
): AiRouteStage[] {
  const geminiStage: AiRouteStage = {
    provider: 'gemini',
    model: GEMINI_MODEL,
    maxAttempts: 1,
    includeReasoning: thinkingLevel !== 'off',
    geminiThinkingConfig: {
      thinkingBudget: GEMINI_THINKING_BUDGET_MAP[thinkingLevel],
      includeThoughts: thinkingLevel !== 'off',
    },
  };

  if (hasImages) {
    return [geminiStage];
  }

  const stages: AiRouteStage[] = [];
  if (keys.hasOpenRouterKey) {
    // nvidia/nemotron-3.5-super-vl:free: off->none, low->low, medium->low, high->high
    const primaryEffort: 'none' | 'low' | 'high' =
      thinkingLevel === 'off' ? 'none' : thinkingLevel === 'high' ? 'high' : 'low';
    stages.push({
      provider: 'openrouter',
      model: OPENROUTER_PRIMARY_TEXT_MODEL,
      maxAttempts: 3,
      includeReasoning: primaryEffort !== 'none',
      openRouterReasoning: { effort: primaryEffort },
    });

    // nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free: off/low->disabled, medium/high->enabled
    const nanoEnabled = thinkingLevel === 'medium' || thinkingLevel === 'high';
    stages.push({
      provider: 'openrouter',
      model: OPENROUTER_FALLBACK_TEXT_MODEL,
      maxAttempts: 3,
      includeReasoning: nanoEnabled,
      openRouterReasoning: { enabled: nanoEnabled },
    });
  }

  if (keys.hasGeminiKey) {
    stages.push(geminiStage);
  }

  return stages;
}

interface GeminiErrorInfo {
  code: number | null;
  statusText: string;
  message: string;
  displayMessage: string;
}

interface OpenRouterErrorInfo {
  code: number | null;
  message: string;
  providerName: string;
  raw: string;
  displayMessage: string;
}

function unwrapRawErrorDetail(raw: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('{')) {
      try {
        return unwrapRawErrorDetail(JSON.parse(trimmed));
      } catch {
        return sanitizeDiagnosticText(trimmed);
      }
    }
    return sanitizeDiagnosticText(trimmed);
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (obj.error && typeof obj.error === 'object' && !Array.isArray(obj.error)) {
      const nestedMsg = (obj.error as Record<string, unknown>).message;
      if (typeof nestedMsg === 'string' && nestedMsg.trim()) {
        return sanitizeDiagnosticText(nestedMsg);
      }
    }
    if (typeof obj.error === 'string' && obj.error.trim()) {
      return sanitizeDiagnosticText(obj.error);
    }
    if (typeof obj.message === 'string' && obj.message.trim()) {
      return sanitizeDiagnosticText(obj.message);
    }
    try {
      return sanitizeDiagnosticText(JSON.stringify(obj));
    } catch {
      return '';
    }
  }
  return '';
}

function extractOpenRouterErrorInfo(
  errVal: unknown,
  fallbackMessage: string,
): OpenRouterErrorInfo {
  let code: number | null = null;
  let message = '';
  let providerName = '';
  let raw = '';

  if (typeof errVal === 'string') {
    message = sanitizeDiagnosticText(errVal, 200);
  } else if (errVal && typeof errVal === 'object' && !Array.isArray(errVal)) {
    const obj = errVal as Record<string, unknown>;
    if (typeof obj.code === 'number' && Number.isFinite(obj.code)) {
      code = obj.code;
    } else if (typeof obj.code === 'string' && /^\d{3}$/.test(obj.code.trim())) {
      code = Number(obj.code.trim());
    }
    if (typeof obj.message === 'string') {
      message = sanitizeDiagnosticText(obj.message, 200);
    }
    if (obj.metadata && typeof obj.metadata === 'object' && !Array.isArray(obj.metadata)) {
      const meta = obj.metadata as Record<string, unknown>;
      if (typeof meta.provider_name === 'string') {
        providerName = sanitizeDiagnosticText(meta.provider_name, 60);
      }
      if (meta.raw !== undefined) {
        raw = unwrapRawErrorDetail(meta.raw);
      }
    }
  }

  const baseMsg = message || sanitizeDiagnosticText(fallbackMessage, 200);
  let displayMessage = baseMsg;
  if (providerName || raw) {
    const detailPart = providerName && raw ? `${providerName}：${raw}` : providerName || raw;
    displayMessage = baseMsg ? `${baseMsg}（${detailPart}）` : detailPart;
  }

  return { code, message: baseMsg, providerName, raw, displayMessage };
}

function extractOpenRouterMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function extractOpenRouterReasoningText(obj: Record<string, unknown>): string {
  const chunks: string[] = [];
  if (typeof obj.reasoning === 'string' && obj.reasoning) {
    chunks.push(obj.reasoning);
  }
  if (typeof obj.reasoning_content === 'string' && obj.reasoning_content) {
    chunks.push(obj.reasoning_content);
  }
  if (Array.isArray(obj.reasoning_details)) {
    for (const detail of obj.reasoning_details) {
      if (!detail || typeof detail !== 'object') continue;
      const item = detail as Record<string, unknown>;
      if (typeof item.text === 'string' && item.text) {
        chunks.push(item.text);
      } else if (typeof item.summary === 'string' && item.summary) {
        chunks.push(item.summary);
      }
    }
  }
  return chunks.join('');
}

async function consumeAiSseStream(opts: {
  stage: AiRouteStage;
  streamBody: ReadableStream<Uint8Array>;
  decoder: TextDecoder;
  sendEvent: (event: string, data: unknown) => void;
  extractGeminiChunk: (chunk: Record<string, unknown>) => {
    modelVersion?: string;
    thoughtParts: string[];
    textParts: string[];
    blockedReason?: string;
    errInfo?: GeminiErrorInfo;
  };
  buildNormalizedProposal: (
    rawContent: string,
    reasoningText: string,
    thinkingDurationMs: number,
    includeReasoning: boolean,
    respondedModel: string,
  ) =>
    | {
        ok: true;
        summary: string;
        actions: unknown[];
        model: string;
        reasoning?: string;
        thinkingDurationSec?: number;
      }
    | { ok: false; error: string };
}): Promise<{
  ok: boolean;
  outcome?: Record<string, unknown>;
  error?: string;
  status?: number;
  emittedReasoning: boolean;
}> {
  const { stage, streamBody, decoder, sendEvent, extractGeminiChunk, buildNormalizedProposal } = opts;
  const reader = streamBody.getReader();
  let sseBuffer = '';
  let fullContent = '';
  let fullReasoning = '';
  let respondedModel = stage.model;
  let thinkingStartMs: number | null = null;
  let thinkingEndMs: number | null = null;
  let thinkingDoneSent = false;
  let streamErrorMsg: string | null = null;
  let streamErrorStatus = 502;
  let blockedReason = '';
  let emittedReasoning = false;

  let insideThinkTag = false;
  let tagCarry = '';

  const emitReasoning = (chunk: string) => {
    if (!stage.includeReasoning || !chunk) return;
    if (thinkingStartMs === null) {
      thinkingStartMs = Date.now();
    }
    fullReasoning += chunk;
    emittedReasoning = true;
    sendEvent('reasoning', { delta: chunk });
  };

  const markThinkingDone = () => {
    if (thinkingDoneSent || thinkingStartMs === null) return;
    thinkingDoneSent = true;
    thinkingEndMs = Date.now();
    sendEvent('thinking_done', {
      durationMs: Math.max(0, thinkingEndMs - thinkingStartMs),
    });
  };

  const processContentChunk = (rawChunk: string, flushAll = false) => {
    let input = tagCarry + rawChunk;
    tagCarry = '';

    while (input.length > 0) {
      if (insideThinkTag) {
        const closeIdx = input.indexOf('</think>');
        if (closeIdx !== -1) {
          emitReasoning(input.slice(0, closeIdx));
          insideThinkTag = false;
          input = input.slice(closeIdx + 8);
          continue;
        }
        if (!flushAll) {
          const tailKeep = findPartialTagSuffixLength(input, '</think>');
          if (tailKeep > 0) {
            emitReasoning(input.slice(0, input.length - tailKeep));
            tagCarry = input.slice(input.length - tailKeep);
            return;
          }
        }
        emitReasoning(input);
        return;
      } else {
        const openIdx = input.indexOf('<think>');
        if (openIdx !== -1) {
          const before = input.slice(0, openIdx);
          if (before.trim()) markThinkingDone();
          fullContent += before;
          insideThinkTag = true;
          input = input.slice(openIdx + 7);
          continue;
        }
        if (!flushAll) {
          const tailKeep = findPartialTagSuffixLength(input, '<think>');
          if (tailKeep > 0) {
            const safe = input.slice(0, input.length - tailKeep);
            if (safe.trim()) markThinkingDone();
            fullContent += safe;
            tagCarry = input.slice(input.length - tailKeep);
            return;
          }
        }
        if (input.trim()) markThinkingDone();
        fullContent += input;
        return;
      }
    }
  };

  const processUpstreamLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(':')) return;
    if (!trimmed.startsWith('data:')) return;
    const payloadStr = trimmed.slice(5).trim();
    if (!payloadStr || payloadStr === '[DONE]') return;

    let parsedChunk: Record<string, unknown>;
    try {
      parsedChunk = JSON.parse(payloadStr) as Record<string, unknown>;
    } catch {
      return;
    }

    if (stage.provider === 'gemini') {
      const extracted = extractGeminiChunk(parsedChunk);
      if (extracted.errInfo) {
        const isQuota =
          extracted.errInfo.code === 429 ||
          extracted.errInfo.statusText === 'RESOURCE_EXHAUSTED';
        streamErrorMsg = extracted.errInfo.displayMessage
          ? `Gemini 接口返回错误：${extracted.errInfo.displayMessage}`
          : 'Gemini 流式返回错误';
        streamErrorStatus = isQuota ? 429 : 502;
        return;
      }
      if (extracted.modelVersion) respondedModel = extracted.modelVersion;
      if (extracted.thoughtParts.length > 0) emitReasoning(extracted.thoughtParts.join(''));
      if (extracted.textParts.length > 0) processContentChunk(extracted.textParts.join(''), false);
      if (extracted.blockedReason) blockedReason = extracted.blockedReason;
      return;
    }

    if (typeof parsedChunk.model === 'string' && parsedChunk.model.trim()) {
      respondedModel = parsedChunk.model.trim();
    }
    if (parsedChunk.error) {
      const errInfo = extractOpenRouterErrorInfo(parsedChunk.error, 'OpenRouter 流式返回错误');
      streamErrorMsg = errInfo.displayMessage
        ? `OpenRouter 接口返回错误：${errInfo.displayMessage}`
        : 'OpenRouter 流式返回错误';
      streamErrorStatus = errInfo.code === 429 ? 429 : 502;
      return;
    }

    const choices = Array.isArray(parsedChunk.choices) ? parsedChunk.choices : [];
    const first =
      choices[0] && typeof choices[0] === 'object'
        ? (choices[0] as Record<string, unknown>)
        : null;
    if (!first) return;
    const delta =
      first.delta && typeof first.delta === 'object'
        ? (first.delta as Record<string, unknown>)
        : null;
    if (!delta) return;

    const reasoningDelta = extractOpenRouterReasoningText(delta);
    if (reasoningDelta) emitReasoning(reasoningDelta);
    const contentDelta = extractOpenRouterMessageText(delta.content);
    if (contentDelta) processContentChunk(contentDelta, false);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() ?? '';
      for (const line of lines) {
        processUpstreamLine(line);
        if (streamErrorMsg) break;
      }
      if (streamErrorMsg) break;
    }

    if (!streamErrorMsg) {
      const tail = sseBuffer + decoder.decode();
      if (tail.trim()) {
        for (const line of tail.split(/\r?\n/)) {
          processUpstreamLine(line);
        }
      }
      processContentChunk('', true);
      markThinkingDone();
    }

    if (streamErrorMsg) {
      return {
        ok: false,
        error: streamErrorMsg,
        status: streamErrorStatus,
        emittedReasoning,
      };
    }

    if (!fullContent.trim() && blockedReason) {
      return { ok: false, error: blockedReason, status: 502, emittedReasoning };
    }

    const durationMs =
      thinkingStartMs !== null ? Math.max(0, (thinkingEndMs ?? Date.now()) - thinkingStartMs) : 0;
    const outcome = buildNormalizedProposal(
      fullContent,
      fullReasoning,
      durationMs,
      stage.includeReasoning,
      respondedModel,
    );
    if (!outcome.ok) {
      return { ok: false, error: outcome.error, status: 502, emittedReasoning };
    }
    return { ok: true, outcome, emittedReasoning };
  } catch {
    return {
      ok: false,
      error: '读取 AI 流式响应失败，请重试',
      status: 502,
      emittedReasoning,
    };
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore
    }
  }
}

function sanitizeDiagnosticText(raw: string, maxLen = 220): string {
  return raw
    .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/g, '[image-data]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[redacted-key]')
    .replace(/\bsk-(?:or-)?[A-Za-z0-9_-]{8,}\b/g, '[redacted-key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function extractGeminiErrorInfo(
  errVal: unknown,
  fallbackMessage: string,
): GeminiErrorInfo {
  let code: number | null = null;
  let statusText = '';
  let message = '';

  if (typeof errVal === 'string') {
    message = sanitizeDiagnosticText(errVal, 200);
  } else if (errVal && typeof errVal === 'object' && !Array.isArray(errVal)) {
    const obj = errVal as Record<string, unknown>;
    if (typeof obj.code === 'number' && Number.isFinite(obj.code)) {
      code = obj.code;
    } else if (typeof obj.code === 'string' && /^\d{3}$/.test(obj.code.trim())) {
      code = Number(obj.code.trim());
    }
    if (typeof obj.status === 'string') {
      statusText = sanitizeDiagnosticText(obj.status, 60).toUpperCase();
    }
    if (typeof obj.message === 'string') {
      message = sanitizeDiagnosticText(obj.message, 200);
    }
  }

  const baseMsg = message || sanitizeDiagnosticText(fallbackMessage, 200);
  const displayMessage =
    statusText && baseMsg && !baseMsg.includes(statusText)
      ? `${baseMsg}（${statusText}）`
      : baseMsg || statusText;

  return {
    code,
    statusText,
    message: baseMsg,
    displayMessage,
  };
}

function sanitizeAiHistory(
  raw: unknown,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) return [];
  const candidates: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  for (const item of raw.slice(-AI_MAX_HISTORY_MESSAGES)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const role = obj.role;
    if (role !== 'user' && role !== 'assistant') continue;
    if (typeof obj.content !== 'string') continue;
    const content = obj.content.trim().slice(0, AI_MAX_HISTORY_ITEM_CHARS);
    if (!content) continue;
    candidates.push({ role, content });
  }

  // Enforce total character budget keeping the most recent turns
  const keptReversed: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let totalChars = 0;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const entry = candidates[i];
    if (totalChars + entry.content.length > AI_MAX_HISTORY_TOTAL_CHARS) {
      break;
    }
    totalChars += entry.content.length;
    keptReversed.push(entry);
  }
  const bounded = keptReversed.reverse();
  while (bounded.length > 0 && bounded[0].role !== 'user') {
    bounded.shift();
  }
  return bounded;
}

function parseThinkingLevel(raw: unknown): AiThinkingLevelValue {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'off' || lower === 'none') {
      return 'off';
    }
    if (lower === 'low' || lower === 'medium' || lower === 'high') {
      return lower;
    }
  }
  return 'low';
}

function findPartialTagSuffixLength(input: string, tag: string): number {
  const maxCheck = Math.min(input.length, tag.length - 1);
  for (let len = maxCheck; len > 0; len--) {
    if (input.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

function splitInlineThinkTags(raw: string): { visibleText: string; thinkText: string } {
  const thinkParts: string[] = [];
  const visibleText = raw.replace(/<think>([\s\S]*?)<\/think>/g, (_m, inner: string) => {
    if (inner.trim()) thinkParts.push(inner.trim());
    return '';
  });
  return {
    visibleText,
    thinkText: thinkParts.join('\n'),
  };
}

function extractJsonObjectFromText(raw: string): { summary?: unknown; actions?: unknown } | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  const cleaned = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return null;

  const tryParse = (candidate: string): { summary?: unknown; actions?: unknown } | null => {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as { summary?: unknown; actions?: unknown };
      }
      return null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const start = cleaned.indexOf('{');
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          return tryParse(cleaned.slice(start, i + 1));
        }
      }
    }
  }
  return null;
}

function parseFlexiblePositiveIntId(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string') {
    return parsePositiveIntId(raw.trim());
  }
  return null;
}

function sanitizeAiImages(raw: unknown):
  | { images: Array<{ mimeType: string; base64Data: string }> }
  | { error: string } {
  if (raw === undefined || raw === null) return { images: [] };
  if (!Array.isArray(raw)) {
    return { error: '图片参数格式无效' };
  }
  if (raw.length > AI_MAX_IMAGES) {
    return { error: `单次最多上传 ${AI_MAX_IMAGES} 张图片` };
  }

  let totalBytes = 0;
  const images: Array<{ mimeType: string; base64Data: string }> = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { error: `第 ${i + 1} 张图片格式无效` };
    }
    const obj = item as Record<string, unknown>;
    const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
    const base64Data =
      typeof obj.base64Data === 'string' ? obj.base64Data.trim().replace(/\s+/g, '') : '';

    if (!AI_ALLOWED_IMAGE_MIME.has(mimeType)) {
      return { error: `第 ${i + 1} 张图片类型不支持，仅支持 JPEG、PNG、WebP` };
    }
    if (!base64Data || !AI_BASE64_REGEX.test(base64Data)) {
      return { error: `第 ${i + 1} 张图片数据无效` };
    }

    const padding = base64Data.endsWith('==') ? 2 : base64Data.endsWith('=') ? 1 : 0;
    const approxBytes = Math.max(0, Math.floor((base64Data.length * 3) / 4) - padding);
    if (approxBytes <= 0) {
      return { error: `第 ${i + 1} 张图片数据无效` };
    }
    if (approxBytes > AI_MAX_IMAGE_BYTES) {
      return { error: `第 ${i + 1} 张图片超过 4 MB 限制` };
    }
    totalBytes += approxBytes;
    if (totalBytes > AI_MAX_TOTAL_IMAGE_BYTES) {
      return { error: '图片总大小超过 6 MB 限制，请减少数量或压缩后重试' };
    }

    images.push({ mimeType, base64Data });
  }

  return { images };
}

function normalizeProposedActions(
  rawActions: unknown,
  studentById: Map<string, string>,
  studentIdByName: Map<string, string>,
  quizById: Map<string, { title: string; quizDate: string; maxScore: number }>,
  scoreLookup: Map<string, number>,
  cellColorLookup: Map<string, string>,
  todayStr: string,
): Array<Record<string, unknown>> {
  if (!Array.isArray(rawActions)) return [];
  const results: Array<Record<string, unknown>> = [];
  const deletedStudentIds = new Set<string>();
  const deletedQuizIds = new Set<string>();

  for (const rawItem of rawActions.slice(0, AI_MAX_ACTIONS)) {
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
    const item = rawItem as Record<string, unknown>;
    const type = typeof item.type === 'string' ? item.type.trim() : '';

    if (type === 'add_student') {
      const name =
        typeof item.name === 'string' ? item.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH) : '';
      if (!name || studentIdByName.has(name)) continue;
      results.push({ type: 'add_student', name });
    } else if (type === 'rename_student') {
      const parsedId = parseFlexiblePositiveIntId(item.studentId);
      if (parsedId === null) continue;
      const sid = String(parsedId);
      const authoritativeOldName = studentById.get(sid);
      const newName =
        typeof item.newName === 'string'
          ? item.newName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : '';
      if (!authoritativeOldName || !newName || authoritativeOldName === newName) continue;
      results.push({
        type: 'rename_student',
        studentId: sid,
        oldName: authoritativeOldName,
        newName,
      });
    } else if (type === 'delete_student') {
      const parsedSid = parseFlexiblePositiveIntId(item.studentId);
      if (parsedSid === null) continue;
      const sid = String(parsedSid);
      const studentName = studentById.get(sid);
      if (!studentName || deletedStudentIds.has(sid)) continue;
      deletedStudentIds.add(sid);
      results.push({
        type: 'delete_student',
        studentId: sid,
        studentName,
      });
    } else if (type === 'create_quiz') {
      const tempQuizKey =
        typeof item.tempQuizKey === 'string' ? item.tempQuizKey.trim().slice(0, 64) : '';
      const title =
        typeof item.title === 'string' ? item.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH) : '';
      const rawDate = typeof item.quizDate === 'string' ? item.quizDate.trim() : '';
      const quizDate = QUIZ_DATE_REGEX.test(rawDate) ? rawDate : todayStr;
      const maxScoreNum = Number(item.maxScore);
      const maxScore =
        Number.isFinite(maxScoreNum) && maxScoreNum >= 1 && maxScoreNum <= QUIZ_MAX_SCORE_LIMIT
          ? roundToOneDecimal(maxScoreNum)
          : 100;
      if (!tempQuizKey || !title) continue;
      results.push({
        type: 'create_quiz',
        tempQuizKey,
        title,
        quizDate,
        maxScore,
      });
    } else if (type === 'update_quiz') {
      const parsedId = parseFlexiblePositiveIntId(item.quizId);
      if (parsedId === null) continue;
      const qid = String(parsedId);
      const existing = quizById.get(qid);
      if (!existing) continue;
      const title =
        typeof item.title === 'string' && item.title.trim()
          ? item.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH)
          : existing.title;
      const rawDate = typeof item.quizDate === 'string' ? item.quizDate.trim() : '';
      const quizDate = QUIZ_DATE_REGEX.test(rawDate) ? rawDate : existing.quizDate;
      const maxScoreNum = Number(item.maxScore);
      const maxScore =
        Number.isFinite(maxScoreNum) && maxScoreNum >= 1 && maxScoreNum <= QUIZ_MAX_SCORE_LIMIT
          ? roundToOneDecimal(maxScoreNum)
          : existing.maxScore;
      results.push({
        type: 'update_quiz',
        quizId: qid,
        title,
        quizDate,
        maxScore,
      });
    } else if (type === 'delete_quiz') {
      const parsedQid = parseFlexiblePositiveIntId(item.quizId);
      if (parsedQid === null) continue;
      const qid = String(parsedQid);
      const quiz = quizById.get(qid);
      if (!quiz || deletedQuizIds.has(qid)) continue;
      deletedQuizIds.add(qid);
      results.push({
        type: 'delete_quiz',
        quizId: qid,
        quizTitle: quiz.title,
        quizDate: quiz.quizDate,
      });
    } else if (type === 'upsert_score') {
      const parsedSid = parseFlexiblePositiveIntId(item.studentId);
      const parsedQid = parseFlexiblePositiveIntId(item.quizId);
      let studentId: string | null =
        parsedSid !== null && studentById.has(String(parsedSid)) ? String(parsedSid) : null;
      const tempStudentName =
        !studentId && typeof item.tempStudentName === 'string' && item.tempStudentName.trim()
          ? item.tempStudentName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : null;
      if (!studentId && tempStudentName && studentIdByName.has(tempStudentName)) {
        studentId = studentIdByName.get(tempStudentName)!;
      }

      const quizId: string | null =
        parsedQid !== null && quizById.has(String(parsedQid)) ? String(parsedQid) : null;
      const tempQuizKey =
        !quizId && typeof item.tempQuizKey === 'string' && item.tempQuizKey.trim()
          ? item.tempQuizKey.trim().slice(0, 64)
          : null;

      if ((!studentId && !tempStudentName) || (!quizId && !tempQuizKey)) continue;

      const studentName = studentId
        ? studentById.get(studentId)!
        : (tempStudentName ?? (typeof item.studentName === 'string' ? item.studentName.trim() : ''));
      const quizTitle = quizId
        ? quizById.get(quizId)!.title
        : (typeof item.quizTitle === 'string' ? item.quizTitle.trim() : '');

      const authoritativeOldScore =
        studentId && quizId
          ? (scoreLookup.get(`${studentId}:${quizId}`) ?? null)
          : null;

      let newScore: number | null = null;
      if (item.newScore !== null && item.newScore !== undefined && item.newScore !== '') {
        const num = Number(item.newScore);
        if (!Number.isFinite(num) || num < 0 || num > QUIZ_MAX_SCORE_LIMIT) continue;
        newScore = roundToOneDecimal(num);
      }

      results.push({
        type: 'upsert_score',
        studentId,
        tempStudentName: studentId ? null : tempStudentName,
        quizId,
        tempQuizKey: quizId ? null : tempQuizKey,
        studentName,
        quizTitle,
        oldScore: authoritativeOldScore,
        newScore,
      });
    } else if (type === 'delete_score') {
      const parsedSid = parseFlexiblePositiveIntId(item.studentId);
      const parsedQid = parseFlexiblePositiveIntId(item.quizId);
      if (parsedSid === null || parsedQid === null) continue;
      const sid = String(parsedSid);
      const qid = String(parsedQid);
      const studentName = studentById.get(sid);
      const quiz = quizById.get(qid);
      if (!studentName || !quiz) continue;
      const authoritativeOldScore = scoreLookup.get(`${sid}:${qid}`) ?? null;
      results.push({
        type: 'delete_score',
        studentId: sid,
        quizId: qid,
        studentName,
        quizTitle: quiz.title,
        oldScore: authoritativeOldScore,
      });
    } else if (type === 'set_cell_color') {
      const parsedSid = parseFlexiblePositiveIntId(item.studentId);
      const parsedQid = parseFlexiblePositiveIntId(item.quizId);
      let studentId: string | null =
        parsedSid !== null && studentById.has(String(parsedSid)) ? String(parsedSid) : null;
      const tempStudentName =
        !studentId && typeof item.tempStudentName === 'string' && item.tempStudentName.trim()
          ? item.tempStudentName.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : null;
      if (!studentId && tempStudentName && studentIdByName.has(tempStudentName)) {
        studentId = studentIdByName.get(tempStudentName)!;
      }

      const quizId: string | null =
        parsedQid !== null && quizById.has(String(parsedQid)) ? String(parsedQid) : null;
      const tempQuizKey =
        !quizId && typeof item.tempQuizKey === 'string' && item.tempQuizKey.trim()
          ? item.tempQuizKey.trim().slice(0, 64)
          : null;

      if ((!studentId && !tempStudentName) || (!quizId && !tempQuizKey)) continue;

      const studentName = studentId
        ? studentById.get(studentId)!
        : (tempStudentName ?? (typeof item.studentName === 'string' ? item.studentName.trim() : ''));
      const quizTitle = quizId
        ? quizById.get(quizId)!.title
        : (typeof item.quizTitle === 'string' ? item.quizTitle.trim() : '');

      const authoritativeOldColor =
        studentId && quizId ? (cellColorLookup.get(`${studentId}:${quizId}`) ?? null) : null;

      let newColor: string | null = null;
      if (item.newColor !== null && item.newColor !== undefined && item.newColor !== '') {
        const lower = typeof item.newColor === 'string' ? item.newColor.trim().toLowerCase() : '';
        if (lower === 'none' || lower === 'clear') {
          newColor = null;
        } else {
          const normalized = normalizeCellColor(item.newColor);
          if (!normalized) continue;
          newColor = normalized;
        }
      }

      if (studentId && quizId && authoritativeOldColor === newColor) continue;

      results.push({
        type: 'set_cell_color',
        studentId,
        tempStudentName: studentId ? null : tempStudentName,
        quizId,
        tempQuizKey: quizId ? null : tempQuizKey,
        studentName,
        quizTitle,
        oldColor: authoritativeOldColor,
        newColor,
      });
    }
  }

  if (deletedStudentIds.size === 0 && deletedQuizIds.size === 0) {
    return results;
  }

  return results.filter((r) => {
    const t = r.type;
    if (t === 'rename_student' && deletedStudentIds.has(String(r.studentId))) {
      return false;
    }
    if (t === 'update_quiz' && deletedQuizIds.has(String(r.quizId))) {
      return false;
    }
    if (t === 'upsert_score' || t === 'delete_score' || t === 'set_cell_color') {
      if (r.studentId && deletedStudentIds.has(String(r.studentId))) return false;
      if (r.quizId && deletedQuizIds.has(String(r.quizId))) return false;
    }
    return true;
  });
}

