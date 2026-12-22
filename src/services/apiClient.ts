import type {
  AiAction,
  AiApplyResponse,
  AiConversationHistoryItem,
  AiProposalResponse,
  AiThinkingLevel,
  GradeClass,
  Quiz,
  Student,
} from '../types/gradebook';

export interface HealthCheckResult {
  backendAvailable: boolean;
  passwordConfigured: boolean;
  dbBound: boolean;
}

export interface SessionStatus {
  authenticated: boolean;
  passwordConfigured: boolean;
}

export class ApiError extends Error {
  public status: number;
  public noRetry: boolean;

  constructor(message: string, status: number, noRetry = false) {
    super(message);
    this.status = status;
    this.noRetry = noRetry;
  }
}

function withClassIdQuery(path: string, classId?: string | null): string {
  const trimmed = typeof classId === 'string' ? classId.trim() : '';
  if (!trimmed) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}classId=${encodeURIComponent(trimmed)}`;
}

async function parseJsonSafe<T>(response: Response): Promise<T | null> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('X-Requested-With', 'fetch');

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: 'same-origin',
  });

  const data = await parseJsonSafe<T & { error?: string }>(response);
  if (!response.ok) {
    const message = data?.error || `请求失败（${response.status}）`;
    throw new ApiError(message, response.status);
  }
  if (!data) {
    throw new ApiError('服务器返回格式异常', response.status);
  }
  return data;
}

export async function checkBackendHealth(): Promise<HealthCheckResult> {
  try {
    const response = await fetch('/api/health', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) {
      return { backendAvailable: false, passwordConfigured: false, dbBound: false };
    }
    const data = await parseJsonSafe<{
      ok?: boolean;
      mode?: string;
      passwordConfigured?: boolean;
      dbBound?: boolean;
    }>(response);
    if (!data || data.ok !== true) {
      return { backendAvailable: false, passwordConfigured: false, dbBound: false };
    }
    return {
      backendAvailable: true,
      passwordConfigured: Boolean(data.passwordConfigured),
      dbBound: Boolean(data.dbBound),
    };
  } catch {
    return { backendAvailable: false, passwordConfigured: false, dbBound: false };
  }
}

export async function fetchSessionStatus(): Promise<SessionStatus> {
  return apiRequest<SessionStatus>('/api/auth/session', { method: 'GET' });
}

export async function loginWithPassword(password: string): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function logoutSession(): Promise<void> {
  await apiRequest<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function fetchClassesApi(): Promise<{
  ok: boolean;
  classes: GradeClass[];
}> {
  return apiRequest<{ ok: boolean; classes: GradeClass[] }>('/api/classes', {
    method: 'GET',
  });
}

export async function createClassApi(name: string): Promise<{
  ok: boolean;
  classItem: GradeClass;
}> {
  return apiRequest<{ ok: boolean; classItem: GradeClass }>('/api/classes', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export async function copyClassApi(
  classId: string,
  name?: string,
): Promise<{
  ok: boolean;
  classItem: GradeClass;
}> {
  return apiRequest<{ ok: boolean; classItem: GradeClass }>(
    `/api/classes/${encodeURIComponent(classId)}/copy`,
    {
      method: 'POST',
      body: JSON.stringify(name ? { name } : {}),
    },
  );
}

export async function renameClassApi(
  classId: string,
  name: string,
): Promise<{
  ok: boolean;
  classItem: GradeClass;
}> {
  return apiRequest<{ ok: boolean; classItem: GradeClass }>(
    `/api/classes/${encodeURIComponent(classId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    },
  );
}

export async function deleteClassApi(classId: string): Promise<{
  ok: boolean;
  deletedClassId: string;
  nextClassId: string | null;
  classes: GradeClass[];
}> {
  return apiRequest<{
    ok: boolean;
    deletedClassId: string;
    nextClassId: string | null;
    classes: GradeClass[];
  }>(`/api/classes/${encodeURIComponent(classId)}`, {
    method: 'DELETE',
  });
}

