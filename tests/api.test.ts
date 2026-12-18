import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionToken,
  onRequest,
  verifySessionToken,
  type D1Database,
  type D1PreparedStatement,
  type D1Result,
  type Env,
} from '../functions/api/[[route]]';

interface MemoryTables {
  students: Array<{
    id: string;
    name: string;
    is_sample: number;
    created_at: number;
    updated_at: number;
  }>;
  quizzes: Array<{
    id: string;
    title: string;
    date: string;
    max_score: number;
    is_sample: number;
    created_at: number;
    updated_at: number;
  }>;
  scores: Array<{
    quiz_id: string;
    student_id: string;
    score: number;
    updated_at: number;
  }>;
}

function createMockD1(): { db: D1Database; schemaStatements: string[]; tables: MemoryTables } {
  const schemaStatements: string[] = [];
  const tables: MemoryTables = { students: [], quizzes: [], scores: [] };

  function makeStmt(sql: string, params: unknown[] = []): D1PreparedStatement {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    const exec = async (): Promise<D1Result> => {
      if (normalized.startsWith('CREATE TABLE IF NOT EXISTS')) {
        schemaStatements.push(normalized);
        return { success: true, results: [] };
      }

      if (normalized.startsWith('SELECT id, name, is_sample, created_at, updated_at FROM students')) {
        return {
          success: true,
          results: [...tables.students].sort((a, b) => a.created_at - b.created_at),
        };
      }

      if (normalized.startsWith('SELECT id, title, date, max_score, is_sample, created_at, updated_at FROM quizzes')) {
        return {
          success: true,
          results: [...tables.quizzes].sort((a, b) => {
            const cmp = a.date.localeCompare(b.date);
            return cmp !== 0 ? cmp : a.created_at - b.created_at;
          }),
        };
      }

      if (normalized === 'SELECT quiz_id, student_id, score FROM scores') {
        return { success: true, results: [...tables.scores] };
      }

      if (normalized.startsWith('SELECT max_score FROM quizzes WHERE id = ?')) {
        const quiz = tables.quizzes.find((q) => q.id === params[0]);
        return { success: true, results: quiz ? [{ max_score: quiz.max_score }] : [] };
      }

      if (normalized.startsWith('INSERT INTO students')) {
        const [id, name, createdAt, updatedAt] = params as [string, string, number, number];
        const existingIdx = tables.students.findIndex((s) => s.id === id);
        const isSample = normalized.includes('is_sample, created_at, updated_at) VALUES (?, ?, 1,') ? 1 : 0;
        const row = { id, name, is_sample: isSample, created_at: createdAt, updated_at: updatedAt };
        if (existingIdx >= 0) tables.students[existingIdx] = row;
        else tables.students.push(row);
        return { success: true, results: [] };
      }

      if (normalized.startsWith('UPDATE students SET name = ?')) {
        const [name, updatedAt, id] = params as [string, number, string];
        const row = tables.students.find((s) => s.id === id);
        if (row) {
          row.name = name;
          row.updated_at = updatedAt;
        }
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM scores WHERE student_id = ?') {
        tables.scores = tables.scores.filter((s) => s.student_id !== params[0]);
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM students WHERE id = ?') {
        tables.students = tables.students.filter((s) => s.id !== params[0]);
        return { success: true, results: [] };
      }

      if (normalized.startsWith('INSERT INTO quizzes')) {
        const [id, title, date, maxScore, createdAt, updatedAt] = params as [
          string,
          string,
          string,
          number,
          number,
          number,
        ];
        const isSample = normalized.includes('is_sample, created_at, updated_at) VALUES (?, ?, ?, ?, 1,') ? 1 : 0;
        const existingIdx = tables.quizzes.findIndex((q) => q.id === id);
        const row = {
          id,
          title,
          date,
          max_score: maxScore,
          is_sample: isSample,
          created_at: createdAt,
          updated_at: updatedAt,
        };
        if (existingIdx >= 0) tables.quizzes[existingIdx] = row;
        else tables.quizzes.push(row);
        return { success: true, results: [] };
      }

      if (normalized.startsWith('UPDATE quizzes SET title = ?')) {
        const [title, date, maxScore, updatedAt, id] = params as [string, string, number, number, string];
        const row = tables.quizzes.find((q) => q.id === id);
        if (row) {
          row.title = title;
          row.date = date;
          row.max_score = maxScore;
          row.updated_at = updatedAt;
        }
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM scores WHERE quiz_id = ?') {
        tables.scores = tables.scores.filter((s) => s.quiz_id !== params[0]);
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM quizzes WHERE id = ?') {
        tables.quizzes = tables.quizzes.filter((q) => q.id !== params[0]);
        return { success: true, results: [] };
      }

      if (normalized.startsWith('INSERT INTO scores')) {
        const [quizId, studentId, score, updatedAt] = params as [string, string, number, number];
        const idx = tables.scores.findIndex(
          (s) => s.quiz_id === quizId && s.student_id === studentId,
        );
        const row = { quiz_id: quizId, student_id: studentId, score, updated_at: updatedAt };
        if (idx >= 0) tables.scores[idx] = row;
        else tables.scores.push(row);
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM scores') {
        tables.scores = [];
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM quizzes') {
        tables.quizzes = [];
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM students') {
        tables.students = [];
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM scores WHERE quiz_id = ? AND student_id = ?') {
        tables.scores = tables.scores.filter(
          (s) => !(s.quiz_id === params[0] && s.student_id === params[1]),
        );
        return { success: true, results: [] };
      }

      if (normalized.startsWith('DELETE FROM scores WHERE student_id IN')) {
        const sampleStuIds = new Set(tables.students.filter((s) => s.is_sample === 1).map((s) => s.id));
        const sampleQuizIds = new Set(tables.quizzes.filter((q) => q.is_sample === 1).map((q) => q.id));
        tables.scores = tables.scores.filter(
          (s) => !sampleStuIds.has(s.student_id) && !sampleQuizIds.has(s.quiz_id),
        );
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM students WHERE is_sample = 1') {
        tables.students = tables.students.filter((s) => s.is_sample !== 1);
        return { success: true, results: [] };
      }

      if (normalized === 'DELETE FROM quizzes WHERE is_sample = 1') {
        tables.quizzes = tables.quizzes.filter((q) => q.is_sample !== 1);
        return { success: true, results: [] };
      }

      throw new Error(`Unexpected SQL in mock D1: ${normalized}`);
    };

    return {
      bind: (...nextParams: unknown[]) => makeStmt(sql, nextParams),
      all: <T = Record<string, unknown>>() => exec() as Promise<D1Result<T>>,
      run: <T = Record<string, unknown>>() => exec() as Promise<D1Result<T>>,
      first: async <T = Record<string, unknown>>() => {
        const res = await exec();
        return (res.results?.[0] as T) ?? null;
      },
    };
  }

  const db: D1Database = {
    prepare: (query: string) => makeStmt(query),
    batch: async <T = Record<string, unknown>>(stmts: D1PreparedStatement[]) => {
      const results: D1Result<T>[] = [];
      for (const s of stmts) {
        results.push(await s.all<T>());
      }
      return results;
    },
  };

  return { db, schemaStatements, tables };
}

