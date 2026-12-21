import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Download,
  Eraser,
  Palette,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type { Quiz, Student } from '../types/gradebook';
import {
  CELL_COLOR_PRESETS,
  buildFrostedCellStyle,
  clampContextMenuPosition,
  normalizeCellColor,
} from '../utils/cellColors';
import {
  calculateQuizClassAverage,
  calculateStudentAverage,
  generateGradebookCsv,
  getQuizFullScoreNames,
  parseScoreInput,
} from '../utils/gradebookLogic';
import {
  buildIndexedStudents,
  isSameSortKey,
  nextGradebookSortState,
  sortIndexedStudents,
  type GradebookSortKey,
  type GradebookSortState,
  type SortDirection,
} from '../utils/gradebookSort';

interface GradebookTableProps {
  students: Student[];
  quizzes: Quiz[];
  loading: boolean;
  resolvedTheme: 'light' | 'dark';
  onOpenStudentManager: () => void;
  onOpenNewQuiz: () => void;
  onOpenEditQuiz: (quiz: Quiz) => void;
  onDeleteQuiz: (quizId: string) => Promise<void>;
  onUpdateCellScore: (quizId: string, studentId: string, score: number | null) => Promise<void>;
  onUpdateCellColor: (quizId: string, studentId: string, color: string | null) => Promise<void>;
  onSelectStudentAnalytics: (studentId: string) => void;
}

interface EditingCell {
  quizId: string;
  studentId: string;
  draft: string;
  error: string | null;
}

interface CellColorMenuState {
  quizId: string;
  studentId: string;
  studentName: string;
  quizTitle: string;
  clientX: number;
  clientY: number;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function SortIndicator({ direction }: { direction: SortDirection | null }) {
  if (direction === 'desc') {
    return (
      <ArrowDown
        className="w-3 h-3 shrink-0"
        style={{ color: 'var(--accent-text)' }}
      />
    );
  }
  if (direction === 'asc') {
    return (
      <ArrowUp
        className="w-3 h-3 shrink-0"
        style={{ color: 'var(--accent-text)' }}
      />
    );
  }
  return (
    <ArrowUpDown className="w-3 h-3 shrink-0 text-[var(--text-faint)] opacity-45 group-hover/sort:opacity-90 transition-opacity" />
  );
}

export function GradebookTable({
  students,
  quizzes,
  loading,
  resolvedTheme,
  onOpenStudentManager,
  onOpenNewQuiz,
  onOpenEditQuiz,
  onDeleteQuiz,
  onUpdateCellScore,
  onUpdateCellColor,
  onSelectStudentAnalytics,
}: GradebookTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortState, setSortState] = useState<GradebookSortState | null>(null);
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [confirmDeleteQuizId, setConfirmDeleteQuizId] = useState<string | null>(null);
  const [fullScoreQuizId, setFullScoreQuizId] = useState<string | null>(null);
  const [copiedFullScore, setCopiedFullScore] = useState(false);
  const [colorMenu, setColorMenu] = useState<CellColorMenuState | null>(null);
  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const activeFullScoreQuiz = fullScoreQuizId
    ? quizzes.find((q) => q.id === fullScoreQuizId) ?? null
    : null;
  const activeFullScoreNames = activeFullScoreQuiz
    ? getQuizFullScoreNames(activeFullScoreQuiz, students)
    : [];
  const activeFullScoreText = activeFullScoreNames.join('、');

  const activeColorMenuQuiz = colorMenu
    ? quizzes.find((q) => q.id === colorMenu.quizId) ?? null
    : null;
  const activeCellColor =
    colorMenu && activeColorMenuQuiz
      ? normalizeCellColor(activeColorMenuQuiz.cellColors?.[colorMenu.studentId])
      : null;

