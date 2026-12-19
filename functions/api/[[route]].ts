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
}

export interface PagesContext {
  request: Request;
  env: Env;
  params?: Record<string, string | string[]>;
}

interface SessionPayload {
  iat: number;
  exp: number;
  nonce: string;
}

interface StudentRow {
  id: number;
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
  updated_at: number | null;
}

interface LoginAttemptRow {
  ip: string;
  failed_attempts: number | null;
  lock_until: number | null;
  updated_at: number | null;
}

const SESSION_COOKIE_NAME = 'jianji_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LOGIN_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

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
    iat: nowMs,
    exp: nowMs + SESSION_TTL_MS,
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
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number' ||
      parsed.exp <= nowMs
    ) {
      return false;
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
      `CREATE TABLE IF NOT EXISTS students (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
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
    }
  }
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

  // 2. Public session status check
  if (path === '/api/auth/session' && method === 'GET') {
    const token = parseCookie(request.headers.get('cookie'), SESSION_COOKIE_NAME);
    const authenticated = await verifySessionToken(token, env);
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
    const cookieHeader = buildSessionCookieHeader(request, token, Math.floor(SESSION_TTL_MS / 1000));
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

  // GET /api/gradebook (never returns parent_code_hash or parent_code_salt)
  if (path === '/api/gradebook' && method === 'GET') {
    const now = Date.now();
    const [studentsRes, quizzesRes, scoresRes] = await Promise.all([
      db
        .prepare(
          `SELECT id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
                  code_version, parent_enabled, failed_attempts, lock_until, created_at
           FROM students
           ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
        )
        .all<StudentRow>(),
      db
        .prepare(
          `SELECT id, title, quiz_date, max_score, created_at
           FROM quizzes
           ORDER BY quiz_date ASC, COALESCE(created_at, 0) ASC, id ASC`,
        )
        .all<QuizRow>(),
      db
        .prepare('SELECT id, student_id, quiz_id, score, updated_at FROM scores')
        .all<ScoreRow>(),
    ]);

    const scoreMapByQuiz = new Map<string, Record<string, number>>();
    for (const row of scoresRes.results ?? []) {
      if (row.score === null || row.score === undefined) continue;
      const numeric = Number(row.score);
      if (!Number.isFinite(numeric)) continue;
      const quizKey = String(row.quiz_id);
      const studentKey = String(row.student_id);
      let bucket = scoreMapByQuiz.get(quizKey);
      if (!bucket) {
        bucket = {};
        scoreMapByQuiz.set(quizKey, bucket);
      }
      bucket[studentKey] = numeric;
    }

    const students = (studentsRes.results ?? []).map((row) => {
      const hasParentCode = Boolean(row.parent_code_hash && row.parent_code_salt);
      const hasQrToken = Boolean(row.qr_token_hash && row.qr_token_enc);
      const createdAtMs = Number(row.created_at ?? now);
      return {
        id: String(row.id),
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
      return {
        id: quizKey,
        ownerId: 'd1',
        title: row.title,
        date: row.quiz_date,
        maxScore: Number(row.max_score),
        scores: scoreMapByQuiz.get(quizKey) ?? {},
        isSample: false,
        createdAtMs,
        updatedAtMs: createdAtMs,
      };
    });

    return jsonResponse({ students, quizzes });
  }

  // POST /api/gradebook/restore (preserves existing parent_code_* credentials!)
  if (path === '/api/gradebook/restore' && method === 'POST') {
    const body = await readJsonBody<{
      students?: unknown;
      quizzes?: unknown;
    }>(request);

    if (!body || !Array.isArray(body.students) || !Array.isArray(body.quizzes)) {
      return jsonResponse({ error: '恢复数据格式无效' }, 400);
    }

    const existingRes = await db
      .prepare(
        `SELECT id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
                code_version, parent_enabled, failed_attempts, lock_until, created_at
         FROM students`,
      )
      .all<StudentRow>();
    const credsById = new Map<number, StudentRow>();
    const credsByName = new Map<string, StudentRow>();
    for (const row of existingRes.results ?? []) {
      credsById.set(Number(row.id), row);
      credsByName.set(row.name.trim(), row);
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
      if (id === null || !name || validStudentIds.has(id)) {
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
      createdAtMs: number;
    }> = [];
    const seenQuizIds = new Set<number>();

    for (const item of body.quizzes.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const id = typeof raw.id === 'string' ? parsePositiveIntId(raw.id.trim()) : null;
      if (id === null || seenQuizIds.has(id)) {
        return jsonResponse({ error: '小测恢复数据无效' }, 400);
      }
      const parsed = sanitizeQuizPayload(raw);
      if ('error' in parsed) {
        return jsonResponse({ error: parsed.error }, 400);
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
        createdAtMs,
      });
    }

    const statements: D1PreparedStatement[] = [
      db.prepare('DELETE FROM scores'),
      db.prepare('DELETE FROM quizzes'),
      db.prepare('DELETE FROM students'),
    ];

    for (const s of cleanStudents) {
      statements.push(
        db
          .prepare(
            `INSERT INTO students (
               id, name, parent_code_hash, parent_code_salt, qr_token_hash, qr_token_enc,
               code_version, parent_enabled, failed_attempts, lock_until, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            s.id,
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
            'INSERT INTO quizzes (id, title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?, ?)',
          )
          .bind(q.id, q.title, q.date, q.maxScore, q.createdAtMs),
      );
      for (const [sidStr, score] of Object.entries(q.scores)) {
        const studentId = Number(sidStr);
        if (!validStudentIds.has(studentId)) continue;
        statements.push(
          db
            .prepare(
              'INSERT INTO scores (student_id, quiz_id, score, updated_at) VALUES (?, ?, ?, ?)',
            )
            .bind(studentId, q.id, score, now),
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

  // GET /api/students/qr-codes/batch (decrypt existing QR tokens, lazily initialize missing ones without resetting codes)
  if (path === '/api/students/qr-codes/batch' && method === 'GET') {
    const parentAppUrl = resolveParentAppUrl(env);
    const rowsRes = await db
      .prepare(
        `SELECT id, name, parent_code_salt, qr_token_hash, qr_token_enc
         FROM students
         ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
      )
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

  // POST /api/students/parent-codes/batch (also generates qr_token_hash & qr_token_enc)
  if (path === '/api/students/parent-codes/batch' && method === 'POST') {
    const parentAppUrl = resolveParentAppUrl(env);
    const unsetRes = await db
      .prepare(
        `SELECT id, name, code_version
         FROM students
         WHERE parent_code_hash IS NULL OR parent_code_hash = ''
            OR parent_code_salt IS NULL OR parent_code_salt = ''
         ORDER BY COALESCE(created_at, 0) ASC, id ASC`,
      )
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

  // POST /api/students (enforces trimmed unique student names)
  if (path === '/api/students' && method === 'POST') {
    const body = await readJsonBody<{ names?: unknown }>(request);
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
      .prepare('SELECT name FROM students')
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
             name, code_version, parent_enabled, failed_attempts, lock_until, created_at
           ) VALUES (?, 1, 1, 0, NULL, ?)`,
        )
        .bind(name, now + idx),
    );

    const results = await db.batch(statements);
    const created = uniqueNewNames.map((name, idx) => ({
      id: String(results[idx]?.meta?.last_row_id ?? idx + 1),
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

    if (method === 'PATCH') {
      const body = await readJsonBody<{ name?: unknown }>(request);
      const name =
        typeof body?.name === 'string'
          ? body.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : '';
      if (!name) {
        return jsonResponse({ error: '学生姓名不能为空' }, 400);
      }

      const duplicate = await db
        .prepare('SELECT id FROM students WHERE TRIM(name) = ? AND id != ?')
        .bind(name, studentId)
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
      await db.batch([
        db.prepare('DELETE FROM scores WHERE student_id = ?').bind(studentId),
        db.prepare('DELETE FROM students WHERE id = ?').bind(studentId),
      ]);
      return jsonResponse({ ok: true });
    }
  }

  // POST /api/quizzes
  if (path === '/api/quizzes' && method === 'POST') {
    const body = await readJsonBody<{
      title?: unknown;
      date?: unknown;
      maxScore?: unknown;
      scores?: unknown;
    }>(request);
    if (!body) return jsonResponse({ error: '请求体无效' }, 400);

    const parsed = sanitizeQuizPayload(body);
    if ('error' in parsed) {
      return jsonResponse({ error: parsed.error }, 400);
    }

    const now = Date.now();
    const insertRes = await db
      .prepare(
        'INSERT INTO quizzes (title, quiz_date, max_score, created_at) VALUES (?, ?, ?, ?)',
      )
      .bind(parsed.title, parsed.date, parsed.maxScore, now)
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

    return jsonResponse({ ok: true, id: String(quizId) }, 201);
  }

  // PATCH /api/quizzes/:id/score (NULL represents absent)
  const scoreMatch = path.match(/^\/api\/quizzes\/(\d{1,18})\/score$/);
  if (scoreMatch && method === 'PATCH') {
    const quizId = parsePositiveIntId(scoreMatch[1]);
    if (quizId === null) {
      return jsonResponse({ error: '无效的小测 ID' }, 400);
    }

    const body = await readJsonBody<{ studentId?: unknown; score?: unknown }>(request);
    const studentId =
      typeof body?.studentId === 'string'
        ? parsePositiveIntId(body.studentId.trim())
        : null;
    if (studentId === null) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const quizRow = await db
      .prepare('SELECT max_score FROM quizzes WHERE id = ?')
      .bind(quizId)
      .first<{ max_score: number }>();

    if (!quizRow) {
      return jsonResponse({ error: '小测不存在' }, 404);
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

  // PUT or DELETE /api/quizzes/:id
  const quizMatch = path.match(/^\/api\/quizzes\/(\d{1,18})$/);
  if (quizMatch) {
    const quizId = parsePositiveIntId(quizMatch[1]);
    if (quizId === null) {
      return jsonResponse({ error: '无效的小测 ID' }, 400);
    }

    if (method === 'PUT') {
      const body = await readJsonBody<{
        title?: unknown;
        date?: unknown;
        maxScore?: unknown;
        scores?: unknown;
      }>(request);
      if (!body) return jsonResponse({ error: '请求体无效' }, 400);

      const parsed = sanitizeQuizPayload(body);
      if ('error' in parsed) {
        return jsonResponse({ error: parsed.error }, 400);
      }

      const now = Date.now();
      const statements: D1PreparedStatement[] = [
        db
          .prepare('UPDATE quizzes SET title = ?, quiz_date = ?, max_score = ? WHERE id = ?')
          .bind(parsed.title, parsed.date, parsed.maxScore, quizId),
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
      ];

      for (const [sidStr, score] of Object.entries(parsed.scores)) {
        statements.push(
          db
            .prepare(
              'INSERT INTO scores (student_id, quiz_id, score, updated_at) VALUES (?, ?, ?, ?)',
            )
            .bind(Number(sidStr), quizId, score, now),
        );
      }

      await db.batch(statements);
      return jsonResponse({ ok: true });
    }

    if (method === 'DELETE') {
      await db.batch([
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
        db.prepare('DELETE FROM quizzes WHERE id = ?').bind(quizId),
      ]);
      return jsonResponse({ ok: true });
    }
  }

  return jsonResponse({ error: '未找到接口路径' }, 404);
}