export async function fetchGradebook(classId?: string | null): Promise<{
  classId: string;
  classes: GradeClass[];
  students: Student[];
  quizzes: Quiz[];
}> {
  return apiRequest<{
    classId: string;
    classes: GradeClass[];
    students: Student[];
    quizzes: Quiz[];
  }>(withClassIdQuery('/api/gradebook', classId), {
    method: 'GET',
  });
}

export async function createStudentsApi(
  names: string[],
  classId?: string | null,
): Promise<void> {
  await apiRequest('/api/students', {
    method: 'POST',
    body: JSON.stringify({ classId, names }),
  });
}

export async function renameStudentApi(
  studentId: string,
  name: string,
  classId?: string | null,
): Promise<void> {
  await apiRequest(`/api/students/${encodeURIComponent(studentId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ classId, name }),
  });
}

export async function deleteStudentApi(
  studentId: string,
  classId?: string | null,
): Promise<void> {
  await apiRequest(
    withClassIdQuery(`/api/students/${encodeURIComponent(studentId)}`, classId),
    {
      method: 'DELETE',
    },
  );
}

export async function createQuizApi(input: {
  classId?: string | null;
  title: string;
  date: string;
  maxScore: number;
  scores: Record<string, number>;
}): Promise<void> {
  await apiRequest('/api/quizzes', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateQuizApi(
  quizId: string,
  input: {
    classId?: string | null;
    title: string;
    date: string;
    maxScore: number;
    scores: Record<string, number>;
  },
): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}`, {
    method: 'PUT',
    body: JSON.stringify(input),
  });
}

export async function updateQuizCellScoreApi(
  quizId: string,
  studentId: string,
  score: number | null,
  classId?: string | null,
): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}/score`, {
    method: 'PATCH',
    body: JSON.stringify({ classId, studentId, score }),
  });
}

export async function updateQuizCellColorApi(
  quizId: string,
  studentId: string,
  color: string | null,
  classId?: string | null,
): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}/cell-color`, {
    method: 'PATCH',
    body: JSON.stringify({ classId, studentId, color }),
  });
}

export async function deleteQuizApi(
  quizId: string,
  classId?: string | null,
): Promise<void> {
  await apiRequest(
    withClassIdQuery(`/api/quizzes/${encodeURIComponent(quizId)}`, classId),
    {
      method: 'DELETE',
    },
  );
}

export async function restoreGradebookApi(snapshot: {
  classId?: string | null;
  students: Student[];
  quizzes: Quiz[];
}): Promise<void> {
  await apiRequest('/api/gradebook/restore', {
    method: 'POST',
    body: JSON.stringify(snapshot),
  });
}

export async function generateParentCodeApi(studentId: string): Promise<{
  studentId: string;
  name: string;
  code: string;
  qrUrl?: string;
  parentAppUrl?: string;
  codeVersion: number;
  hasParentCode: boolean;
  hasQrToken?: boolean;
  parentEnabled: boolean;
}> {
  return apiRequest(`/api/students/${encodeURIComponent(studentId)}/parent-code`, {
    method: 'POST',
  });
}

export async function batchGenerateParentCodesApi(classId?: string | null): Promise<{
  items: Array<{
    studentId: string;
    name: string;
    code: string;
    codeVersion: number;
    qrUrl?: string;
  }>;
}> {
  return apiRequest('/api/students/parent-codes/batch', {
    method: 'POST',
    body: JSON.stringify(classId ? { classId } : {}),
  });
}

export async function toggleParentAccessApi(
  studentId: string,
  enabled: boolean,
): Promise<{ studentId: string; parentEnabled: boolean }> {
  return apiRequest(`/api/students/${encodeURIComponent(studentId)}/parent-status`, {
    method: 'PATCH',
    body: JSON.stringify({ enabled }),
  });
}