test('HMAC-SHA256 token creation and verification validates signature and expiry', async () => {
  const env: Env = { ACCESS_PASSWORD: 'test-secret-password' };
  const now = 1_700_000_000_000;
  const token = await createSessionToken(env, now);

  assert.equal(await verifySessionToken(token, env, now + 1000), true);
  assert.equal(await verifySessionToken(`${token}x`, env, now + 1000), false);
  assert.equal(await verifySessionToken(token, { ACCESS_PASSWORD: 'wrong' }, now + 1000), false);
  assert.equal(await verifySessionToken(token, env, now + 8 * 24 * 60 * 60 * 1000), false);
});

test('API health, password login cookie auth, D1 auto-schema, and CRUD flow work end-to-end', async () => {
  const { db, schemaStatements, tables } = createMockD1();
  const env: Env = { DB: db, ACCESS_PASSWORD: 'class-password-2026' };

  // 1. Health endpoint
  const healthRes = await onRequest({
    request: new Request('https://example.pages.dev/api/health'),
    env,
  });
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; passwordConfigured: boolean };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.passwordConfigured, true);

  // 2. Unauthenticated gradebook request rejected with 401
  const unauthRes = await onRequest({
    request: new Request('https://example.pages.dev/api/gradebook'),
    env,
  });
  assert.equal(unauthRes.status, 401);

  // 3. Wrong password returns 401
  const badLoginRes = await onRequest({
    request: new Request('https://example.pages.dev/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'wrong-password' }),
    }),
    env,
  });
  assert.equal(badLoginRes.status, 401);

  // 4. Correct password sets HttpOnly Secure SameSite=Lax cookie
  const loginRes = await onRequest({
    request: new Request('https://example.pages.dev/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'class-password-2026' }),
    }),
    env,
  });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /jianji_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/);
  const cookiePair = setCookie.split(';')[0];

  // 5. Create students via POST /api/students -> auto-creates 3 tables
  const createStuRes = await onRequest({
    request: new Request('https://example.pages.dev/api/students', {
      method: 'POST',
      headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
      body: JSON.stringify({ names: ['林思雨', '张子涵'] }),
    }),
    env,
  });
  assert.equal(createStuRes.status, 201);
  const createStuJson = (await createStuRes.json()) as {
    ok: boolean;
    created: Array<{ id: string; name: string }>;
  };
  assert.equal(schemaStatements.length >= 3, true);
  assert.equal(createStuJson.created.length, 2);
  const [stu1, stu2] = createStuJson.created;

  // 6. Create quiz via POST /api/quizzes (stu2 absent)
  const createQuizRes = await onRequest({
    request: new Request('https://example.pages.dev/api/quizzes', {
      method: 'POST',
      headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: '第1次随堂测验',
        date: '2026-10-12',
        maxScore: 50,
        scores: { [stu1.id]: 44 },
      }),
    }),
    env,
  });
  assert.equal(createQuizRes.status, 201);
  const createQuizJson = (await createQuizRes.json()) as { ok: boolean; id: string };

  // 7. Read gradebook with cookie
  const gbRes = await onRequest({
    request: new Request('https://example.pages.dev/api/gradebook', {
      headers: { Cookie: cookiePair },
    }),
    env,
  });
  assert.equal(gbRes.status, 200);
  const gbJson = (await gbRes.json()) as {
    students: Array<{ id: string }>;
    quizzes: Array<{ id: string; scores: Record<string, number> }>;
  };
  assert.equal(gbJson.students.length, 2);
  assert.equal(gbJson.quizzes.length, 1);
  assert.equal(gbJson.quizzes[0].scores[stu1.id], 44);
  assert.equal(gbJson.quizzes[0].scores[stu2.id], undefined);

  // 8. Inline score update & delete quiz
  const updateScoreRes = await onRequest({
    request: new Request(`https://example.pages.dev/api/quizzes/${createQuizJson.id}/score`, {
      method: 'PATCH',
      headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentId: stu2.id, score: 45 }),
    }),
    env,
  });
  assert.equal(updateScoreRes.status, 200);
  assert.equal(
    tables.scores.find((s) => s.quiz_id === createQuizJson.id && s.student_id === stu2.id)?.score,
    45,
  );

  const deleteQuizRes = await onRequest({
    request: new Request(`https://example.pages.dev/api/quizzes/${createQuizJson.id}`, {
      method: 'DELETE',
      headers: { Cookie: cookiePair },
    }),
    env,
  });
  assert.equal(deleteQuizRes.status, 200);
  assert.equal(tables.quizzes.length, 0);
  assert.equal(tables.scores.length, 0);

  // 9. Restore snapshot via POST /api/gradebook/restore (undo support)
  const restoreRes = await onRequest({
    request: new Request('https://example.pages.dev/api/gradebook/restore', {
      method: 'POST',
      headers: { Cookie: cookiePair, 'Content-Type': 'application/json' },
      body: JSON.stringify(gbJson),
    }),
    env,
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(tables.students.length, 2);
  assert.equal(tables.quizzes.length, 1);
  assert.equal(tables.scores.length, 1);
  assert.equal(tables.scores[0].score, 44);
});
