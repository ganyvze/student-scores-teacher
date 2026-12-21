import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LogOut, Sparkles } from 'lucide-react';
import type {
  AiAction,
  AiApplyResponse,
  BatchQrCodesResult,
  GeneratedParentCodeItem,
  Quiz,
  Student,
  StudentQrCodeResult,
} from './types/gradebook';
import {
  CLASS_SCOPE_ID,
  QUIZ_MAX_SCORE_LIMIT,
  QUIZ_TITLE_MAX_LENGTH,
  roundToOneDecimal,
  sortQuizzesChronologically,
  STUDENT_NAME_MAX_LENGTH,
} from './utils/gradebookLogic';
import {
  buildParentQrUrl,
  generateParentCode,
  generateParentCodeSalt,
  generateQrToken,
  getParentAccessStatus,
  hashParentCode,
  hashQrToken,
  isValidParentAppUrl,
  normalizeParentAppUrl,
} from './utils/parentCode';
import {
  applyThemeToDocument,
  loadThemePreferences,
  saveThemePreferences,
  type AccentColor,
  type ThemeMode,
  type ThemePreferences,
} from './utils/theme';
import {
  ApiError,
  applyAiEditsApi,
  batchGenerateParentCodesApi,
  checkBackendHealth,
  createQuizApi,
  createStudentsApi,
  deleteQuizApi,
  deleteStudentApi,
  fetchBatchQrCodesApi,
  fetchGradebook,
  fetchSessionStatus,
  fetchStudentQrCodeApi,
  generateParentCodeApi,
  loginWithPassword,
  logoutSession,
  renameStudentApi,
  restoreGradebookApi,
  toggleParentAccessApi,
  updateQuizApi,
  updateQuizCellColorApi,
  updateQuizCellScoreApi,
} from './services/apiClient';
import {
  loadPreviewGradebook,
  savePreviewGradebook,
} from './services/localPreviewStorage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PasswordLoginView } from './components/PasswordLoginView';
import { GradebookTable } from './components/GradebookTable';
import { AnalyticsView } from './components/AnalyticsView';
import { StudentManagerModal } from './components/StudentManagerModal';
import { QuizEntryModal } from './components/QuizEntryModal';
import { ThemePopover } from './components/ThemePopover';
import { QrCodeModal } from './components/QrCodeModal';
import { BatchQrPrintView } from './components/BatchQrPrintView';
import { AiModeView } from './components/AiModeView';

function getPreviewParentAppUrl(): string {
  const raw =
    typeof import.meta.env.VITE_PARENT_APP_URL === 'string'
      ? import.meta.env.VITE_PARENT_APP_URL
      : '';
  const normalized = normalizeParentAppUrl(raw);
  return normalized && isValidParentAppUrl(normalized) ? normalized : '';
}

type ActiveTab = 'gradebook' | 'analytics' | 'ai';
type StorageMode = 'detecting' | 'cloudflare' | 'local';

