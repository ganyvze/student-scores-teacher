import { useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Pencil,
  Printer,
  QrCode,
  RotateCcw,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { GeneratedParentCodeItem, Student } from '../types/gradebook';
import {
  parseStudentNamesBatch,
  STUDENT_NAME_MAX_LENGTH,
} from '../utils/gradebookLogic';
import {
  generateParentCodeCsv,
  getParentAccessStatus,
} from '../utils/parentCode';

interface StudentManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  onAddStudents: (names: string[]) => Promise<void>;
  onRenameStudent: (studentId: string, newName: string) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
  onGenerateParentCode: (studentId: string) => Promise<GeneratedParentCodeItem | null>;
  onBatchGenerateParentCodes: () => Promise<GeneratedParentCodeItem[]>;
  onToggleParentAccess: (studentId: string, enabled: boolean) => Promise<void>;
  onViewQrCode: (studentId: string) => void;
  onOpenBatchPrintQr: () => void;
  externalOneTimeItem?: GeneratedParentCodeItem | null;
  onClearExternalOneTimeItem?: () => void;
}

interface OneTimeResultState {
  mode: 'single' | 'batch';
  items: GeneratedParentCodeItem[];
}

async function copyToClipboard(text: string): Promise<boolean> {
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

function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function StudentManagerModal({
  isOpen,
  onClose,
  students,
  onAddStudents,
  onRenameStudent,
  onDeleteStudent,
  onGenerateParentCode,
  onBatchGenerateParentCodes,
  onToggleParentAccess,
  onViewQrCode,
  onOpenBatchPrintQr,
  externalOneTimeItem = null,
  onClearExternalOneTimeItem,
}: StudentManagerModalProps) {
  const [singleName, setSingleName] = useState('');
  const [batchText, setBatchText] = useState('');
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; message: string } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [activeStudentActionId, setActiveStudentActionId] = useState<string | null>(null);
  const [oneTimeResult, setOneTimeResult] = useState<OneTimeResultState | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (oneTimeResult) {
          setOneTimeResult(null);
          setCopiedKey(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose, oneTimeResult]);

  useEffect(() => {
    if (!isOpen) {
      setOneTimeResult(null);
      setCopiedKey(null);
      setConfirmDeleteId(null);
      setConfirmResetId(null);
      setEditingId(null);
      setFeedback(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!externalOneTimeItem) return;
    setCopiedKey(null);
    setOneTimeResult({ mode: 'single', items: [externalOneTimeItem] });
    onClearExternalOneTimeItem?.();
  }, [externalOneTimeItem, onClearExternalOneTimeItem]);

  if (!isOpen) return null;

  const existingNames = students.map((s) => s.name.trim());
  const batchPreview = parseStudentNamesBatch(batchText, existingNames);
  const unsetCount = students.filter((s) => getParentAccessStatus(s) === 'unset').length;
  const enabledCount = students.filter((s) => getParentAccessStatus(s) === 'enabled').length;

  function markCopied(key: string) {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  }

  async function handleSingleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = singleName.trim();
    if (!trimmed) return;
    if (existingNames.includes(trimmed)) {
      setFeedback({ type: 'error', message: '已存在同名学生' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onAddStudents([trimmed.slice(0, STUDENT_NAME_MAX_LENGTH)]);
      setSingleName('');
      setFeedback({ type: 'info', message: `已添加学生「${trimmed}」` });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '添加失败，请重试',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBatchSubmit(e: FormEvent) {
    e.preventDefault();
    if (batchPreview.validNames.length === 0) {
      setFeedback({
        type: 'error',
        message:
          batchPreview.skippedDuplicates.length > 0
            ? '已存在同名学生'
            : '请输入至少一位不重复的学生姓名',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onAddStudents(batchPreview.validNames);
      const count = batchPreview.validNames.length;
      const skipped = batchPreview.skippedDuplicates.length;
      setBatchText('');
      setFeedback({
        type: 'info',
        message:
          skipped > 0
            ? `已导入 ${count} 位学生（已跳过 ${skipped} 个重复姓名）`
            : `已成功导入 ${count} 位学生`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '导入失败，请重试',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveRename(studentId: string) {
    const trimmed = editingName.trim().slice(0, STUDENT_NAME_MAX_LENGTH);
    if (!trimmed) return;
    const isDuplicate = students.some((s) => s.id !== studentId && s.name.trim() === trimmed);
    if (isDuplicate) {
      setFeedback({ type: 'error', message: '已存在同名学生' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onRenameStudent(studentId, trimmed);
      setEditingId(null);
      setEditingName('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '修改失败，请重试',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(studentId: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      await onDeleteStudent(studentId);
      setConfirmDeleteId(null);
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '删除失败，请重试',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateSingle(studentId: string) {
    setSubmitting(true);
    setActiveStudentActionId(studentId);
    setFeedback(null);
    try {
      const item = await onGenerateParentCode(studentId);
      setConfirmResetId(null);
      if (item) {
        setCopiedKey(null);
        setOneTimeResult({ mode: 'single', items: [item] });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '生成访问码失败，请重试',
      });
    } finally {
      setSubmitting(false);
      setActiveStudentActionId(null);
    }
  }

  async function handleBatchGenerate() {
    if (unsetCount === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const items = await onBatchGenerateParentCodes();
      if (items.length === 0) {
        setFeedback({ type: 'info', message: '所有学生均已设置访问码' });
        return;
      }
      setCopiedKey(null);
      setOneTimeResult({ mode: 'batch', items });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '批量生成失败，请重试',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleAccess(studentId: string, nextEnabled: boolean) {
    setSubmitting(true);
    setActiveStudentActionId(studentId);
    setFeedback(null);
    try {
      await onToggleParentAccess(studentId, nextEnabled);
      setFeedback({
        type: 'info',
        message: nextEnabled ? '已启用该学生的家长访问' : '已停用该学生的家长访问',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : '状态切换失败，请重试',
      });
    } finally {
      setSubmitting(false);
      setActiveStudentActionId(null);
    }
  }

  async function handleCopySingle(key: string, text: string) {
    const ok = await copyToClipboard(text);
    if (ok) markCopied(key);
  }

  async function handleCopyAllBatch() {
    if (!oneTimeResult) return;
    const text = oneTimeResult.items.map((item) => `${item.name}\t${item.code}`).join('\n');
    const ok = await copyToClipboard(text);
    if (ok) markCopied('all');
  }

  function handleExportCsv() {
    if (!oneTimeResult || oneTimeResult.items.length === 0) return;
    const csv = generateParentCodeCsv(
      oneTimeResult.items.map((item) => ({ name: item.name, code: item.code })),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `家长端访问码发放清单_${getTodayDateString()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function closeOneTimeModal() {
    setOneTimeResult(null);
    setCopiedKey(null);
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        style={{ backgroundColor: 'var(--bg-overlay)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-manager-title"
      >
        <div className="w-full max-w-3xl bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl flex flex-col max-h-[88vh]">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)]">
            <div>
              <h2
                id="student-manager-title"
                className="text-base font-semibold text-[var(--text-primary)]"
              >
                管理学生名单
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                当前共 {students.length} 名学生 · 已启用家长访问 {enabledCount} 人
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭管理学生窗口"
              className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto space-y-6">
            {/* Add / Batch Import Switcher */}
            <div>
              <div className="inline-flex items-center p-1 bg-[var(--bg-subtle)] rounded-lg mb-4">
                <button
                  type="button"
                  onClick={() => {
                    setMode('single');
                    setFeedback(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'single'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  添加单个学生
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('batch');
                    setFeedback(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    mode === 'batch'
                      ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  批量导入名单
                </button>
              </div>

              {mode === 'single' ? (
                <form onSubmit={handleSingleSubmit} className="flex items-center gap-2.5">
                  <label htmlFor="single-student-name" className="sr-only">
                    学生姓名
                  </label>
                  <input
                    id="single-student-name"
                    type="text"
                    value={singleName}
                    onChange={(e) => {
                      setSingleName(e.target.value);
                      if (feedback?.type === 'error') setFeedback(null);
                    }}
                    maxLength={STUDENT_NAME_MAX_LENGTH}
                    placeholder="输入学生姓名，按回车添加"
                    className="flex-1 h-10 px-3 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-faint)]"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !singleName.trim()}
                    className="h-10 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    添加
                  </button>
                </form>
              ) : (
                <form onSubmit={handleBatchSubmit} className="space-y-3">
                  <label
                    htmlFor="batch-student-names"
                    className="block text-xs text-[var(--text-secondary)]"
                  >
                    每行输入一位学生姓名
                  </label>
                  <textarea
                    id="batch-student-names"
                    rows={5}
                    value={batchText}
                    onChange={(e) => {
                      setBatchText(e.target.value);
                      if (feedback?.type === 'error') setFeedback(null);
                    }}
                    className="w-full p-3 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-lg focus:outline-none focus:border-[var(--accent)] resize-y"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      待导入 {batchPreview.validNames.length} 人
                      {batchPreview.skippedDuplicates.length > 0 &&
                        ` · 自动去重 ${batchPreview.skippedDuplicates.length} 人`}
                    </span>
                    <button
                      type="submit"
                      disabled={submitting || !batchText.trim()}
                      className="h-9 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      批量导入
                    </button>
                  </div>
                </form>
              )}

              {feedback && (
                <p
                  className="mt-2.5 text-xs"
                  style={{
                    color:
                      feedback.type === 'error' ? 'var(--danger-text)' : 'var(--accent-text)',
                  }}
                  role={feedback.type === 'error' ? 'alert' : 'status'}
                >
                  {feedback.message}
                </p>
              )}
            </div>

            {/* Existing Students List + Parent Access Code Controls */}
            <div className="border-t border-[var(--border-default)] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3">
                <h3 className="text-xs font-medium text-[var(--text-muted)]">
                  已录入学生（{students.length}）
                </h3>
                {students.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={onOpenBatchPrintQr}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      批量打印全班二维码
                    </button>
                    <button
                      type="button"
                      disabled={submitting || unsetCount === 0}
                      onClick={() => void handleBatchGenerate()}
                      className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 disabled:opacity-45 rounded-lg transition-opacity whitespace-nowrap shrink-0"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      批量生成访问码
                      {unsetCount > 0 && <span className="tabular-nums">（{unsetCount}）</span>}
                    </button>
                  </div>
                )}
              </div>

              {students.length === 0 ? (
                <p className="text-sm text-[var(--text-faint)] py-6 text-center border border-dashed border-[var(--border-default)] rounded-lg">
                  暂无学生，请在上方添加或导入名单
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] border border-[var(--border-default)] rounded-lg overflow-hidden">
                  {students.map((student, index) => {
                    const isEditing = editingId === student.id;
                    const isConfirmingDelete = confirmDeleteId === student.id;
                    const isConfirmingReset = confirmResetId === student.id;
                    const status = getParentAccessStatus(student);
                    const isBusy = submitting && activeStudentActionId === student.id;

                    return (
                      <li
                        key={student.id}
                        className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 px-3.5 py-2.5 bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="text-xs text-[var(--text-faint)] font-mono-num w-6 shrink-0">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          {isEditing ? (
                            <input
                              type="text"
                              value={editingName}
                              onChange={(e) => {
                                setEditingName(e.target.value);
                                if (feedback?.type === 'error') setFeedback(null);
                              }}
                              maxLength={STUDENT_NAME_MAX_LENGTH}
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void handleSaveRename(student.id);
                                } else if (e.key === 'Escape') {
                                  setEditingId(null);
                                  setFeedback(null);
                                }
                              }}
                              aria-label={`修改学生 ${student.name} 的姓名`}
                              className="h-8 px-2.5 text-sm bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--accent)] rounded-md focus:outline-none w-full max-w-[180px]"
                            />
                          ) : (
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                                {student.name}
                              </span>
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded whitespace-nowrap shrink-0"
                                style={
                                  status === 'enabled'
                                    ? {
                                        backgroundColor: 'var(--delta-up-bg)',
                                        color: 'var(--delta-up-text)',
                                      }
                                    : status === 'disabled'
                                      ? {
                                          backgroundColor: 'var(--danger-bg)',
                                          color: 'var(--danger-text)',
                                        }
                                      : {
                                          backgroundColor: 'var(--bg-subtle)',
                                          color: 'var(--text-muted)',
                                        }
                                }
                              >
                                {status === 'enabled'
                                  ? '已启用'
                                  : status === 'disabled'
                                    ? '已停用'
                                    : '未生成'}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0 ml-auto">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSaveRename(student.id)}
                                disabled={submitting || !editingName.trim()}
                                aria-label={`保存 ${student.name} 的修改`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                保存
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setFeedback(null);
                                }}
                                className="px-2.5 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md transition-colors"
                              >
                                取消
                              </button>
                            </>
                          ) : isConfirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleConfirmDelete(student.id)}
                                disabled={submitting}
                                className="px-2.5 py-1 text-xs font-medium text-white rounded-md transition-colors"
                                style={{ backgroundColor: 'var(--danger-solid)' }}
                              >
                                确认删除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md transition-colors"
                              >
                                取消
                              </button>
                            </div>
                          ) : isConfirmingReset ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleGenerateSingle(student.id)}
                                disabled={submitting}
                                className="px-2.5 py-1 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-md transition-colors whitespace-nowrap"
                              >
                                {isBusy ? '重置中...' : '确认重置凭据'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmResetId(null)}
                                className="px-2 py-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded-md transition-colors"
                              >
                                取消
                              </button>
                            </div>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => onViewQrCode(student.id)}
                                aria-label={`查看 ${student.name} 的二维码`}
                                className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-md transition-colors whitespace-nowrap"
                              >
                                <QrCode className="w-3 h-3 text-[var(--text-muted)]" />
                                查看二维码
                              </button>
                              {status === 'unset' ? (
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => void handleGenerateSingle(student.id)}
                                  className="inline-flex items-center gap-1 h-7 px-2.5 text-xs font-medium text-[var(--accent-text)] bg-[var(--accent-soft)] hover:opacity-85 disabled:opacity-45 rounded-md transition-opacity whitespace-nowrap"
                                >
                                  <KeyRound className="w-3 h-3" />
                                  {isBusy ? '生成中...' : '生成访问码'}
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() =>
                                      void handleToggleAccess(student.id, status === 'disabled')
                                    }
                                    aria-label={
                                      status === 'enabled'
                                        ? `停用 ${student.name} 的家长访问`
                                        : `启用 ${student.name} 的家长访问`
                                    }
                                    className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-md transition-colors whitespace-nowrap"
                                  >
                                    {status === 'enabled' ? (
                                      <>
                                        <ShieldOff className="w-3 h-3 text-[var(--text-muted)]" />
                                        停用
                                      </>
                                    ) : (
                                      <>
                                        <ShieldCheck
                                          className="w-3 h-3"
                                          style={{ color: 'var(--delta-up-text)' }}
                                        />
                                        启用
                                      </>
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={submitting}
                                    onClick={() => {
                                      setConfirmResetId(student.id);
                                      setConfirmDeleteId(null);
                                      setEditingId(null);
                                    }}
                                    title="重置凭据（访问码 + 二维码）"
                                    aria-label={`重置 ${student.name} 的凭据（访问码 + 二维码）`}
                                    className="inline-flex items-center gap-1 h-7 px-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-md transition-colors whitespace-nowrap"
                                  >
                                    <RotateCcw className="w-3 h-3 text-[var(--text-muted)]" />
                                    重置凭据
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(student.id);
                                  setEditingName(student.name);
                                  setConfirmDeleteId(null);
                                  setConfirmResetId(null);
                                  setFeedback(null);
                                }}
                                aria-label={`编辑学生 ${student.name}`}
                                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-md transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteId(student.id);
                                  setConfirmResetId(null);
                                  setEditingId(null);
                                }}
                                aria-label={`删除学生 ${student.name}`}
                                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] rounded-md transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* One-Time Plaintext Parent Access Code Display Modal */}
      {oneTimeResult && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--bg-overlay)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="parent-code-modal-title"
        >
          <div className="w-full max-w-lg bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl flex flex-col max-h-[85vh] shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border-default)]">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[var(--accent)]" />
                <h3
                  id="parent-code-modal-title"
                  className="text-base font-semibold text-[var(--text-primary)]"
                >
                  {oneTimeResult.mode === 'single'
                    ? '学生专属访问码'
                    : `访问码发放清单（共 ${oneTimeResult.items.length} 位）`}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeOneTimeModal}
                aria-label="关闭访问码弹窗"
                className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <p
                className="text-xs leading-relaxed px-3.5 py-2.5 rounded-lg border"
                style={{
                  backgroundColor: 'var(--danger-bg)',
                  borderColor: 'var(--danger-border)',
                  color: 'var(--danger-text)',
                }}
              >
                访问码仅在此刻明文展示一次，关闭窗口后将无法再次查看（旧访问码、旧二维码与家长端登录状态已同步失效）。登录二维码可随时点击「查看二维码」重新查看或下载。
              </p>

              {oneTimeResult.mode === 'single' ? (
                <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-subtle)] p-5 text-center space-y-2">
                  <div className="text-sm text-[var(--text-secondary)]">
                    {oneTimeResult.items[0].name}
                  </div>
                  <div className="font-mono-num text-2xl sm:text-3xl font-bold tracking-[0.14em] text-[var(--text-primary)] select-all">
                    {oneTimeResult.items[0].code}
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopySingle(
                          oneTimeResult.items[0].studentId,
                          oneTimeResult.items[0].code,
                        )
                      }
                      className="inline-flex items-center gap-1.5 h-9 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors"
                    >
                      {copiedKey === oneTimeResult.items[0].studentId ? (
                        <>
                          <Check className="w-4 h-4" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4" />
                          一键复制
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)] border border-[var(--border-default)] rounded-lg overflow-hidden">
                  {oneTimeResult.items.map((item) => {
                    const isCopied = copiedKey === item.studentId;
                    return (
                      <li
                        key={item.studentId}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[var(--bg-card)]"
                      >
                        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                          {item.name}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono-num text-sm font-semibold tracking-wider text-[var(--text-primary)] select-all">
                            {item.code}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopySingle(item.studentId, `${item.name}\t${item.code}`)
                            }
                            aria-label={`复制 ${item.name} 的访问码`}
                            className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-md transition-colors"
                          >
                            {isCopied ? (
                              <Check
                                className="w-3.5 h-3.5"
                                style={{ color: 'var(--delta-up-text)' }}
                              />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 px-6 py-4 border-t border-[var(--border-default)]">
              {oneTimeResult.mode === 'batch' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyAllBatch()}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap"
                  >
                    {copiedKey === 'all' ? (
                      <>
                        <Check
                          className="w-3.5 h-3.5"
                          style={{ color: 'var(--delta-up-text)' }}
                        />
                        已复制全部
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        一键复制全部
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出 CSV
                  </button>
                </div>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={closeOneTimeModal}
                className="h-9 px-4 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors whitespace-nowrap"
              >
                我已保存，关闭
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

