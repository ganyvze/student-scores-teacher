import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, LogOut, Sparkles } from 'lucide-react';
import type {
  AiAction,
  AiApplyResponse,
  BatchQrCodesResult,
  GeneratedParentCodeItem,
  GradeClass,
  Quiz,
  Student,
  StudentQrCodeResult,
} from './types/gradebook';
import {
  buildUniqueCopyClassName,
  CLASS_NAME_MAX_LENGTH,
  CLASS_SCOPE_ID,
  QUIZ_MAX_SCORE_LIMIT,
  QUIZ_TITLE_MAX_LENGTH,
  roundToOneDecimal,
  sortClassesByName,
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
  copyClassApi,
  createClassApi,
  createQuizApi,
  createStudentsApi,
  deleteClassApi,
  deleteQuizApi,
  deleteStudentApi,
  fetchBatchQrCodesApi,
  fetchGradebook,
  fetchSessionStatus,
  fetchStudentQrCodeApi,
  generateParentCodeApi,
  loginWithPassword,
  logoutSession,
  renameClassApi,
  renameStudentApi,
  restoreGradebookApi,
  toggleParentAccessApi,
  updateQuizApi,
  updateQuizCellColorApi,
  updateQuizCellScoreApi,
} from './services/apiClient';
import {
  loadActiveClassId,
  loadPreviewGradebook,
  saveActiveClassId,
  savePreviewGradebook,
} from './services/localPreviewStorage';
import { getAiChatStorageKey, saveAiChatHistory } from './utils/aiChatStorage';
import {
  applyCellColorPatch,
  applyCellScorePatch,
  applyDeleteQuizPatch,
  applyDeleteStudentPatch,
  applyRenameStudentPatch,
  applyUpdateQuizPatch,
  createKeyedSerialQueue,
  mergeRestoredStudentsCredentials,
} from './utils/optimisticSync';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PasswordLoginView } from './components/PasswordLoginView';
import { ClassSelector } from './components/ClassSelector';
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

  const [classes, setClasses] = useState<GradeClass[]>([]);
  const [activeClassId, setActiveClassId] = useState<string>('');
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
    classId: string;
    students: Student[];
    quizzes: Quiz[];
  } | null>(null);
  const [undoing, setUndoing] = useState(false);
  const toastTimerRef = useRef<number | null>(null);
  const activeClassIdRef = useRef<string>('');
  const studentsRef = useRef<Student[]>([]);
  const quizzesRef = useRef<Quiz[]>([]);
  const classLoadSeqRef = useRef(0);
  const syncSeqRef = useRef<Map<string, number>>(new Map());
  const syncQueueRef = useRef(createKeyedSerialQueue());

  activeClassIdRef.current = activeClassId;
  studentsRef.current = students;
  quizzesRef.current = quizzes;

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
    targetClassId: string,
    currentStudents: Student[],
    currentQuizzes: Quiz[],
  ): { classId: string; students: Student[]; quizzes: Quiz[] } {
    return {
      classId: targetClassId,
      students: currentStudents.map((s) => ({ ...s })),
      quizzes: currentQuizzes.map((q) => ({
        ...q,
        scores: { ...q.scores },
        ...(q.cellColors ? { cellColors: { ...q.cellColors } } : {}),
      })),
    };
  }

  const refreshCloudGradebook = useCallback(
    async (targetClassId?: string | null, options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      const reqSeq = ++classLoadSeqRef.current;
      if (!silent) {
        setDataLoading(true);
        setApiErrorBanner(null);
      }
      try {
        const preferred =
          targetClassId !== undefined ? targetClassId : loadActiveClassId();
        const data = await fetchGradebook(preferred);
        if (reqSeq !== classLoadSeqRef.current) return;
        if (
          silent &&
          preferred &&
          activeClassIdRef.current &&
          activeClassIdRef.current !== preferred
        ) {
          return;
        }
        setClasses(sortClassesByName(data.classes));
        setActiveClassId(data.classId);
        saveActiveClassId(data.classId);
        setStudents(data.students);
        setQuizzes(data.quizzes);
      } catch (err) {
        if (reqSeq !== classLoadSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        setApiErrorBanner(err instanceof Error ? err.message : '读取数据失败，请刷新重试');
      } finally {
        if (!silent && reqSeq === classLoadSeqRef.current) {
          setDataLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      const health = await checkBackendHealth();
      if (cancelled) return;

      if (!health.backendAvailable) {
        const localData = loadPreviewGradebook();
        setClasses(localData.classes);
        setActiveClassId(localData.activeClassId);
        saveActiveClassId(localData.activeClassId);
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

  const activeStudents = useMemo(
    () =>
      storageMode === 'local'
        ? students.filter((s) => s.classId === activeClassId)
        : students,
    [storageMode, students, activeClassId],
  );

  const activeQuizzes = useMemo(
    () =>
      storageMode === 'local'
        ? quizzes.filter((q) => q.classId === activeClassId)
        : quizzes,
    [storageMode, quizzes, activeClassId],
  );

  const sortedQuizzes = useMemo(
    () => sortQuizzesChronologically(activeQuizzes),
    [activeQuizzes],
  );

  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) ?? classes[0] ?? null,
    [classes, activeClassId],
  );

  useEffect(() => {
    if (selectedStudentId === CLASS_SCOPE_ID) return;
    if (
      activeStudents.length > 0 &&
      (!selectedStudentId || !activeStudents.some((s) => s.id === selectedStudentId))
    ) {
      setSelectedStudentId(activeStudents[0].id);
    }
    if (activeStudents.length === 0) {
      setSelectedStudentId(null);
    }
  }, [activeStudents, selectedStudentId]);

  const resetTransientOverlaysOnClassSwitch = () => {
    setUndoSnapshot(null);
    setSavedToastVisible(false);
    setApiErrorBanner(null);
    setStudentModalOpen(false);
    setQuizModalOpen(false);
    setEditingQuiz(null);
    setQrModalOpen(false);
    setQrModalResult(null);
    setQrModalError(null);
    setBatchQrOpen(false);
    setBatchQrResult(null);
    setBatchQrError(null);
    setExternalOneTimeItem(null);
    setSelectedStudentId(null);
  };

  function handleSelectClass(nextClassId: string) {
    if (!nextClassId || nextClassId === activeClassId) return;
    resetTransientOverlaysOnClassSwitch();
    saveActiveClassId(nextClassId);
    setActiveClassId(nextClassId);
    if (storageMode === 'local') {
      savePreviewGradebook(classes, students, quizzes, nextClassId);
      return;
    }
    void refreshCloudGradebook(nextClassId);
  }

  async function handleCreateClass(rawName: string) {
    const trimmed = rawName.trim().slice(0, CLASS_NAME_MAX_LENGTH);
    if (!trimmed) {
      throw new Error('请输入班级名称');
    }
    if (classes.some((c) => c.name.trim() === trimmed)) {
      throw new Error('已存在同名班级');
    }

    if (storageMode === 'cloudflare') {
      try {
        const res = await createClassApi(trimmed);
        resetTransientOverlaysOnClassSwitch();
        saveActiveClassId(res.classItem.id);
        setClasses((prev) => sortClassesByName([...prev, res.classItem]));
        setActiveClassId(res.classItem.id);
        await refreshCloudGradebook(res.classItem.id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        throw err;
      }
      return;
    }

    const now = Date.now();
    const created: GradeClass = {
      id: `local_cls_${now}`,
      name: trimmed,
      createdAtMs: now,
    };
    const nextClasses = sortClassesByName([...classes, created]);
    resetTransientOverlaysOnClassSwitch();
    setClasses(nextClasses);
    setActiveClassId(created.id);
    saveActiveClassId(created.id);
    savePreviewGradebook(nextClasses, students, quizzes, created.id);
  }

  async function handleCopyClass(classId: string) {
    if (storageMode === 'cloudflare') {
      try {
        const res = await copyClassApi(classId);
        resetTransientOverlaysOnClassSwitch();
        saveActiveClassId(res.classItem.id);
        setClasses((prev) => sortClassesByName([...prev, res.classItem]));
        setActiveClassId(res.classItem.id);
        await refreshCloudGradebook(res.classItem.id);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        throw err;
      }
      return;
    }

    const sourceClass = classes.find((c) => c.id === classId);
    if (!sourceClass) {
      throw new Error('班级不存在');
    }

    const targetName = buildUniqueCopyClassName(
      sourceClass.name,
      classes.map((c) => c.name),
    );
    const now = Date.now();
    const newClassId = `local_cls_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const newClass: GradeClass = {
      id: newClassId,
      name: targetName,
      createdAtMs: now,
    };

    const studentIdMap = new Map<string, string>();
    const clonedStudents: Student[] = students
      .filter((s) => s.classId === classId)
      .map((s, idx) => {
        const newStudentId = `local_stu_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
        studentIdMap.set(s.id, newStudentId);
        return {
          ...s,
          id: newStudentId,
          classId: newClassId,
          hasParentCode: false,
          hasQrToken: false,
          parentEnabled: true,
          codeVersion: 1,
          isParentLocked: false,
          createdAtMs: s.createdAtMs ?? now + idx,
          updatedAtMs: now,
        };
      });

    const clonedQuizzes: Quiz[] = quizzes
      .filter((q) => q.classId === classId)
      .map((q, idx) => {
        const mappedScores: Record<string, number> = {};
        for (const [oldStudentId, scoreVal] of Object.entries(q.scores)) {
          const newStudentId = studentIdMap.get(oldStudentId);
          if (newStudentId) {
            mappedScores[newStudentId] = scoreVal;
          }
        }
        const mappedColors: Record<string, string> = {};
        if (q.cellColors) {
          for (const [oldStudentId, color] of Object.entries(q.cellColors)) {
            const newStudentId = studentIdMap.get(oldStudentId);
            if (newStudentId) {
              mappedColors[newStudentId] = color;
            }
          }
        }
        return {
          ...q,
          id: `local_quiz_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          classId: newClassId,
          scores: mappedScores,
          cellColors: Object.keys(mappedColors).length > 0 ? mappedColors : undefined,
          createdAtMs: q.createdAtMs ?? now + idx,
          updatedAtMs: now,
        };
      });

    const nextClasses = sortClassesByName([...classes, newClass]);
    const nextStudents = [...students, ...clonedStudents];
    const nextQuizzes = [...quizzes, ...clonedQuizzes];

    resetTransientOverlaysOnClassSwitch();
    setClasses(nextClasses);
    setStudents(nextStudents);
    setQuizzes(nextQuizzes);
    setActiveClassId(newClassId);
    saveActiveClassId(newClassId);
    savePreviewGradebook(nextClasses, nextStudents, nextQuizzes, newClassId);
  }

  async function handleRenameClass(classId: string, rawName: string) {
    const trimmed = rawName.trim().slice(0, CLASS_NAME_MAX_LENGTH);
    if (!trimmed) {
      throw new Error('请输入班级名称');
    }
    if (classes.some((c) => c.id !== classId && c.name.trim() === trimmed)) {
      throw new Error('已存在同名班级');
    }

    if (storageMode === 'cloudflare') {
      try {
        const res = await renameClassApi(classId, trimmed);
        setClasses((prev) =>
          sortClassesByName(prev.map((c) => (c.id === classId ? res.classItem : c))),
        );
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        throw err;
      }
      return;
    }

    const nextClasses = sortClassesByName(
      classes.map((c) => (c.id === classId ? { ...c, name: trimmed } : c)),
    );
    setClasses(nextClasses);
    savePreviewGradebook(nextClasses, students, quizzes, activeClassId);
  }

  async function handleDeleteClass(classId: string) {
    if (classes.length <= 1) {
      throw new Error('至少保留一个班级');
    }

    if (storageMode === 'cloudflare') {
      try {
        const res = await deleteClassApi(classId);
        saveAiChatHistory([], getAiChatStorageKey(classId));
        const sortedRemaining = sortClassesByName(res.classes);
        setClasses(sortedRemaining);
        if (classId === activeClassId) {
          const nextClassId = res.nextClassId ?? sortedRemaining[0]?.id ?? '';
          resetTransientOverlaysOnClassSwitch();
          setActiveClassId(nextClassId);
          saveActiveClassId(nextClassId);
          if (nextClassId) {
            await refreshCloudGradebook(nextClassId);
          }
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        throw err;
      }
      return;
    }

    saveAiChatHistory([], getAiChatStorageKey(classId));
    for (const s of students) {
      if (s.classId === classId) {
        localQrTokensRef.current.delete(s.id);
      }
    }

    const nextClasses = sortClassesByName(classes.filter((c) => c.id !== classId));
    const nextStudents = students.filter((s) => s.classId !== classId);
    const nextQuizzes = quizzes.filter((q) => q.classId !== classId);
    const nextActiveClassId =
      classId === activeClassId ? (nextClasses[0]?.id ?? '') : activeClassId;

    if (classId === activeClassId) {
      resetTransientOverlaysOnClassSwitch();
    }
    setClasses(nextClasses);
    setStudents(nextStudents);
    setQuizzes(nextQuizzes);
    setActiveClassId(nextActiveClassId);
    saveActiveClassId(nextActiveClassId);
    savePreviewGradebook(nextClasses, nextStudents, nextQuizzes, nextActiveClassId);
  }

  const commitLocalState = (nextStudents: Student[], nextQuizzes: Quiz[]) => {
    const prevSnapshot = cloneSnapshot(activeClassId, students, quizzes);
    setStudents(nextStudents);
    setQuizzes(nextQuizzes);
    savePreviewGradebook(classes, nextStudents, nextQuizzes, activeClassId);
    setUndoSnapshot(prevSnapshot);
    showToast('saved');
  };

  function enqueueOptimisticCloudSync(
    syncKey: string,
    targetClassId: string,
    task: () => Promise<void>,
    onRollback?: () => void,
    fallbackMessage = '同步到云端失败，已恢复原值，请重试',
  ) {
    const seq = (syncSeqRef.current.get(syncKey) ?? 0) + 1;
    syncSeqRef.current.set(syncKey, seq);

    void syncQueueRef.current.enqueue(syncKey, async () => {
      try {
        await task();
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        const isStillLatest = syncSeqRef.current.get(syncKey) === seq;
        if (isStillLatest && activeClassIdRef.current === targetClassId) {
          onRollback?.();
        }
        setApiErrorBanner(err instanceof Error ? err.message : fallbackMessage);
      }
    });
  }

  async function runCloudMutation(task: (targetClassId: string) => Promise<void>) {
    const targetClassId = activeClassId;
    setApiErrorBanner(null);
    const prevSnapshot = cloneSnapshot(targetClassId, studentsRef.current, quizzesRef.current);
    try {
      await task(targetClassId);
      await refreshCloudGradebook(targetClassId, { silent: true });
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
    if (target.classId !== activeClassId) {
      setUndoSnapshot(null);
      return;
    }
    setApiErrorBanner(null);
    const restoredStudents = mergeRestoredStudentsCredentials(
      target.students,
      studentsRef.current,
    );
    setStudents(restoredStudents);
    setQuizzes(target.quizzes);
    setUndoSnapshot(null);
    showToast('undone');

    if (storageMode === 'cloudflare') {
      setUndoing(true);
      try {
        await restoreGradebookApi(target);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return;
        }
        setApiErrorBanner(err instanceof Error ? err.message : '撤销失败，请重试');
        void refreshCloudGradebook(target.classId, { silent: true });
      } finally {
        setUndoing(false);
      }
      return;
    }

    savePreviewGradebook(classes, restoredStudents, target.quizzes, activeClassId);
  }

  async function handlePasswordLogin(password: string) {
    await loginWithPassword(password);
    setAuthenticated(true);
    await refreshCloudGradebook();
  }

  async function handleLogout() {
    await logoutSession();
    setAuthenticated(false);
    setClasses([]);
    setActiveClassId('');
    setStudents([]);
    setQuizzes([]);
  }

  async function handleAddStudents(names: string[]) {
    if (storageMode === 'cloudflare') {
      await runCloudMutation((cid) => createStudentsApi(names, cid));
      return;
    }
    const existingSet = new Set(activeStudents.map((s) => s.name.trim()));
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
      classId: activeClassId,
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
    if (
      activeStudents.some((s) => s.id !== studentId && s.name.trim() === trimmed)
    ) {
      throw new Error('已存在同名学生');
    }
    const targetClassId = activeClassId;
    const prevStudents = studentsRef.current;
    const prevName = prevStudents.find((s) => s.id === studentId)?.name ?? null;
    if (prevName === trimmed) return;

    const nextStudents = applyRenameStudentPatch(prevStudents, targetClassId, studentId, trimmed);
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      setUndoSnapshot(cloneSnapshot(targetClassId, prevStudents, quizzesRef.current));
      setStudents(nextStudents);
      showToast('saved');
      enqueueOptimisticCloudSync(
        `student:rename:${targetClassId}:${studentId}`,
        targetClassId,
        () => renameStudentApi(studentId, trimmed, targetClassId),
        () => {
          if (prevName !== null) {
            setStudents((curr) =>
              applyRenameStudentPatch(curr, targetClassId, studentId, prevName),
            );
          }
        },
      );
      return;
    }
    commitLocalState(nextStudents, quizzes);
  }

  async function handleDeleteStudent(studentId: string) {
    const targetClassId = activeClassId;
    const prevStudents = studentsRef.current;
    const prevQuizzes = quizzesRef.current;
    const { students: nextStudents, quizzes: nextQuizzes } = applyDeleteStudentPatch(
      prevStudents,
      prevQuizzes,
      targetClassId,
      studentId,
    );
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      setUndoSnapshot(cloneSnapshot(targetClassId, prevStudents, prevQuizzes));
      setStudents(nextStudents);
      setQuizzes(nextQuizzes);
      showToast('saved');
      enqueueOptimisticCloudSync(
        `student:delete:${targetClassId}:${studentId}`,
        targetClassId,
        () => deleteStudentApi(studentId, targetClassId),
        () => {
          void refreshCloudGradebook(targetClassId, { silent: true });
        },
      );
      return;
    }
    commitLocalState(nextStudents, nextQuizzes);
  }

  async function handleGenerateParentCode(
    studentId: string,
  ): Promise<GeneratedParentCodeItem | null> {
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      try {
        const res = await generateParentCodeApi(studentId);
        await refreshCloudGradebook(activeClassId, { silent: true });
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

    const target = activeStudents.find((s) => s.id === studentId);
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
      s.id === studentId && s.classId === activeClassId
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
    savePreviewGradebook(classes, nextStudents, quizzes, activeClassId);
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
        const res = await batchGenerateParentCodesApi(activeClassId);
        await refreshCloudGradebook(activeClassId, { silent: true });
        return res.items;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          setAuthenticated(false);
          return [];
        }
        throw err;
      }
    }

    const targets = activeStudents.filter((s) => getParentAccessStatus(s) === 'unset');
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
      if (s.classId !== activeClassId) return s;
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
    savePreviewGradebook(classes, nextStudents, quizzes, activeClassId);
    return targets.map((t) => generatedById.get(t.id)!);
  }

  async function handleToggleParentAccess(studentId: string, enabled: boolean) {
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      try {
        await toggleParentAccessApi(studentId, enabled);
        await refreshCloudGradebook(activeClassId, { silent: true });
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
      s.id === studentId && s.classId === activeClassId
        ? { ...s, parentEnabled: enabled, updatedAtMs: Date.now() }
        : s,
    );
    setStudents(nextStudents);
    savePreviewGradebook(classes, nextStudents, quizzes, activeClassId);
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

    const target = activeStudents.find((s) => s.id === studentId);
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
        s.id === studentId && s.classId === activeClassId ? { ...s, hasQrToken: true } : s,
      );
      setStudents(nextStudents);
      savePreviewGradebook(classes, nextStudents, quizzes, activeClassId);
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
        const res = await fetchBatchQrCodesApi(activeClassId);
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
      activeStudents.map(async (student) => {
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
    const now = Date.now();
    const safeMax = Math.min(
      Math.max(roundToOneDecimal(input.maxScore), 1),
      QUIZ_MAX_SCORE_LIMIT,
    );
    const safeTitle = input.title.trim().slice(0, QUIZ_TITLE_MAX_LENGTH);

    if (storageMode === 'cloudflare') {
      if (input.quizId) {
        const quizId = input.quizId;
        const targetClassId = activeClassId;
        const prevQuizzes = quizzesRef.current;
        const nextQuizzes = applyUpdateQuizPatch(
          prevQuizzes,
          targetClassId,
          { quizId, title: safeTitle, date: input.date, maxScore: safeMax, scores: input.scores },
          now,
        );
        setApiErrorBanner(null);
        setUndoSnapshot(cloneSnapshot(targetClassId, studentsRef.current, prevQuizzes));
        setQuizzes(nextQuizzes);
        showToast('saved');
        enqueueOptimisticCloudSync(
          `quiz:update:${targetClassId}:${quizId}`,
          targetClassId,
          () => updateQuizApi(quizId, { ...input, title: safeTitle, maxScore: safeMax, classId: targetClassId }),
          () => {
            void refreshCloudGradebook(targetClassId, { silent: true });
          },
        );
        return;
      }
      await runCloudMutation((cid) =>
        createQuizApi({ ...input, title: safeTitle, maxScore: safeMax, classId: cid }),
      );
      return;
    }

    let nextQuizzes: Quiz[];
    if (input.quizId) {
      nextQuizzes = applyUpdateQuizPatch(
        quizzes,
        activeClassId,
        {
          quizId: input.quizId,
          title: safeTitle,
          date: input.date,
          maxScore: safeMax,
          scores: input.scores,
        },
        now,
      );
    } else {
      const created: Quiz = {
        id: `local_quiz_${now}`,
        classId: activeClassId,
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
    const targetClassId = activeClassId;
    const prevQuizzes = quizzesRef.current;
    const nextQuizzes = applyDeleteQuizPatch(prevQuizzes, targetClassId, quizId);
    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      setUndoSnapshot(cloneSnapshot(targetClassId, studentsRef.current, prevQuizzes));
      setQuizzes(nextQuizzes);
      showToast('saved');
      enqueueOptimisticCloudSync(
        `quiz:delete:${targetClassId}:${quizId}`,
        targetClassId,
        () => deleteQuizApi(quizId, targetClassId),
        () => {
          void refreshCloudGradebook(targetClassId, { silent: true });
        },
      );
      return;
    }
    commitLocalState(students, nextQuizzes);
  }

  async function handleUpdateCellScore(
    quizId: string,
    studentId: string,
    score: number | null,
  ) {
    const targetClassId = activeClassId;
    const prevQuizzes = quizzesRef.current;
    const prevQuiz = prevQuizzes.find((q) => q.id === quizId);
    const prevScoreRaw = prevQuiz?.scores[studentId];
    const prevScore =
      typeof prevScoreRaw === 'number' && Number.isFinite(prevScoreRaw) ? prevScoreRaw : null;
    const nextQuizzes = applyCellScorePatch(prevQuizzes, targetClassId, quizId, studentId, score);

    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      setUndoSnapshot(cloneSnapshot(targetClassId, studentsRef.current, prevQuizzes));
      setQuizzes(nextQuizzes);
      showToast('saved');
      enqueueOptimisticCloudSync(
        `cell:score:${targetClassId}:${quizId}:${studentId}`,
        targetClassId,
        () => updateQuizCellScoreApi(quizId, studentId, score, targetClassId),
        () => {
          setQuizzes((curr) =>
            applyCellScorePatch(curr, targetClassId, quizId, studentId, prevScore),
          );
        },
      );
      return;
    }

    commitLocalState(students, nextQuizzes);
  }

  async function handleUpdateCellColor(
    quizId: string,
    studentId: string,
    color: string | null,
  ) {
    const targetClassId = activeClassId;
    const prevQuizzes = quizzesRef.current;
    const prevQuiz = prevQuizzes.find((q) => q.id === quizId);
    const prevColor = prevQuiz?.cellColors?.[studentId] ?? null;
    const nextQuizzes = applyCellColorPatch(prevQuizzes, targetClassId, quizId, studentId, color);

    if (storageMode === 'cloudflare') {
      setApiErrorBanner(null);
      setUndoSnapshot(cloneSnapshot(targetClassId, studentsRef.current, prevQuizzes));
      setQuizzes(nextQuizzes);
      showToast('saved');
      enqueueOptimisticCloudSync(
        `cell:color:${targetClassId}:${quizId}:${studentId}`,
        targetClassId,
        () => updateQuizCellColorApi(quizId, studentId, color, targetClassId),
        () => {
          setQuizzes((curr) =>
            applyCellColorPatch(curr, targetClassId, quizId, studentId, prevColor),
          );
        },
      );
      return;
    }

    commitLocalState(students, nextQuizzes);
  }

  async function handleApplyAiActions(actions: AiAction[]): Promise<AiApplyResponse | null> {
    if (storageMode !== 'cloudflare') {
      throw new Error('当前为本地预览模式，无法写入数据库');
    }
    const targetClassId = activeClassId;
    setApiErrorBanner(null);
    const prevSnapshot = cloneSnapshot(targetClassId, studentsRef.current, quizzesRef.current);
    const result = await applyAiEditsApi(actions, targetClassId);
    await refreshCloudGradebook(targetClassId, { silent: true });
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
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex md:grid md:grid-cols-[1fr_auto_1fr] items-center justify-between md:justify-normal gap-2 sm:gap-4">
          {/* Zone 1: Brand Wordmark + Class Selector */}
          <div className="flex items-center justify-start gap-2.5 min-w-0">
            <span className="text-base font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
              小测成绩
            </span>
            {classes.length > 0 && (
              <ClassSelector
                classes={classes}
                activeClassId={activeClassId}
                onSelectClass={handleSelectClass}
                onCreateClass={handleCreateClass}
                onCopyClass={handleCopyClass}
                onRenameClass={handleRenameClass}
                onDeleteClass={handleDeleteClass}
                disabled={storageMode === 'cloudflare' && dataLoading}
              />
            )}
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
              录入小测成绩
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
          <div className="flex items-center justify-end gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                setActiveTab((prev) => (prev === 'ai' ? 'gradebook' : 'ai'))
              }
              aria-pressed={activeTab === 'ai'}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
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
                aria-label="退出登录"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span className="hidden sm:inline">退出登录</span>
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
            录入小测成绩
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
            students={activeStudents}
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
            students={activeStudents}
            quizzes={sortedQuizzes}
            selectedStudentId={selectedStudentId}
            onSelectStudent={(id) => setSelectedStudentId(id)}
            onGoToGradebook={() => setActiveTab('gradebook')}
          />
        ) : (
          <AiModeView
            key={activeClassId}
            classId={activeClassId}
            className={activeClass?.name ?? ''}
            students={activeStudents}
            quizzes={sortedQuizzes}
            storageMode={storageMode === 'cloudflare' ? 'cloudflare' : 'local'}
            resolvedTheme={resolvedTheme}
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
        students={activeStudents}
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
        students={activeStudents}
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
