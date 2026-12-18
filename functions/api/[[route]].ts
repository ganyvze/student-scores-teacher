export interface D1Result<T = Record<string, unknown>> {
  results?: T[];
  success: boolean;
  meta?: Record<string, unknown>;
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

const SESSION_COOKIE_NAME = 'jianji_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const STUDENT_NAME_MAX_LENGTH = 40;
const QUIZ_TITLE_MAX_LENGTH = 60;
const QUIZ_MAX_SCORE_LIMIT = 1000;
const QUIZ_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value);
    }
  }
  return new Response(JSON.stringify(data), { status, headers });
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

export async function ensureSchema(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(
      `CREATE TABLE IF NOT EXISTS students (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS quizzes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        date TEXT NOT NULL,
        max_score REAL NOT NULL,
        is_sample INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )`,
    ),
    db.prepare(
      `CREATE TABLE IF NOT EXISTS scores (
        quiz_id TEXT NOT NULL,
        student_id TEXT NOT NULL,
        score REAL NOT NULL,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (quiz_id, student_id),
        FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
        FOREIGN KEY (student_id) REFERENCES students(id) ON DELETE CASCADE
      )`,
    ),
  ]);
}

function roundToOneDecimal(val: number): number {
  return Math.round(val * 10) / 10;
}