export async function fetchStudentQrCodeApi(studentId: string): Promise<{
  ok: boolean;
  studentId: string;
  name: string;
  qrUrl?: string;
  parentAppUrl: string;
  hasParentCode?: boolean;
  parentEnabled?: boolean;
  codeVersion?: number;
  decryptFailed?: boolean;
  error?: string;
}> {
  return apiRequest(`/api/students/${encodeURIComponent(studentId)}/qr-code`, {
    method: 'GET',
  });
}

export async function fetchBatchQrCodesApi(classId?: string | null): Promise<{
  ok: boolean;
  parentAppUrl: string;
  items: Array<{ studentId: string; name: string; qrUrl: string }>;
  decryptFailedStudents: Array<{ studentId: string; name: string }>;
}> {
  return apiRequest(withClassIdQuery('/api/students/qr-codes/batch', classId), {
    method: 'GET',
  });
}

export async function fetchParentAppUrlApi(): Promise<{ ok: boolean; parentAppUrl: string }> {
  return apiRequest('/api/settings/parent-url', { method: 'GET' });
}

export interface AiStreamCallbacks {
  onReasoningDelta?: (delta: string) => void;
  onReasoningReset?: () => void;
  onThinkingDone?: (durationMs: number) => void;
}

export async function proposeAiEditsStreamApi(
  input: {
    classId?: string | null;
    prompt: string;
    images: Array<{ mimeType: string; base64Data: string }>;
    thinkingLevel: AiThinkingLevel;
    history?: AiConversationHistoryItem[];
  },
  callbacks: AiStreamCallbacks = {},
): Promise<AiProposalResponse> {
  const response = await fetch('/api/ai/propose-edits', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
      'X-Requested-With': 'fetch',
    },
    credentials: 'same-origin',
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    const data = await parseJsonSafe<{ error?: string }>(response);
    throw new ApiError(data?.error || `请求失败（${response.status}）`, response.status);
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    const data = await parseJsonSafe<AiProposalResponse & { error?: string }>(response);
    if (!data || !data.ok) {
      throw new ApiError(data?.error || '服务器返回格式异常', response.status);
    }
    return data;
  }

  if (!response.body) {
    throw new ApiError('服务器未返回流式数据', 502);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finalResult: AiProposalResponse | null = null;

  const processEventBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n').trim();
    if (!rawData || rawData === '[DONE]') return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === 'reasoning') {
      const delta = typeof payload.delta === 'string' ? payload.delta : '';
      if (delta) callbacks.onReasoningDelta?.(delta);
    } else if (eventName === 'reasoning_reset') {
      callbacks.onReasoningReset?.();
    } else if (eventName === 'thinking_done') {
      const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 0;
      callbacks.onThinkingDone?.(durationMs);
    } else if (eventName === 'error') {
      const msg =
        typeof payload.error === 'string' && payload.error.trim()
          ? payload.error.trim()
          : 'AI 服务返回错误，请重试';
      const status = typeof payload.status === 'number' ? payload.status : 502;
      const noRetry = payload.noRetry === true;
      throw new ApiError(msg, status, noRetry);
    } else if (eventName === 'result') {
      finalResult = payload as unknown as AiProposalResponse;
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';
      for (const block of parts) {
        if (block.trim()) processEventBlock(block);
      }
    }
    const tail = buffer + decoder.decode();
    if (tail.trim()) {
      processEventBlock(tail);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore already released stream reader
    }
  }

  if (!finalResult) {
    throw new ApiError('AI 响应意外中断，请重试', 502);
  }
  return finalResult;
}

export async function applyAiEditsApi(
  actions: AiAction[],
  classId?: string | null,
): Promise<AiApplyResponse> {
  return apiRequest<AiApplyResponse>('/api/ai/apply-edits', {
    method: 'POST',
    body: JSON.stringify({ classId, actions }),
  });
}