  useEffect(() => {
    if (!fullScoreQuizId) return;
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullScoreQuizId(null);
        setCopiedFullScore(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [fullScoreQuizId]);

  useEffect(() => {
    if (!colorMenu) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) {
        setColorMenu(null);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setColorMenu(null);
      }
    };
    const handleDismissOnScrollOrResize = () => {
      setColorMenu(null);
    };

    const scrollEl = scrollContainerRef.current;
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleDismissOnScrollOrResize);
    scrollEl?.addEventListener('scroll', handleDismissOnScrollOrResize, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleDismissOnScrollOrResize);
      scrollEl?.removeEventListener('scroll', handleDismissOnScrollOrResize);
    };
  }, [colorMenu]);

  const effectiveSortState =
    sortState?.key.kind === 'quiz' &&
    quizzes.every((q) => q.id !== (sortState.key as { kind: 'quiz'; quizId: string }).quizId)
      ? null
      : sortState;

  const indexedStudents = buildIndexedStudents(students);
  const filteredIndexedStudents = searchQuery.trim()
    ? indexedStudents.filter((item) =>
        item.student.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : indexedStudents;
  const displayedStudents = sortIndexedStudents(
    filteredIndexedStudents,
    quizzes,
    effectiveSortState,
  );

  function getColumnSortDirection(key: GradebookSortKey): SortDirection | null {
    if (!effectiveSortState || !isSameSortKey(effectiveSortState.key, key)) {
      return null;
    }
    return effectiveSortState.direction;
  }

  function getAriaSort(key: GradebookSortKey): 'descending' | 'ascending' | 'none' {
    const dir = getColumnSortDirection(key);
    if (dir === 'desc') return 'descending';
    if (dir === 'asc') return 'ascending';
    return 'none';
  }

  function handleToggleSort(clickedKey: GradebookSortKey) {
    setSortState((prev) => nextGradebookSortState(prev, clickedKey));
  }

  async function handleCopyFullScoreNames() {
    if (!activeFullScoreText) return;
    const ok = await copyTextToClipboard(activeFullScoreText);
    if (ok) {
      setCopiedFullScore(true);
      window.setTimeout(() => setCopiedFullScore(false), 2000);
    }
  }

  function startEditCell(quiz: Quiz, student: Student) {
    setColorMenu(null);
    const current = quiz.scores[student.id];
    setEditingCell({
      quizId: quiz.id,
      studentId: student.id,
      draft: typeof current === 'number' && Number.isFinite(current) ? String(current) : '',
      error: null,
    });
  }

  async function commitEditCell(quiz: Quiz, studentId: string) {
    if (!editingCell) return;
    const parsed = parseScoreInput(editingCell.draft, quiz.maxScore);
    if (!parsed.valid) {
      setEditingCell((prev) => (prev ? { ...prev, error: parsed.error ?? '无效分数' } : null));
      return;
    }

    const previousVal = quiz.scores[studentId];
    const normalizedPrev =
      typeof previousVal === 'number' && Number.isFinite(previousVal) ? previousVal : null;

    setEditingCell(null);
    if (normalizedPrev === parsed.value) {
      return;
    }

    await onUpdateCellScore(quiz.id, studentId, parsed.value);
  }

  function handleCellKeyDown(
    quiz: Quiz,
    studentId: string,
    e: KeyboardEvent<HTMLInputElement>,
  ) {
    if (e.key === 'Enter') {
      e.preventDefault();
      void commitEditCell(quiz, studentId);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingCell(null);
    }
  }

  function handleExportCsv() {
    const csvContent = generateGradebookCsv(students, quizzes);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `小测成绩_成绩总表_${dateTag}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6 space-y-4">
        <div className="h-5 w-40 bg-[var(--bg-subtle)] rounded animate-pulse" />
        <div className="space-y-2.5">
          <div className="h-10 bg-[var(--bg-hover)] border border-[var(--border-subtle)] rounded-lg animate-pulse" />
          <div className="h-10 bg-[var(--bg-hover)] border border-[var(--border-subtle)] rounded-lg animate-pulse" />
          <div className="h-10 bg-[var(--bg-hover)] border border-[var(--border-subtle)] rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (students.length === 0 && quizzes.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl px-6 py-16 text-center">
        <div className="max-w-md mx-auto">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            开始记录班级小测成绩
          </h2>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={onOpenStudentManager}
              className="inline-flex items-center gap-2 h-10 px-5 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4" />
              导入学生名单
            </button>
            <button
              type="button"
              onClick={onOpenNewQuiz}
              className="inline-flex items-center gap-1.5 h-10 px-4 text-sm font-medium text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4 text-[var(--text-muted)]" />
              新建小测
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 min-w-0">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="筛选学生姓名"
            className="h-9 pl-8 pr-3 w-48 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-faint)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenStudentManager}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Users className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            管理学生
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={students.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-45 border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            导出表格
          </button>
          <button
            type="button"
            onClick={onOpenNewQuiz}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            新建小测
          </button>
        </div>
      </div>

      {/* Matrix Table */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl overflow-hidden min-w-0">
        <div
          ref={scrollContainerRef}
          className="overflow-auto max-h-[calc(100vh-220px)] min-h-[200px] table-scrollbar w-full"
          tabIndex={0}
          aria-label="成绩总表滚动区域"
        >
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="bg-[var(--bg-hover)]">
                <th
                  aria-sort={getAriaSort({ kind: 'student_no' })}
                  className="sticky top-0 left-0 z-30 bg-[var(--bg-hover)] text-left font-medium text-xs text-[var(--text-secondary)] px-3.5 py-3 border-b border-r border-[var(--border-subtle)] w-[76px] min-w-[76px] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'student_no' })}
                    aria-label="按学号排序"
                    className={`group/sort inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                      getColumnSortDirection({ kind: 'student_no' })
                        ? 'text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>学号</span>
                    <SortIndicator direction={getColumnSortDirection({ kind: 'student_no' })} />
                  </button>
                </th>
                <th
                  aria-sort={getAriaSort({ kind: 'student_name' })}
                  className="sticky top-0 left-[76px] z-30 bg-[var(--bg-hover)] text-left font-medium text-xs text-[var(--text-secondary)] px-4 py-3 border-b border-r border-[var(--border-default)] min-w-[120px] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'student_name' })}
                    aria-label="按学生姓名排序"
                    className={`group/sort inline-flex items-center gap-1 whitespace-nowrap transition-colors ${
                      getColumnSortDirection({ kind: 'student_name' })
                        ? 'text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>学生姓名</span>
                    <SortIndicator direction={getColumnSortDirection({ kind: 'student_name' })} />
                  </button>
                </th>
                {quizzes.map((quiz) => {
                  const classAvg = calculateQuizClassAverage(quiz, 'raw');
                  const isConfirming = confirmDeleteQuizId === quiz.id;
                  const quizSortKey: GradebookSortKey = { kind: 'quiz', quizId: quiz.id };
                  const quizSortDir = getColumnSortDirection(quizSortKey);
                  return (
                    <th
                      key={quiz.id}
                      aria-sort={getAriaSort(quizSortKey)}
                      className="sticky top-0 z-20 bg-[var(--bg-hover)] text-right font-medium px-3.5 py-3 border-b border-r border-[var(--border-subtle)] min-w-[148px] align-top"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleSort(quizSortKey)}
                            aria-label={`按 ${quiz.title} 成绩排序`}
                            className="group/sort flex-1 min-w-0 inline-flex items-center gap-1 text-left text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--accent-text)] transition-colors"
                          >
                            <span className="truncate">{quiz.title}</span>
                            <SortIndicator direction={quizSortDir} />
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {isConfirming ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteQuiz(quiz.id);
                                    setConfirmDeleteQuizId(null);
                                  }}
                                  className="px-2 py-0.5 text-[11px] font-medium text-white rounded"
                                  style={{ backgroundColor: 'var(--danger-solid)' }}
                                >
                                  删除
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteQuizId(null)}
                                  className="px-1.5 py-0.5 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                >
                                  取消
                                </button>
                              </div>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onOpenEditQuiz(quiz)}
                                  aria-label={`编辑小测 ${quiz.title}`}
                                  className="p-1 text-[var(--text-faint)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteQuizId(quiz.id)}
                                  aria-label={`删除小测 ${quiz.title}`}
                                  className="p-1 text-[var(--text-faint)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] rounded transition-colors"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="text-[11px] font-normal text-[var(--text-muted)] font-mono-num text-left whitespace-nowrap">
                          {quiz.date}
                        </div>
                        <div className="text-[11px] font-normal text-[var(--text-faint)] font-mono-num text-left whitespace-nowrap">
                          均分 {classAvg !== null ? classAvg : '—'}/{quiz.maxScore}
                        </div>
                        <div className="text-left">
                          <button
                            type="button"
                            onClick={() => {
                              setCopiedFullScore(false);
                              setFullScoreQuizId(quiz.id);
                            }}
                            aria-label={`查看 ${quiz.title} 满分名单`}
                            className="text-[11px] font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                          >
                            满分名单
                          </button>
                        </div>
                      </div>
                    </th>
                  );
                })}
                <th
                  aria-sort={getAriaSort({ kind: 'average' })}
                  className="sticky top-0 right-0 z-30 text-right font-medium text-xs text-[var(--text-secondary)] px-4 py-3 min-w-[116px] bg-[var(--bg-hover)] border-b border-l border-[var(--border-default)] whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'average' })}
                    aria-label="按历史平均分排序"
                    className={`group/sort inline-flex items-center justify-end gap-1.5 ml-auto whitespace-nowrap transition-colors ${
                      getColumnSortDirection({ kind: 'average' })
                        ? 'text-[var(--text-primary)] font-semibold'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>历史平均分</span>
                    <SortIndicator direction={getColumnSortDirection({ kind: 'average' })} />
                  </button>
                </th>
              </tr>
            </thead>

            <tbody>
              {displayedStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={quizzes.length + 3}
                    className="px-4 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    {students.length === 0
                      ? '暂无学生记录，请点击右上角「管理学生」添加学生。'
                      : '未找到匹配的学生姓名。'}
                  </td>
                </tr>
              ) : (
                displayedStudents.map(({ student, studentNoLabel }) => {
                  const avg = calculateStudentAverage(student.id, quizzes, 'raw');
                  return (
                    <tr
                      key={student.id}
                      className="group hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="sticky left-0 z-10 w-[76px] min-w-[76px] bg-[var(--bg-card)] group-hover:bg-[var(--bg-hover)] px-3.5 py-2.5 border-b border-r border-[var(--border-subtle)] text-xs font-mono-num text-[var(--text-muted)] transition-colors whitespace-nowrap">
                        {studentNoLabel}
                      </td>
                      <td className="sticky left-[76px] z-10 bg-[var(--bg-card)] group-hover:bg-[var(--bg-hover)] px-4 py-2.5 border-b border-r border-[var(--border-default)] transition-colors whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSelectStudentAnalytics(student.id)}
                          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)] hover:text-[var(--accent-text)] transition-colors text-left"
                        >
                          <span>{student.name}</span>
                          <TrendingUp className="w-3.5 h-3.5 text-[var(--text-faint)] opacity-0 group-hover:opacity-100 transition-opacity" />
                        </button>
                      </td>

                      {quizzes.map((quiz) => {
                        const score = quiz.scores[student.id];
                        const hasScore = typeof score === 'number' && Number.isFinite(score);
                        const isEditing =
                          editingCell?.quizId === quiz.id &&
                          editingCell?.studentId === student.id;
                        const cellColor = quiz.cellColors?.[student.id] ?? null;
                        const frostedStyle = buildFrostedCellStyle(cellColor, resolvedTheme);
                        const isMenuTarget =
                          colorMenu?.quizId === quiz.id && colorMenu?.studentId === student.id;

                        return (
                          <td
                            key={quiz.id}
                            className="px-2 py-1.5 text-right border-b border-r border-[var(--border-subtle)] font-mono-num"
                          >
                            {isEditing ? (
                              <div className="flex flex-col items-end">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoFocus
                                  value={editingCell.draft}
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) =>
                                    setEditingCell((prev) =>
                                      prev ? { ...prev, draft: e.target.value, error: null } : null,
                                    )
                                  }
                                  onBlur={() => void commitEditCell(quiz, student.id)}
                                  onKeyDown={(e) => handleCellKeyDown(quiz, student.id, e)}
                                  aria-label={`编辑 ${student.name} 在 ${quiz.title} 的得分`}
                                  placeholder="缺考"
                                  className="w-24 h-8 px-2 text-right text-sm font-mono-num bg-[var(--bg-input)] text-[var(--text-primary)] border rounded-md focus:outline-none"
                                  style={
                                    editingCell.error
                                      ? {
                                          borderColor: 'var(--danger-solid)',
                                          backgroundColor: 'var(--danger-bg)',
                                        }
                                      : {
                                          borderColor: 'var(--accent)',
                                          boxShadow: '0 0 0 2px var(--accent-ring)',
                                        }
                                  }
                                />
                                {editingCell.error && (
                                  <span
                                    className="text-[11px] mt-0.5"
                                    style={{ color: 'var(--danger-text)' }}
                                  >
                                    {editingCell.error}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditCell(quiz, student)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setColorMenu({
                                    quizId: quiz.id,
                                    studentId: student.id,
                                    studentName: student.name,
                                    quizTitle: quiz.title,
                                    clientX: e.clientX,
                                    clientY: e.clientY,
                                  });
                                }}
                                data-cell-color={cellColor ?? undefined}
                                style={frostedStyle}
                                aria-label={`${student.name} ${quiz.title} 得分 ${
                                  hasScore ? score : '缺考'
                                }，点击修改，右键设置颜色`}
                                className={`w-full h-8 px-2 rounded-md text-right text-sm transition-colors ${
                                  frostedStyle
                                    ? 'hover:brightness-95 dark:hover:brightness-110'
                                    : 'hover:bg-[var(--accent-soft)]'
                                } ${
                                  isMenuTarget
                                    ? 'ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg-card)]'
                                    : ''
                                } ${
                                  hasScore
                                    ? 'text-[var(--text-primary)] font-medium'
                                    : frostedStyle
                                      ? 'text-[var(--text-secondary)] font-medium'
                                      : 'text-[var(--text-faint)] font-normal'
                                }`}
                              >
                                {hasScore ? score : '缺考'}
                              </button>
                            )}
                          </td>
                        );
                      })}

                      <td className="sticky right-0 z-10 px-4 py-2.5 text-right font-mono-num font-semibold text-[var(--text-primary)] border-b border-l border-[var(--border-default)] bg-[var(--bg-hover)] whitespace-nowrap">
                        {avg !== null ? avg : <span className="text-[var(--text-faint)] font-normal">—</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {activeFullScoreQuiz && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--bg-overlay)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="quiz-full-score-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setFullScoreQuizId(null);
              setCopiedFullScore(false);
            }
          }}
        >
          <div className="w-full max-w-md bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl flex flex-col max-h-[80vh] shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-default)]">
              <div>
                <h3
                  id="quiz-full-score-title"
                  className="text-base font-semibold text-[var(--text-primary)]"
                >
                  满分名单
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  共 {activeFullScoreNames.length} 人
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFullScoreQuizId(null);
                  setCopiedFullScore(false);
                }}
                aria-label="关闭满分名单窗口"
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">
              {activeFullScoreNames.length === 0 ? (
                <p className="text-sm text-[var(--text-faint)] py-6 text-center border border-dashed border-[var(--border-default)] rounded-lg">
                  本次小测暂无满分学生
                </p>
              ) : (
                <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-4 py-3 text-sm leading-relaxed text-[var(--text-primary)] break-words select-all">
                  {activeFullScoreText}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-default)]">
              {activeFullScoreNames.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleCopyFullScoreNames()}
                  className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap"
                >
                  {copiedFullScore ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      已复制
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      复制
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setFullScoreQuizId(null);
                  setCopiedFullScore(false);
                }}
                className="h-9 px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap"
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      )}
      {colorMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          (() => {
            const pos = clampContextMenuPosition(
              colorMenu.clientX + 4,
              colorMenu.clientY + 12,
              208,
              152,
              window.innerWidth,
              window.innerHeight,
            );

            return (
              <div
                ref={colorMenuRef}
                role="dialog"
                aria-label={`${colorMenu.studentName} ${colorMenu.quizTitle} 单元格背景颜色`}
                data-testid="cell-color-menu"
                style={{
                  left: `${pos.left}px`,
                  top: `${pos.top}px`,
                  backgroundColor:
                    resolvedTheme === 'dark'
                      ? 'rgba(19, 28, 49, 0.86)'
                      : 'rgba(255, 255, 255, 0.88)',
                  backdropFilter: 'blur(14px) saturate(150%)',
                  WebkitBackdropFilter: 'blur(14px) saturate(150%)',
                }}
                className="fixed z-50 w-52 rounded-xl border border-[var(--border-default)] shadow-xl p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] truncate">
                    <Palette className="w-3.5 h-3.5 text-[var(--accent-text)] shrink-0" />
                    <span className="truncate">{colorMenu.studentName}</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[80px]">
                    {colorMenu.quizTitle}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-1.5">
                  {CELL_COLOR_PRESETS.map((preset) => {
                    const selected = activeCellColor === preset.id;
                    const swatch =
                      resolvedTheme === 'dark' ? preset.swatchDark : preset.swatchLight;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-label={`设为${preset.label}`}
                        aria-pressed={selected}
                        onClick={() => {
                          const target = colorMenu;
                          setColorMenu(null);
                          void onUpdateCellColor(target.quizId, target.studentId, preset.id);
                        }}
                        className={`w-6 h-6 rounded-full flex items-center justify-center transition-transform ${
                          selected
                            ? 'scale-110 ring-2 ring-offset-2 ring-offset-[var(--bg-card)] ring-[var(--accent)]'
                            : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: swatch }}
                      >
                        {selected && <Check className="w-3 h-3 text-white drop-shadow-xs" />}
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={!activeCellColor}
                    onClick={() => {
                      const target = colorMenu;
                      setColorMenu(null);
                      void onUpdateCellColor(target.quizId, target.studentId, null);
                    }}
                    className="inline-flex items-center gap-1.5 h-7 px-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 rounded-md transition-colors"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    清除颜色
                  </button>
                  <button
                    type="button"
                    onClick={() => setColorMenu(null)}
                    className="h-7 px-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md transition-colors"
                  >
                    关闭
                  </button>
                </div>
              </div>
            );
          })(),
          document.body,
        )}
    </div>
  );
}
