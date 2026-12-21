import type {
  AiAction,
  AiApplyResponse,
  AiConversationHistoryItem,
  AiProposalResponse,
  AiThinkingLevel,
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

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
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

export async function fetchGradebook(): Promise<{
  students: Student[];
  quizzes: Quiz[];
}> {
  return apiRequest<{ students: Student[]; quizzes: Quiz[] }>('/api/gradebook', {
    method: 'GET',
  });
}

export async function createStudentsApi(names: string[]): Promise<void> {
  await apiRequest('/api/students', {
    method: 'POST',
    body: JSON.stringify({ names }),
  });
}

export async function renameStudentApi(studentId: string, name: string): Promise<void> {
  await apiRequest(`/api/students/${encodeURIComponent(studentId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ name }),
  });
}

export async function deleteStudentApi(studentId: string): Promise<void> {
  await apiRequest(`/api/students/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  });
}

export async function createQuizApi(input: {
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
): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}/score`, {
    method: 'PATCH',
    body: JSON.stringify({ studentId, score }),
  });
}

export async function updateQuizCellColorApi(
  quizId: string,
  studentId: string,
  color: string | null,
): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}/cell-color`, {
    method: 'PATCH',
    body: JSON.stringify({ studentId, color }),
  });
}

export async function deleteQuizApi(quizId: string): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}`, {
    method: 'DELETE',
  });
}

export async function restoreGradebookApi(snapshot: {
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

export async function batchGenerateParentCodesApi(): Promise<{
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

export async function fetchBatchQrCodesApi(): Promise<{
  ok: boolean;
  parentAppUrl: string;
  items: Array<{ studentId: string; name: string; qrUrl: string }>;
  decryptFailedStudents: Array<{ studentId: string; name: string }>;
}> {
  return apiRequest('/api/students/qr-codes/batch', {
    method: 'GET',
  });
}

export async function fetchParentAppUrlApi(): Promise<{ ok: boolean; parentAppUrl: string }> {
  return apiRequest('/api/settings/parent-url', { method: 'GET' });
}

export interface AiStreamCallbacks {
  onReasoningDelta?: (delta: string) => void;
  onThinkingDone?: (durationMs: number) => void;
}

export async function proposeAiEditsStreamApi(
  input: {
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
    } else if (eventName === 'thinking_done') {
      const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 0;
      callbacks.onThinkingDone?.(durationMs);
    } else if (eventName === 'error') {
      const msg =
        typeof payload.error === 'string' && payload.error.trim()
          ? payload.error.trim()
          : 'AI 服务返回错误，请重试';
      const status = typeof payload.status === 'number' ? payload.status : 502;
      throw new ApiError(msg, status);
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

export async function applyAiEditsApi(actions: AiAction[]): Promise<AiApplyResponse> {
  return apiRequest<AiApplyResponse>('/api/ai/apply-edits', {
    method: 'POST',
    body: JSON.stringify({ actions }),
  });
}
