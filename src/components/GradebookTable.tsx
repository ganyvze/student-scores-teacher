import { useState, type KeyboardEvent } from 'react';
import {
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { Quiz, Student } from '../types/gradebook';
import {
  calculateQuizClassAverage,
  calculateStudentAverage,
  generateGradebookCsv,
  parseScoreInput,
} from '../utils/gradebookLogic';

interface GradebookTableProps {
  students: Student[];
  quizzes: Quiz[];
  loading: boolean;
  onOpenStudentManager: () => void;
  onOpenNewQuiz: () => void;
  onOpenEditQuiz: (quiz: Quiz) => void;
  onDeleteQuiz: (quizId: string) => Promise<void>;
  onUpdateCellScore: (quizId: string, studentId: string, score: number | null) => Promise<void>;
  onSelectStudentAnalytics: (studentId: string) => void;
}

interface EditingCell {
  quizId: string;
  studentId: string;
  draft: string;
  error: string | null;
}

export function GradebookTable({
  students,
  quizzes,
  loading,
  onOpenStudentManager,
  onOpenNewQuiz,
  onOpenEditQuiz,
  onDeleteQuiz,
  onUpdateCellScore,
  onSelectStudentAnalytics,
}: GradebookTableProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null);
  const [confirmDeleteQuizId, setConfirmDeleteQuizId] = useState<string | null>(null);

  const filteredStudents = searchQuery.trim()
    ? students.filter((s) =>
        s.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
      )
    : students;

  function startEditCell(quiz: Quiz, student: Student) {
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
    link.setAttribute('download', `简记成绩_成绩总表_${dateTag}.csv`);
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
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-faint)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="筛选学生姓名..."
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
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="bg-[var(--bg-hover)] border-b border-[var(--border-default)]">
                <th className="sticky left-0 z-20 bg-[var(--bg-hover)] text-left font-medium text-xs text-[var(--text-secondary)] px-4 py-3 border-r border-[var(--border-default)] min-w-[116px]">
                  学生姓名
                </th>
                {quizzes.map((quiz) => {
                  const classAvg = calculateQuizClassAverage(quiz, 'raw');
                  const isConfirming = confirmDeleteQuizId === quiz.id;
                  return (
                    <th
                      key={quiz.id}
                      className="text-right font-medium px-3.5 py-3 border-r border-[var(--border-subtle)] min-w-[144px] align-top"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate text-left">
                            {quiz.title}
                          </div>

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
                          {quiz.date} · 满分 {quiz.maxScore}
                        </div>
                        <div className="text-[11px] font-normal text-[var(--text-faint)] font-mono-num text-left">
                          均分 {classAvg !== null ? classAvg : '—'}
                        </div>
                      </div>
                    </th>
                  );
                })}
                <th className="text-right font-medium text-xs text-[var(--text-secondary)] px-4 py-3 min-w-[104px] bg-[var(--bg-hover)] border-l border-[var(--border-default)]">
                  历史平均分
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-[var(--border-subtle)]">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td
                    colSpan={quizzes.length + 2}
                    className="px-4 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    {students.length === 0
                      ? '暂无学生记录，请点击右上角「管理学生」添加学生。'
                      : '未找到匹配的学生姓名。'}
                  </td>
                </tr>
              ) : (
                filteredStudents.map((student) => {
                  const avg = calculateStudentAverage(student.id, quizzes, 'raw');
                  return (
                    <tr
                      key={student.id}
                      className="group hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="sticky left-0 z-10 bg-[var(--bg-card)] group-hover:bg-[var(--bg-hover)] px-4 py-2.5 border-r border-[var(--border-default)] transition-colors">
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

                        return (
                          <td
                            key={quiz.id}
                            className="px-2 py-1.5 text-right border-r border-[var(--border-subtle)] font-mono-num"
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
                                aria-label={`${student.name} ${quiz.title} 得分 ${
                                  hasScore ? score : '缺考'
                                }，点击修改`}
                                className={`w-full h-8 px-2 rounded-md text-right text-sm transition-colors hover:bg-[var(--accent-soft)] ${
                                  hasScore
                                    ? 'text-[var(--text-primary)] font-medium'
                                    : 'text-[var(--text-faint)] font-normal'
                                }`}
                              >
                                {hasScore ? score : '缺考'}
                              </button>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-[var(--text-primary)] border-l border-[var(--border-default)] bg-[var(--bg-hover)]/60">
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
    </div>
  );
}
