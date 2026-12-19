import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { X } from 'lucide-react';
import type { Quiz, Student } from '../types/gradebook';
import {
  parseScoreInput,
  QUIZ_DATE_REGEX,
  QUIZ_MAX_SCORE_LIMIT,
  QUIZ_TITLE_MAX_LENGTH,
} from '../utils/gradebookLogic';

interface QuizEntryModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  editingQuiz: Quiz | null;
  onSaveQuiz: (input: {
    quizId?: string;
    title: string;
    date: string;
    maxScore: number;
    scores: Record<string, number>;
  }) => Promise<void>;
}

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function QuizEntryModal({
  isOpen,
  onClose,
  students,
  editingQuiz,
  onSaveQuiz,
}: QuizEntryModalProps) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(getTodayDateString());
  const [maxScoreText, setMaxScoreText] = useState('120');
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const scoreInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const saveButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    if (editingQuiz) {
      setTitle(editingQuiz.title);
      setDate(editingQuiz.date);
      setMaxScoreText(String(editingQuiz.maxScore));
      const initial: Record<string, string> = {};
      for (const s of students) {
        const val = editingQuiz.scores[s.id];
        initial[s.id] = typeof val === 'number' && Number.isFinite(val) ? String(val) : '';
      }
      setDraftScores(initial);
    } else {
      setTitle('');
      setDate(getTodayDateString());
      setMaxScoreText('120');
      const blank: Record<string, string> = {};
      for (const s of students) {
        blank[s.id] = '';
      }
      setDraftScores(blank);
    }
  }, [isOpen, editingQuiz, students]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const parsedMaxScore = Number(maxScoreText);
  const isMaxValid =
    Number.isFinite(parsedMaxScore) &&
    parsedMaxScore > 0 &&
    parsedMaxScore <= QUIZ_MAX_SCORE_LIMIT;

  function handleScoreKeyDown(index: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (index < students.length - 1) {
        const nextInput = scoreInputRefs.current[index + 1];
        nextInput?.focus();
        nextInput?.select();
      } else {
        saveButtonRef.current?.focus();
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('请填写名称');
      return;
    }
    if (!QUIZ_DATE_REGEX.test(date)) {
      setFormError('请选择有效的日期');
      return;
    }
    if (!isMaxValid) {
      setFormError(`满分需在 1 至 ${QUIZ_MAX_SCORE_LIMIT} 之间`);
      return;
    }

    const validScores: Record<string, number> = {};
    for (const student of students) {
      const raw = draftScores[student.id] ?? '';
      const parsed = parseScoreInput(raw, parsedMaxScore);
      if (!parsed.valid) {
        setFormError(`${student.name}：${parsed.error}`);
        return;
      }
      if (parsed.value !== null) {
        validScores[student.id] = parsed.value;
      }
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await onSaveQuiz({
        quizId: editingQuiz?.id,
        title: trimmedTitle.slice(0, QUIZ_TITLE_MAX_LENGTH),
        date,
        maxScore: parsedMaxScore,
        scores: validScores,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--bg-overlay)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="quiz-entry-title"
    >
      <div className="w-full max-w-2xl bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)]">
          <div>
            <h2
              id="quiz-entry-title"
              className="text-base font-semibold text-[var(--text-primary)]"
            >
              {editingQuiz ? '编辑小测与成绩' : '新建小测并录入成绩'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭小测录入窗口"
            className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-6 overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label
                  htmlFor="quiz-title-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  名称
                </label>
                <input
                  id="quiz-title-input"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={QUIZ_TITLE_MAX_LENGTH}
                  className="w-full h-10 px-3 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="quiz-date-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  日期
                </label>
                <input
                  id="quiz-date-input"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono-num bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label
                  htmlFor="quiz-maxscore-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  满分
                </label>
                <input
                  id="quiz-maxscore-input"
                  type="number"
                  min={1}
                  max={QUIZ_MAX_SCORE_LIMIT}
                  step="any"
                  value={maxScoreText}
                  onChange={(e) => setMaxScoreText(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono-num bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div>
              <div className="mb-2.5">
                <h3 className="text-xs font-medium text-[var(--text-secondary)]">
                  学生成绩录入表
                </h3>
              </div>

              {students.length === 0 ? (
                <div className="py-8 px-4 text-center border border-dashed border-[var(--border-default)] rounded-lg text-sm text-[var(--text-muted)]">
                  当前暂无学生名单，保存后可随时添加学生并补录分数。
                </div>
              ) : (
                <div className="border border-[var(--border-default)] rounded-lg overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-[var(--bg-hover)] border-b border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5 w-14">序号</th>
                        <th className="text-left font-medium px-4 py-2.5">学生姓名</th>
                        <th className="text-right font-medium px-4 py-2.5 w-44">得分</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {students.map((student, index) => {
                        const rawVal = draftScores[student.id] ?? '';
                        const check = isMaxValid
                          ? parseScoreInput(rawVal, parsedMaxScore)
                          : { valid: true, value: null };
                        return (
                          <tr
                            key={student.id}
                            className="hover:bg-[var(--bg-hover)] transition-colors"
                          >
                            <td className="px-4 py-2 text-xs text-[var(--text-faint)] font-mono-num">
                              {String(index + 1).padStart(2, '0')}
                            </td>
                            <td className="px-4 py-2 font-medium text-[var(--text-primary)]">
                              {student.name}
                            </td>
                            <td className="px-4 py-1.5 text-right">
                              <input
                                ref={(el) => {
                                  scoreInputRefs.current[index] = el;
                                }}
                                type="text"
                                inputMode="decimal"
                                value={rawVal}
                                onChange={(e) =>
                                  setDraftScores((prev) => ({
                                    ...prev,
                                    [student.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => handleScoreKeyDown(index, e)}
                                aria-label={`${student.name} 的得分`}
                                className="w-28 h-8 px-2.5 text-right text-sm font-mono-num bg-[var(--bg-input)] text-[var(--text-primary)] border rounded-md focus:outline-none transition-colors"
                                style={
                                  check.valid
                                    ? { borderColor: 'var(--border-default)' }
                                    : {
                                        borderColor: 'var(--danger-solid)',
                                        backgroundColor: 'var(--danger-bg)',
                                        color: 'var(--danger-text)',
                                      }
                                }
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {formError && (
              <p className="text-xs" role="alert" style={{ color: 'var(--danger-text)' }}>
                {formError}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[var(--border-default)] bg-[var(--bg-hover)] rounded-b-xl">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] border border-[var(--border-default)] rounded-lg transition-colors"
            >
              取消
            </button>
            <button
              ref={saveButtonRef}
              type="submit"
              disabled={submitting}
              className="h-9 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-lg transition-colors"
            >
              {submitting ? '保存中...' : editingQuiz ? '保存修改' : '保存小测成绩'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