function GradebookApp() {
  const [storageMode, setStorageMode] = useState<StorageMode>('detecting');
  const [passwordConfigured, setPasswordConfigured] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [apiErrorBanner, setApiErrorBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('gradebook');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [quizModalOpen, setQuizModalOpen] = useState(false);
  const [editingQuiz, setEditingQuiz] = useState<Quiz | null>(null);
  const [savedToastVisible, setSavedToastVisible] = useState(false);
  const [toastMode, setToastMode] = useState<'saved' | 'undone'>('saved');
  const [undoSnapshot, setUndoSnapshot] = useState<{
    students: Student[];
    quizzes: Quiz[];
  } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  // In-memory QR tokens for local preview mode (never persisted to localStorage)
  const localQrTokensRef = useRef<Map<string, string>>(new Map());
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrModalLoading, setQrModalLoading] = useState(false);
  const [qrModalResult, setQrModalResult] = useState<StudentQrCodeResult | null>(null);
  const [qrModalError, setQrModalError] = useState<string | null>(null);

  const [batchQrOpen, setBatchQrOpen] = useState(false);
  const [batchQrLoading, setBatchQrLoading] = useState(false);
  const [batchQrResult, setBatchQrResult] = useState<BatchQrCodesResult | null>(null);
  const [batchQrError, setBatchQrError] = useState<string | null>(null);

  const [externalOneTimeItem, setExternalOneTimeItem] =
    useState<GeneratedParentCodeItem | null>(null);

  const [themePrefs, setThemePrefs] = useState<ThemePreferences>(() =>
    loadThemePreferences(),
  );
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    const prefersDark =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    return applyThemeToDocument(loadThemePreferences(), Boolean(prefersDark));
  });

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    const sync = () => {
      const nextResolved = applyThemeToDocument(themePrefs, Boolean(media?.matches));
      setResolvedTheme(nextResolved);
    };
    sync();
    saveThemePreferences(themePrefs);

    if (themePrefs.mode !== 'system' || !media) return;
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, [themePrefs]);

  function handleChangeThemeMode(mode: ThemeMode) {
    setThemePrefs((prev) => ({ ...prev, mode }));
  }

  function handleChangeThemeAccent(accent: AccentColor) {
    setThemePrefs((prev) => ({ ...prev, accent }));
  }

  const scheduleToastHide = useCallback((delayMs: number) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setSavedToastVisible(false);
    }, delayMs);
  }, []);

  function showToast(mode: 'saved' | 'undone') {
    setToastMode(mode);
    setSavedToastVisible(true);
    scheduleToastHide(mode === 'saved' ? 5000 : 2000);
  }

  function cloneSnapshot(
    currentStudents: Student[],
    currentQuizzes: Quiz[],
  ): { students: Student[]; quizzes: Quiz[] } {
    return {
      students: currentStudents.map((s) => ({ ...s })),
      quizzes: currentQuizzes.map((q) => ({
        ...q,
        scores: { ...q.scores },
        ...(q.cellColors ? { cellColors: { ...q.cellColors } } : {}),
      })),
    };
  }

  const refreshCloudGradebook = useCallback(async () => {
    setDataLoading(true);
    setApiErrorBanner(null);
    try {
      const data = await fetchGradebook();
      setStudents(data.students);
      setQuizzes(data.quizzes);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthenticated(false);
        return;
      }
      setApiErrorBanner(err instanceof Error ? err.message : '读取数据失败，请刷新重试');
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      const health = await checkBackendHealth();
      if (cancelled) return;

      if (!health.backendAvailable) {
        const localData = loadPreviewGradebook();
        setStudents(localData.students);
        setQuizzes(localData.quizzes);
        setStorageMode('local');
        return;
      }

      setStorageMode('cloudflare');
      setPasswordConfigured(health.passwordConfigured);

      try {
        const session = await fetchSessionStatus();
        if (cancelled) return;
        setPasswordConfigured(session.passwordConfigured);
        setAuthenticated(session.authenticated);
        if (session.authenticated) {
          await refreshCloudGradebook();
        }
      } catch {
        if (!cancelled) setAuthenticated(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshCloudGradebook]);

  const sortedQuizzes = useMemo(() => sortQuizzesChronologically(quizzes), [quizzes]);

  useEffect(() => {
    if (selectedStudentId === CLASS_SCOPE_ID) return;
    if (
      students.length > 0 &&
      (!selectedStudentId || !students.some((s) => s.id === selectedStudentId))
    ) {
      setSelectedStudentId(students[0].id);
    }
    if (students.length === 0) {
      setSelectedStudentId(null);
    }
  }, [students, selectedStudentId]);

  const commitLocalState = (nextStudents: Student[], nextQuizzes: Quiz[]) => {
    const prevSnapshot = cloneSnapshot(students, quizzes);
    setStudents(nextStudents);
    setQuizzes(nextQuizzes);
    savePreviewGradebook(nextStudents, nextQuizzes);
    setUndoSnapshot(prevSnapshot);
    showToast('saved');
  };

  async function runCloudMutation(task: () => Promise<void>) {
    setApiErrorBanner(null);
    const prevSnapshot = cloneSnapshot(students, quizzes);
    try {
      await task();
      await refreshCloudGradebook();
      setUndoSnapshot(prevSnapshot);
      showToast('saved');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthenticated(false);
        return;
      }
      setApiErrorBanner(err instanceof Error ? err.message : '操作未能保存，请重试');
      throw err;
    }
  }

  async function handleUndo() {
    if (!undoSnapshot || undoing) return;
    const target = undoSnapshot;
    setUndoing(true);
    setApiErrorBanner(null);
    try {
      if (storageMode === 'cloudflare') {
        await restoreGradebookApi(target);
        await refreshCloudGradebook();
      } else {
        const currentCredsById = new Map(students.map((s) => [s.id, s]));
        const restoredStudents = target.students.map((s) => {
          const current = currentCredsById.get(s.id);
          if (!current) return s;
          return {
            ...s,
            hasParentCode: current.hasParentCode,
            hasQrToken: current.hasQrToken,
            parentEnabled: current.parentEnabled,
            codeVersion: current.codeVersion,
            isParentLocked: current.isParentLocked,
          };
        });
        setStudents(restoredStudents);
        setQuizzes(target.quizzes);
        savePreviewGradebook(restoredStudents, target.quizzes);
      }
      setUndoSnapshot(null);
      showToast('undone');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setAuthenticated(false);
        return;
      }
      setApiErrorBanner(err instanceof Error ? err.message : '撤销失败，请重试');
    } finally {
      setUndoing(false);
    }
  }

  async function handlePasswordLogin(password: string) {
    await loginWithPassword(password);
    setAuthenticated(true);
    await refreshCloudGradebook();
  }

  async function handleLogout() {
    await logoutSession();
    setAuthenticated(false);
    setStudents([]);
    setQuizzes([]);
  }

  async function handleAddStudents(names: string[]) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => createStudentsApi(names));
      return;
    }
    const existingSet = new Set(students.map((s) => s.name.trim()));
    const seen = new Set<string>();
    const uniqueNewNames: string[] = [];
    for (const raw of names) {
      const trimmed = raw.trim().slice(0, STUDENT_NAME_MAX_LENGTH);
      if (!trimmed || existingSet.has(trimmed) || seen.has(trimmed)) continue;
      seen.add(trimmed);
      uniqueNewNames.push(trimmed);
    }
    if (uniqueNewNames.length === 0) {
      throw new Error('已存在同名学生');
    }
    const now = Date.now();
    const added: Student[] = uniqueNewNames.map((name, idx) => ({
      id: `local_stu_${now}_${idx}`,
      ownerId: 'local',
      name,
      isSample: false,
      hasParentCode: false,
      parentEnabled: true,
      codeVersion: 1,
      isParentLocked: false,
      createdAtMs: now + idx,
      updatedAtMs: now + idx,
    }));
    commitLocalState([...students, ...added], quizzes);
  }

  async function handleRenameStudent(studentId: string, newName: string) {
    const trimmed = newName.trim().slice(0, STUDENT_NAME_MAX_LENGTH);
    if (!trimmed) return;
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => renameStudentApi(studentId, trimmed));
      return;
    }
    if (students.some((s) => s.id !== studentId && s.name.trim() === trimmed)) {
      throw new Error('已存在同名学生');
    }
    const nextStudents = students.map((s) =>
      s.id === studentId ? { ...s, name: trimmed, updatedAtMs: Date.now() } : s,
    );
    commitLocalState(nextStudents, quizzes);
  }

  async function handleDeleteStudent(studentId: string) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => deleteStudentApi(studentId));
      return;
    }
    const nextStudents = students.filter((s) => s.id !== studentId);
    const nextQuizzes = quizzes.map((q) => {
      const hasScore = Object.prototype.hasOwnProperty.call(q.scores, studentId);
      const hasColor = Boolean(
        q.cellColors && Object.prototype.hasOwnProperty.call(q.cellColors, studentId),
      );
      if (!hasScore && !hasColor) return q;
      const nextScores = { ...q.scores };
      delete nextScores[studentId];
      let nextColors = q.cellColors ? { ...q.cellColors } : undefined;
      if (nextColors) {
        delete nextColors[studentId];
        if (Object.keys(nextColors).length === 0) nextColors = undefined;
      }
      return { ...q, scores: nextScores, cellColors: nextColors };
    });
    commitLocalState(nextStudents, nextQuizzes);
  }

  async function handleGenerateParentCode(
    studentId: string,
  ): Promise<GeneratedParentCodeItem | null> {
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      try {
        const res = await generateParentCodeApi(studentId);
        await refreshCloudGradebook();
        return {
          studentId: res.studentId,
          name: res.name,
          code: res.code,
          codeVersion: res.codeVersion,
          qrUrl: res.qrUrl,
        };
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return null;
        }
        throw err;
      }
    }

    const target = students.find((s) => s.id === studentId);
    if (!target) throw new Error('学生不存在');
    const code = generateParentCode();
    const salt = generateParentCodeSalt();
    const qrToken = generateQrToken();
    // Compute hashes with the exact same algorithm as Cloudflare Pages Functions (never store plaintext)
    await hashParentCode(salt, code);
    await hashQrToken(salt, qrToken);
    localQrTokensRef.current.set(studentId, qrToken);
    const parentAppUrl = getPreviewParentAppUrl();
    const nextVersion = (target.codeVersion ?? 0) + 1;
    const nextStudents = students.map((s) =>
      s.id === studentId
        ? {
            ...s,
            hasParentCode: true,
            hasQrToken: true,
            parentEnabled: true,
            codeVersion: nextVersion,
            isParentLocked: false,
            updatedAtMs: Date.now(),
          }
        : s,
    );
    setStudents(nextStudents);
    savePreviewGradebook(nextStudents, quizzes);
    return {
      studentId: target.id,
      name: target.name,
      code,
      codeVersion: nextVersion,
      qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, target.id, qrToken) : undefined,
    };
  }

  async function handleBatchGenerateParentCodes(): Promise<GeneratedParentCodeItem[]> {
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      try {
        const res = await batchGenerateParentCodesApi();
        await refreshCloudGradebook();
        return res.items;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return [];
        }
        throw err;
      }
    }

    const targets = students.filter((s) => getParentAccessStatus(s) === 'unset');
    if (targets.length === 0) return [];

    const parentAppUrl = getPreviewParentAppUrl();
    const generatedById = new Map<string, GeneratedParentCodeItem>();
    for (const target of targets) {
      const code = generateParentCode();
      const salt = generateParentCodeSalt();
      const qrToken = generateQrToken();
      await hashParentCode(salt, code);
      await hashQrToken(salt, qrToken);
      localQrTokensRef.current.set(target.id, qrToken);
      generatedById.set(target.id, {
        studentId: target.id,
        name: target.name,
        code,
        codeVersion: (target.codeVersion ?? 0) + 1,
        qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, target.id, qrToken) : undefined,
      });
    }

    const now = Date.now();
    const nextStudents = students.map((s) => {
      const item = generatedById.get(s.id);
      if (!item) return s;
      return {
        ...s,
        hasParentCode: true,
        hasQrToken: true,
        parentEnabled: true,
        codeVersion: item.codeVersion,
        isParentLocked: false,
        updatedAtMs: now,
      };
    });
    setStudents(nextStudents);
    savePreviewGradebook(nextStudents, quizzes);
    return targets.map((t) => generatedById.get(t.id)!);
  }

  async function handleToggleParentAccess(studentId: string, enabled: boolean) {
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      try {
        await toggleParentAccessApi(studentId, enabled);
        await refreshCloudGradebook();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        throw err;
      }
      return;
    }

    const nextStudents = students.map((s) =>
      s.id === studentId ? { ...s, parentEnabled: enabled, updatedAtMs: Date.now() } : s,
    );
    setStudents(nextStudents);
    savePreviewGradebook(nextStudents, quizzes);
  }

  async function handleViewQrCode(studentId: string) {
    setQrModalOpen(true);
    setQrModalLoading(true);
    setQrModalResult(null);
    setQrModalError(null);

    if (storageMode === 'cloudflare') {
      try {
        const res = await fetchStudentQrCodeApi(studentId);
        setQrModalResult(res);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setQrModalOpen(false);
          setAuthenticated(false);
          return;
        }
        setQrModalError(err instanceof Error ? err.message : '读取二维码失败，请重试');
      } finally {
        setQrModalLoading(false);
      }
      return;
    }

    const target = students.find((s) => s.id === studentId);
    if (!target) {
      setQrModalError('学生不存在');
      setQrModalLoading(false);
      return;
    }

    let qrToken = localQrTokensRef.current.get(studentId);
    if (!qrToken) {
      qrToken = generateQrToken();
      const salt = generateParentCodeSalt();
      await hashQrToken(salt, qrToken);
      localQrTokensRef.current.set(studentId, qrToken);
      const nextStudents = students.map((s) =>
        s.id === studentId ? { ...s, hasQrToken: true } : s,
      );
      setStudents(nextStudents);
      savePreviewGradebook(nextStudents, quizzes);
    }

    const parentAppUrl = getPreviewParentAppUrl();
    setQrModalResult({
      ok: true,
      studentId: target.id,
      name: target.name,
      parentAppUrl,
      qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, target.id, qrToken) : '',
      hasParentCode: target.hasParentCode,
      parentEnabled: target.parentEnabled,
      codeVersion: target.codeVersion,
      decryptFailed: false,
    });
    setQrModalLoading(false);
  }

  async function handleOpenBatchPrintQr() {
    setBatchQrOpen(true);
    setBatchQrLoading(true);
    setBatchQrResult(null);
    setBatchQrError(null);

    if (storageMode === 'cloudflare') {
      try {
        const res = await fetchBatchQrCodesApi();
        setBatchQrResult(res);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setBatchQrOpen(false);
          setAuthenticated(false);
          return;
        }
        setBatchQrError(err instanceof Error ? err.message : '加载全班二维码失败，请重试');
      } finally {
        setBatchQrLoading(false);
      }
      return;
    }

    const parentAppUrl = getPreviewParentAppUrl();
    const items = await Promise.all(
      students.map(async (student) => {
        let qrToken = localQrTokensRef.current.get(student.id);
        if (!qrToken) {
          qrToken = generateQrToken();
          const salt = generateParentCodeSalt();
          await hashQrToken(salt, qrToken);
          localQrTokensRef.current.set(student.id, qrToken);
        }
        return {
          studentId: student.id,
          name: student.name,
          qrUrl: parentAppUrl ? buildParentQrUrl(parentAppUrl, student.id, qrToken) : '',
        };
      }),
    );

    setBatchQrResult({
      ok: true,
      parentAppUrl,
      items,
      decryptFailedStudents: [],
    });
    setBatchQrLoading(false);
  }

  async function handleResetCredentialsFromQr(studentId: string) {
    setQrModalOpen(false);
    setQrModalResult(null);
    setQrModalError(null);
    try {
      const item = await handleGenerateParentCode(studentId);
      if (item) {
        setExternalOneTimeItem(item);
      }
    } catch (err) {
      setApiErrorBanner(err instanceof Error ? err.message : '重置凭据失败，请重试');
    }
  }

  async function handleSaveQuiz(input: {
    quizId?: string;
    title: string;
    date: string;
    maxScore: number;
    scores: Record<string, number>;
  }) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(async () => {
        if (input.quizId) {
          await updateQuizApi(input.quizId, input);
        } else {
          await createQuizApi(input);
        }
      });
      return;
    }

    const now = Date.now();
    const safeMax = Math.min(
      Math.max(roundToOneDecimal(input.maxScore), 1),
      QUIZ_MAX_SCORE_LIMIT,
    );
    const safeTitle = input.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH);
    let nextQuizzes: Quiz[];
    if (input.quizId) {
      nextQuizzes = quizzes.map((q) =>
        q.id === input.quizId
          ? {
              ...q,
              title: safeTitle,
              date: input.date,
              maxScore: safeMax,
              scores: input.scores,
              updatedAtMs: now,
            }
          : q,
      );
    } else {
      const created: Quiz = {
        id: `local_quiz_${now}`,
        ownerId: 'local',
        title: safeTitle,
        date: input.date,
        maxScore: safeMax,
        scores: input.scores,
        isSample: false,
        createdAtMs: now,
        updatedAtMs: now,
      };
      nextQuizzes = [...quizzes, created];
    }
    commitLocalState(students, nextQuizzes);
  }

  async function handleDeleteQuiz(quizId: string) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => deleteQuizApi(quizId));
      return;
    }
    commitLocalState(
      students,
      quizzes.filter((q) => q.id !== quizId),
    );
  }

  async function handleUpdateCellScore(
    quizId: string,
    studentId: string,
    score: number | null,
  ) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => updateQuizCellScoreApi(quizId, studentId, score));
      return;
    }

    const nextQuizzes = quizzes.map((q) => {
      if (q.id !== quizId) return q;
      const nextScores = { ...q.scores };
      if (score === null) {
        delete nextScores[studentId];
      } else {
        nextScores[studentId] = score;
      }
      return { ...q, scores: nextScores, updatedAtMs: Date.now() };
    });
    commitLocalState(students, nextQuizzes);
  }

  async function handleUpdateCellColor(
    quizId: string,
    studentId: string,
    color: string | null,
  ) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation(() => updateQuizCellColorApi(quizId, studentId, color));
      return;
    }

    const nextQuizzes = quizzes.map((q) => {
      if (q.id !== quizId) return q;
      const nextColors = { ...(q.cellColors ?? {}) };
      if (color === null) {
        delete nextColors[studentId];
      } else {
        nextColors[studentId] = color;
      }
      const hasColors = Object.keys(nextColors).length > 0;
      return {
        ...q,
        cellColors: hasColors ? nextColors : undefined,
        updatedAtMs: Date.now(),
      };
    });
    commitLocalState(students, nextQuizzes);
  }

  async function handleApplyAiActions(actions: AiAction[]): Promise<AiApplyResponse | null> {
    if (storageMode !== 'cloudflare') {
      throw new Error('当前为本地预览模式，无法写入数据库');
    }
    setApiErrorBanner(null);
    const prevSnapshot = cloneSnapshot(students, quizzes);
    const result = await applyAiEditsApi(actions);
    await refreshCloudGradebook();
    setUndoSnapshot(prevSnapshot);
    showToast('saved');
    return result;
  }

  if (storageMode === 'detecting') {
    return (
      <div className="min-h-screen bg-[var(--bg-page)] flex items-center justify-center p-6">
        <div className="text-xs text-[var(--text-muted)]">正在连接服务...</div>
      </div>
    );
  }

  if (storageMode === 'cloudflare' && !authenticated) {
    return (
      <PasswordLoginView
        passwordConfigured={passwordConfigured}
        onLogin={handlePasswordLogin}
      />
    );
  }

  return (
    <>
    <div id="app-shell" className="min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col">
      {/* Top Navigation Bar */}
      <header className="bg-[var(--bg-card)] border-b border-[var(--border-default)] sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between md:justify-normal gap-4">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center justify-start min-w-0">
            <span className="text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
              小测成绩
            </span>
          </div>

          {/* Zone 2: Dual Tab Navigation (Desktop — dead center) */}
          <nav
            className="hidden md:flex items-center justify-center gap-6 h-full"
            aria-label="主功能导航"
          >
            <button
              type="button"
              onClick={() => setActiveTab('gradebook')}
              aria-current={activeTab === 'gradebook' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'gradebook'
                  ? 'border-[var(--accent)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              成绩录入
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              aria-current={activeTab === 'analytics' ? 'page' : undefined}
              className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'border-[var(--accent)] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              成绩变化分析
            </button>
          </nav>

          {/* Zone 3: AI Mode + Theme Switcher + Auth Action / Mode Label */}
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveTab((prev) => (prev === 'ai' ? 'gradebook' : 'ai'))
              }
              aria-pressed={activeTab === 'ai'}
              className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'ai'
                  ? 'text-[var(--accent-fg)] bg-[var(--accent)] border-[var(--accent)] hover:bg-[var(--accent-hover)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border-[var(--border-default)]'
              }`}
            >
              <Sparkles
                className="w-3.5 h-3.5"
                style={activeTab === 'ai' ? undefined : { color: 'var(--accent-text)' }}
              />
              AI 模式
            </button>
            <ThemePopover
              preferences={themePrefs}
              resolvedMode={resolvedTheme}
              onChangeMode={handleChangeThemeMode}
              onChangeAccent={handleChangeThemeAccent}
            />
            {storageMode === 'cloudflare' ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                退出登录
              </button>
            ) : (
              <span className="text-xs text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
                本地预览模式
              </span>
            )}
          </div>
        </div>

        {/* Mobile Tab Sub-bar */}
        <nav
          className="flex md:hidden border-t border-[var(--border-subtle)] px-4 gap-6 h-10"
          aria-label="移动端功能导航"
        >
          <button
            type="button"
            onClick={() => setActiveTab('gradebook')}
            aria-current={activeTab === 'gradebook' ? 'page' : undefined}
            className={`h-full inline-flex items-center text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'gradebook'
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            成绩录入
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('analytics')}
            aria-current={activeTab === 'analytics' ? 'page' : undefined}
            className={`h-full inline-flex items-center text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'analytics'
                ? 'border-[var(--accent)] text-[var(--text-primary)]'
                : 'border-transparent text-[var(--text-muted)]'
            }`}
          >
            成绩变化分析
          </button>
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {apiErrorBanner && (
          <div
            role="alert"
            className="rounded-xl px-4 py-2.5 text-xs border"
            style={{
              backgroundColor: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
          >
            {apiErrorBanner}
          </div>
        )}

        {activeTab === 'gradebook' ? (
          <GradebookTable
            students={students}
            quizzes={sortedQuizzes}
            loading={storageMode === 'cloudflare' && dataLoading}
            resolvedTheme={resolvedTheme}
            onOpenStudentManager={() => setStudentModalOpen(true)}
            onOpenNewQuiz={() => {
              setEditingQuiz(null);
              setQuizModalOpen(true);
            }}
            onOpenEditQuiz={(quiz) => {
              setEditingQuiz(quiz);
              setQuizModalOpen(true);
            }}
            onDeleteQuiz={handleDeleteQuiz}
            onUpdateCellScore={handleUpdateCellScore}
            onUpdateCellColor={handleUpdateCellColor}
            onSelectStudentAnalytics={(studentId) => {
              setSelectedStudentId(studentId);
              setActiveTab('analytics');
            }}
          />
        ) : activeTab === 'analytics' ? (
          <AnalyticsView
            students={students}
            quizzes={sortedQuizzes}
            selectedStudentId={selectedStudentId}
            onSelectStudent={(id) => setSelectedStudentId(id)}
            onGoToGradebook={() => setActiveTab('gradebook')}
          />
        ) : (
          <AiModeView
            students={students}
            quizzes={sortedQuizzes}
            storageMode={storageMode === 'cloudflare' ? 'cloudflare' : 'local'}
            onApplyActions={handleApplyAiActions}
            onAuthExpired={() => setAuthenticated(false)}
            onExit={() => setActiveTab('gradebook')}
          />
        )}
      </main>

      {/* Modals */}
      <StudentManagerModal
        isOpen={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        students={students}
        onAddStudents={handleAddStudents}
        onRenameStudent={handleRenameStudent}
        onDeleteStudent={handleDeleteStudent}
        onGenerateParentCode={handleGenerateParentCode}
        onBatchGenerateParentCodes={handleBatchGenerateParentCodes}
        onToggleParentAccess={handleToggleParentAccess}
        onViewQrCode={(id) => void handleViewQrCode(id)}
        onOpenBatchPrintQr={() => void handleOpenBatchPrintQr()}
        externalOneTimeItem={externalOneTimeItem}
        onClearExternalOneTimeItem={() => setExternalOneTimeItem(null)}
      />

      <QuizEntryModal
        isOpen={quizModalOpen}
        onClose={() => {
          setQuizModalOpen(false);
          setEditingQuiz(null);
        }}
        students={students}
        editingQuiz={editingQuiz}
        onSaveQuiz={handleSaveQuiz}
      />

      {/* Lightweight Saved Toast */}
      <div
        role="status"
        aria-live="polite"
        onMouseEnter={() => {
          if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
        }}
        onMouseLeave={() => {
          if (savedToastVisible) {
            scheduleToastHide(toastMode === 'saved' ? 3500 : 1500);
          }
        }}
        style={{
          backgroundColor: 'var(--bg-toast)',
          borderColor: 'var(--border-toast)',
          color: 'var(--text-toast)',
        }}
        className={`fixed bottom-5 right-5 z-50 inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg border text-xs font-medium shadow-sm transition-all duration-150 ${
          savedToastVisible
            ? 'opacity-100 translate-y-0 pointer-events-auto'
            : 'opacity-0 translate-y-2 pointer-events-none'
        }`}
      >
        <span className="inline-flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
          {toastMode === 'undone' ? '已撤销' : '已保存'}
        </span>
        {toastMode === 'saved' && undoSnapshot && (
          <>
            <span className="w-px h-3.5 bg-white/20" aria-hidden="true" />
            <button
              type="button"
              disabled={undoing}
              onClick={() => void handleUndo()}
              className="hover:opacity-80 disabled:opacity-50 font-medium transition-opacity"
              style={{ color: 'var(--toast-action)' }}
            >
              {undoing ? '撤销中...' : '撤销'}
            </button>
          </>
        )}
      </div>
    </div>

    <QrCodeModal
      isOpen={qrModalOpen}
      loading={qrModalLoading}
      result={qrModalResult}
      errorMessage={qrModalError}
      onClose={() => setQrModalOpen(false)}
      onResetCredentials={(id) => void handleResetCredentialsFromQr(id)}
    />

    <BatchQrPrintView
      isOpen={batchQrOpen}
      loading={batchQrLoading}
      result={batchQrResult}
      errorMessage={batchQrError}
      onClose={() => setBatchQrOpen(false)}
    />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <GradebookApp />
    </ErrorBoundary>
  );
}