function generateId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${toBase64Url(bytes)}`;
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
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH) : '';
  const date = typeof raw.date === 'string' ? raw.date.trim() : '';
  const maxScoreRaw = Number(raw.maxScore);

  if (!title) {
    return { error: '请填写小测名称' } as const;
  }
  if (!QUIZ_DATE_REGEX.test(date)) {
    return { error: '日期格式无效，需为 YYYY-MM-DD' } as const;
  }
  if (!Number.isFinite(maxScoreRaw) || maxScoreRaw <= 0 || maxScoreRaw > QUIZ_MAX_SCORE_LIMIT) {
    return { error: `满分需在 1 至 ${QUIZ_MAX_SCORE_LIMIT} 之间` } as const;
  }
  const maxScore = roundToOneDecimal(maxScoreRaw);
  const cleanScores: Record<string, number> = {};

  if (raw.scores && typeof raw.scores === 'object' && !Array.isArray(raw.scores)) {
    for (const [sid, val] of Object.entries(raw.scores as Record<string, unknown>)) {
      if (!VALID_ID_REGEX.test(sid)) continue;
      if (typeof val === 'number' && Number.isFinite(val)) {
        if (val < 0 || val > maxScore) {
          return { error: `学生分数需在 0 至 ${maxScore} 之间` } as const;
        }
        cleanScores[sid] = roundToOneDecimal(val);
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

  // 3. Login with ACCESS_PASSWORD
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
    const matches = await timingSafeEqualStrings(inputPassword, configuredPassword);
    if (!matches) {
      return jsonResponse({ error: '访问密码不正确，请重试' }, 401);
    }

    const token = await createSessionToken(env);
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

  // GET /api/gradebook
  if (path === '/api/gradebook' && method === 'GET') {
    const [studentsRes, quizzesRes, scoresRes] = await Promise.all([
      db
        .prepare('SELECT id, name, is_sample, created_at, updated_at FROM students ORDER BY created_at ASC')
        .all<{ id: string; name: string; is_sample: number; created_at: number; updated_at: number }>(),
      db
        .prepare('SELECT id, title, date, max_score, is_sample, created_at, updated_at FROM quizzes ORDER BY date ASC, created_at ASC')
        .all<{ id: string; title: string; date: string; max_score: number; is_sample: number; created_at: number; updated_at: number }>(),
      db
        .prepare('SELECT quiz_id, student_id, score FROM scores')
        .all<{ quiz_id: string; student_id: string; score: number }>(),
    ]);

    const scoreMapByQuiz = new Map<string, Record<string, number>>();
    for (const row of scoresRes.results ?? []) {
      let bucket = scoreMapByQuiz.get(row.quiz_id);
      if (!bucket) {
        bucket = {};
        scoreMapByQuiz.set(row.quiz_id, bucket);
      }
      bucket[row.student_id] = Number(row.score);
    }

    const students = (studentsRes.results ?? []).map((row) => ({
      id: row.id,
      ownerId: 'd1',
      name: row.name,
      isSample: Boolean(row.is_sample),
      createdAtMs: Number(row.created_at),
      updatedAtMs: Number(row.updated_at),
    }));

    const quizzes = (quizzesRes.results ?? []).map((row) => ({
      id: row.id,
      ownerId: 'd1',
      title: row.title,
      date: row.date,
      maxScore: Number(row.max_score),
      scores: scoreMapByQuiz.get(row.id) ?? {},
      isSample: Boolean(row.is_sample),
      createdAtMs: Number(row.created_at),
      updatedAtMs: Number(row.updated_at),
    }));

    return jsonResponse({ students, quizzes });
  }

  // POST /api/gradebook/restore
  if (path === '/api/gradebook/restore' && method === 'POST') {
    const body = await readJsonBody<{
      students?: unknown;
      quizzes?: unknown;
    }>(request);

    if (!body || !Array.isArray(body.students) || !Array.isArray(body.quizzes)) {
      return jsonResponse({ error: '恢复数据格式无效' }, 400);
    }

    const now = Date.now();
    const cleanStudents: Array<{
      id: string;
      name: string;
      createdAtMs: number;
      updatedAtMs: number;
    }> = [];
    const validStudentIds = new Set<string>();

    for (const item of body.students.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      const name =
        typeof raw.name === 'string'
          ? raw.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH)
          : '';
      if (!VALID_ID_REGEX.test(id) || !name || validStudentIds.has(id)) {
        return jsonResponse({ error: '学生恢复数据无效' }, 400);
      }
      validStudentIds.add(id);
      const createdAtMs =
        typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
          ? raw.createdAtMs
          : now;
      const updatedAtMs =
        typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
          ? raw.updatedAtMs
          : now;
      cleanStudents.push({ id, name, createdAtMs, updatedAtMs });
    }

    const cleanQuizzes: Array<{
      id: string;
      title: string;
      date: string;
      maxScore: number;
      scores: Record<string, number>;
      createdAtMs: number;
      updatedAtMs: number;
    }> = [];
    const seenQuizIds = new Set<string>();

    for (const item of body.quizzes.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const raw = item as Record<string, unknown>;
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      if (!VALID_ID_REGEX.test(id) || seenQuizIds.has(id)) {
        return jsonResponse({ error: '小测恢复数据无效' }, 400);
      }
      const parsed = sanitizeQuizPayload(raw);
      if ('error' in parsed) {
        return jsonResponse({ error: parsed.error }, 400);
      }
      seenQuizIds.add(id);
      const createdAtMs =
        typeof raw.createdAtMs === 'number' && Number.isFinite(raw.createdAtMs)
          ? raw.createdAtMs
          : now;
      const updatedAtMs =
        typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs)
          ? raw.updatedAtMs
          : now;
      cleanQuizzes.push({
        id,
        title: parsed.title,
        date: parsed.date,
        maxScore: parsed.maxScore,
        scores: parsed.scores,
        createdAtMs,
        updatedAtMs,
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
            'INSERT INTO students (id, name, is_sample, created_at, updated_at) VALUES (?, ?, 0, ?, ?)',
          )
          .bind(s.id, s.name, s.createdAtMs, s.updatedAtMs),
      );
    }

    for (const q of cleanQuizzes) {
      statements.push(
        db
          .prepare(
            'INSERT INTO quizzes (id, title, date, max_score, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
          )
          .bind(q.id, q.title, q.date, q.maxScore, q.createdAtMs, q.updatedAtMs),
      );
      for (const [studentId, score] of Object.entries(q.scores)) {
        if (!validStudentIds.has(studentId)) continue;
        statements.push(
          db
            .prepare('INSERT INTO scores (quiz_id, student_id, score, updated_at) VALUES (?, ?, ?, ?)')
            .bind(q.id, studentId, score, q.updatedAtMs),
        );
      }
    }

    await db.batch(statements);
    return jsonResponse({ ok: true });
  }

  // POST /api/students
  if (path === '/api/students' && method === 'POST') {
    const body = await readJsonBody<{ names?: unknown }>(request);
    const rawNames = Array.isArray(body?.names) ? body.names : [];
    const cleanNames = rawNames
      .filter((n): n is string => typeof n === 'string')
      .map((n) => n.trim().slice(0, STUDENT_NAME_MAX_LENGTH))
      .filter((n) => n.length > 0)
      .slice(0, 200);

    if (cleanNames.length === 0) {
      return jsonResponse({ error: '请提供至少一位有效学生姓名' }, 400);
    }

    const now = Date.now();
    const statements: D1PreparedStatement[] = [];
    const created: Array<{ id: string; name: string }> = [];

    cleanNames.forEach((name, idx) => {
      const id = generateId('stu');
      const ts = now + idx;
      created.push({ id, name });
      statements.push(
        db
          .prepare('INSERT INTO students (id, name, is_sample, created_at, updated_at) VALUES (?, ?, 0, ?, ?)')
          .bind(id, name, ts, ts),
      );
    });

    await db.batch(statements);
    return jsonResponse({ ok: true, created }, 201);
  }

  // PATCH or DELETE /api/students/:id
  const studentMatch = path.match(/^\/api\/students\/([a-zA-Z0-9_-]{1,128})$/);
  if (studentMatch) {
    const studentId = studentMatch[1];
    if (method === 'PATCH') {
      const body = await readJsonBody<{ name?: unknown }>(request);
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, STUDENT_NAME_MAX_LENGTH) : '';
      if (!name) {
        return jsonResponse({ error: '学生姓名不能为空' }, 400);
      }
      await db
        .prepare('UPDATE students SET name = ?, updated_at = ? WHERE id = ?')
        .bind(name, Date.now(), studentId)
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

    const id = generateId('quiz');
    const now = Date.now();
    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          'INSERT INTO quizzes (id, title, date, max_score, is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)',
        )
        .bind(id, parsed.title, parsed.date, parsed.maxScore, now, now),
    ];

    for (const [studentId, score] of Object.entries(parsed.scores)) {
      statements.push(
        db
          .prepare('INSERT INTO scores (quiz_id, student_id, score, updated_at) VALUES (?, ?, ?, ?)')
          .bind(id, studentId, score, now),
      );
    }

    await db.batch(statements);
    return jsonResponse({ ok: true, id }, 201);
  }

  // PATCH /api/quizzes/:id/score
  const scoreMatch = path.match(/^\/api\/quizzes\/([a-zA-Z0-9_-]{1,128})\/score$/);
  if (scoreMatch && method === 'PATCH') {
    const quizId = scoreMatch[1];
    const body = await readJsonBody<{ studentId?: unknown; score?: unknown }>(request);
    const studentId = typeof body?.studentId === 'string' ? body.studentId.trim() : '';
    if (!VALID_ID_REGEX.test(studentId)) {
      return jsonResponse({ error: '无效的学生 ID' }, 400);
    }

    const quizRow = await db
      .prepare('SELECT max_score FROM quizzes WHERE id = ?')
      .bind(quizId)
      .first<{ max_score: number }>();

    if (!quizRow) {
      return jsonResponse({ error: '小测不存在' }, 404);
    }

    if (body?.score === null) {
      await db
        .prepare('DELETE FROM scores WHERE quiz_id = ? AND student_id = ?')
        .bind(quizId, studentId)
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
        `INSERT INTO scores (quiz_id, student_id, score, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(quiz_id, student_id)
         DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
      )
      .bind(quizId, studentId, cleanScore, Date.now())
      .run();

    return jsonResponse({ ok: true });
  }

  // PUT or DELETE /api/quizzes/:id
  const quizMatch = path.match(/^\/api\/quizzes\/([a-zA-Z0-9_-]{1,128})$/);
  if (quizMatch) {
    const quizId = quizMatch[1];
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
          .prepare('UPDATE quizzes SET title = ?, date = ?, max_score = ?, updated_at = ? WHERE id = ?')
          .bind(parsed.title, parsed.date, parsed.maxScore, now, quizId),
        db.prepare('DELETE FROM scores WHERE quiz_id = ?').bind(quizId),
      ];

      for (const [studentId, score] of Object.entries(parsed.scores)) {
        statements.push(
          db
            .prepare('INSERT INTO scores (quiz_id, student_id, score, updated_at) VALUES (?, ?, ?, ?)')
            .bind(quizId, studentId, score, now),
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
