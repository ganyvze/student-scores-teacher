import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Trash2, UserPlus, Users, X, Check } from 'lucide-react';
import type { Student } from '../types/gradebook';
import {
  parseStudentNamesBatch,
  STUDENT_NAME_MAX_LENGTH,
} from '../utils/gradebookLogic';

interface StudentManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: Student[];
  onAddStudents: (names: string[]) => Promise<void>;
  onRenameStudent: (studentId: string, newName: string) => Promise<void>;
  onDeleteStudent: (studentId: string) => Promise<void>;
}

export function StudentManagerModal({
  isOpen,
  onClose,
  students,
  onAddStudents,
  onRenameStudent,
  onDeleteStudent,
}: StudentManagerModalProps) {
  const [singleName, setSingleName] = useState('');
  const [batchText, setBatchText] = useState('');
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const existingNames = students.map((s) => s.name);
  const batchPreview = parseStudentNamesBatch(batchText, existingNames);

  async function handleSingleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = singleName.trim();
    if (!trimmed) return;
    if (existingNames.includes(trimmed)) {
      setFeedback(`「${trimmed}」已在学生名单中`);
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onAddStudents([trimmed.slice(0, STUDENT_NAME_MAX_LENGTH)]);
      setSingleName('');
      setFeedback(`已添加学生「${trimmed}」`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBatchSubmit(e: FormEvent) {
    e.preventDefault();
    if (batchPreview.validNames.length === 0) {
      setFeedback('请输入至少一位不重复的学生姓名');
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await onAddStudents(batchPreview.validNames);
      const count = batchPreview.validNames.length;
      const skipped = batchPreview.skippedDuplicates.length;
      setBatchText('');
      setFeedback(
        skipped > 0
          ? `已导入 ${count} 位学生（已跳过 ${skipped} 个重复姓名）`
          : `已成功导入 ${count} 位学生`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveRename(studentId: string) {
    const trimmed = editingName.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await onRenameStudent(studentId, trimmed);
      setEditingId(null);
      setEditingName('');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(studentId: string) {
    setSubmitting(true);
    try {
      await onDeleteStudent(studentId);
      setConfirmDeleteId(null);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-manager-title"
    >
      <div className="w-full max-w-xl bg-white border border-[#E2E8F0] rounded-xl flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0]">
          <div>
            <h2 id="student-manager-title" className="text-base font-semibold text-[#0F172A]">
              管理学生名单
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              当前共 {students.length} 名学生
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭管理学生窗口"
            className="p-2 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6">
          {/* Add / Batch Import Switcher */}
          <div>
            <div className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-lg mb-4">
              <button
                type="button"
                onClick={() => {
                  setMode('single');
                  setFeedback(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'single'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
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
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-[#64748B] hover:text-[#0F172A]'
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
                  onChange={(e) => setSingleName(e.target.value)}
                  maxLength={STUDENT_NAME_MAX_LENGTH}
                  placeholder="输入学生姓名，按回车添加"
                  className="flex-1 h-10 px-3 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
                <button
                  type="submit"
                  disabled={submitting || !singleName.trim()}
                  className="h-10 px-4 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  添加
                </button>
              </form>
            ) : (
              <form onSubmit={handleBatchSubmit} className="space-y-3">
                <label htmlFor="batch-student-names" className="block text-xs text-[#475569]">
                  每行输入一位学生姓名
                </label>
                <textarea
                  id="batch-student-names"
                  rows={5}
                  value={batchText}
                  onChange={(e) => setBatchText(e.target.value)}
                  className="w-full p-3 text-sm bg-white border border-[#E2E8F0] rounded-lg focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15 resize-y"
                />
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-[#64748B] tabular-nums">
                    待导入 {batchPreview.validNames.length} 人
                    {batchPreview.skippedDuplicates.length > 0 &&
                      ` · 自动去重 ${batchPreview.skippedDuplicates.length} 人`}
                  </span>
                  <button
                    type="submit"
                    disabled={submitting || batchPreview.validNames.length === 0}
                    className="h-9 px-4 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    批量导入
                  </button>
                </div>
              </form>
            )}

            {feedback && (
              <p className="mt-2.5 text-xs text-[#2563EB]" role="status">
                {feedback}
              </p>
            )}
          </div>

          {/* Existing Students List */}
          <div className="border-t border-[#E2E8F0] pt-5">
            <h3 className="text-xs font-medium text-[#64748B] mb-3">
              已录入学生（{students.length}）
            </h3>
            {students.length === 0 ? (
              <p className="text-sm text-[#94A3B8] py-6 text-center border border-dashed border-[#E2E8F0] rounded-lg">
                暂无学生，请在上方添加或导入名单
              </p>
            ) : (
              <ul className="divide-y divide-[#F1F5F9] border border-[#E2E8F0] rounded-lg overflow-hidden">
                {students.map((student, index) => {
                  const isEditing = editingId === student.id;
                  const isConfirmingDelete = confirmDeleteId === student.id;
                  return (
                    <li
                      key={student.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white hover:bg-[#F8FAFC] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="text-xs text-[#94A3B8] font-mono-num w-6 shrink-0">
                          {String(index + 1).padStart(2, '0')}
                        </span>
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            maxLength={STUDENT_NAME_MAX_LENGTH}
                            autoFocus
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                void handleSaveRename(student.id);
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            aria-label={`修改学生 ${student.name} 的姓名`}
                            className="h-8 px-2.5 text-sm border border-[#2563EB] rounded-md focus:outline-none w-full max-w-[220px]"
                          />
                        ) : (
                          <span className="text-sm font-medium text-[#0F172A] truncate">
                            {student.name}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleSaveRename(student.id)}
                              disabled={submitting || !editingName.trim()}
                              aria-label={`保存 ${student.name} 的修改`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-md transition-colors"
                            >
                              <Check className="w-3.5 h-3.5" />
                              保存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 text-xs text-[#64748B] hover:text-[#0F172A] rounded-md transition-colors"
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
                              className="px-2.5 py-1 text-xs font-medium text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md transition-colors"
                            >
                              确认删除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs text-[#64748B] hover:text-[#0F172A] rounded-md transition-colors"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(student.id);
                                setEditingName(student.name);
                                setConfirmDeleteId(null);
                              }}
                              aria-label={`编辑学生 ${student.name}`}
                              className="p-1.5 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-md transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(student.id);
                                setEditingId(null);
                              }}
                              aria-label={`删除学生 ${student.name}`}
                              className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded-md transition-colors"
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
  );
}
