import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronDown, Copy, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { GradeClass } from '../types/gradebook';
import { CLASS_NAME_MAX_LENGTH, sortClassesByName } from '../utils/gradebookLogic';

interface ClassSelectorProps {
  classes: GradeClass[];
  activeClassId: string;
  onSelectClass: (classId: string) => void;
  onCreateClass: (name: string) => Promise<void>;
  onCopyClass: (classId: string) => Promise<void>;
  onRenameClass: (classId: string, name: string) => Promise<void>;
  onDeleteClass: (classId: string) => Promise<void>;
  disabled?: boolean;
}

export function ClassSelector({
  classes,
  activeClassId,
  onSelectClass,
  onCreateClass,
  onCopyClass,
  onRenameClass,
  onDeleteClass,
  disabled = false,
}: ClassSelectorProps) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copyingClassId, setCopyingClassId] = useState<string | null>(null);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  const sortedClasses = useMemo(() => sortClassesByName(classes), [classes]);
  const activeClass = useMemo(
    () => sortedClasses.find((c) => c.id === activeClassId) ?? sortedClasses[0] ?? null,
    [sortedClasses, activeClassId],
  );

  const resetTransientStates = () => {
    setAdding(false);
    setNewName('');
    setError(null);
    setEditingClassId(null);
    setEditingName('');
    setConfirmDeleteId(null);
    setRowError(null);
  };

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        resetTransientStates();
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (editingClassId) {
          setEditingClassId(null);
          setEditingName('');
          setRowError(null);
        } else if (confirmDeleteId) {
          setConfirmDeleteId(null);
          setRowError(null);
        } else if (adding) {
          setAdding(false);
          setError(null);
          setNewName('');
        } else {
          setOpen(false);
        }
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, adding, editingClassId, confirmDeleteId]);

  useEffect(() => {
    if (open && adding) {
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, adding]);

  useEffect(() => {
    if (open && editingClassId) {
      window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
    }
  }, [open, editingClassId]);

  async function handleSubmitNewClass(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmed = newName.trim().slice(0, CLASS_NAME_MAX_LENGTH);
    if (!trimmed) {
      setError('请输入班级名称');
      return;
    }
    if (classes.some((c) => c.name.trim() === trimmed)) {
      setError('已存在同名班级');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onCreateClass(trimmed);
      setNewName('');
      setAdding(false);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建班级失败，请重试');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyRow(classId: string) {
    if (copyingClassId || rowBusyId || submitting) return;
    setCopyingClassId(classId);
    setRowError(null);
    setAdding(false);
    setEditingClassId(null);
    setConfirmDeleteId(null);
    try {
      await onCopyClass(classId);
      setOpen(false);
      resetTransientStates();
    } catch (err) {
      setRowError(err instanceof Error ? err.message : '复制班级失败，请重试');
    } finally {
      setCopyingClassId(null);
    }
  }

  async function handleSubmitRename(e: FormEvent, classId: string) {
    e.preventDefault();
    if (rowBusyId || copyingClassId) return;
    const trimmed = editingName.trim().slice(0, CLASS_NAME_MAX_LENGTH);
    if (!trimmed) {
      setRowError('请输入班级名称');
      return;
    }
    if (classes.some((c) => c.id !== classId && c.name.trim() === trimmed)) {
      setRowError('已存在同名班级');
      return;
    }

    setRowBusyId(classId);
    setRowError(null);
    try {
      await onRenameClass(classId, trimmed);
      setEditingClassId(null);
      setEditingName('');
    } catch (err) {
      setRowError(err instanceof Error ? err.message : '重命名失败，请重试');
    } finally {
      setRowBusyId(null);
    }
  }

  async function handleConfirmDelete(classId: string) {
    if (rowBusyId || copyingClassId || classes.length <= 1) return;
    setRowBusyId(classId);
    setRowError(null);
    try {
      await onDeleteClass(classId);
      setConfirmDeleteId(null);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : '删除班级失败，请重试');
    } finally {
      setRowBusyId(null);
    }
  }

  const anyBusy = submitting || Boolean(copyingClassId) || Boolean(rowBusyId);

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        disabled={disabled || !activeClass}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="选择班级"
        data-testid="class-selector-trigger"
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (!next) {
              resetTransientStates();
            }
            return next;
          });
        }}
        className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-page)] hover:bg-[var(--bg-subtle)] border border-[var(--border-default)] rounded-lg transition-colors max-w-[128px] sm:max-w-[190px] disabled:opacity-50"
      >
        <span className="truncate">{activeClass?.name ?? '默认班级'}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          data-testid="class-selector-menu"
          className="absolute left-0 top-full mt-1.5 w-[min(18rem,calc(100vw-6.5rem))] sm:w-72 bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl shadow-lg z-50 overflow-hidden"
        >
          <div
            role="listbox"
            aria-label="班级列表"
            className="max-h-64 overflow-y-auto table-scrollbar py-1"
          >
            {sortedClasses.map((cls) => {
              const selected = cls.id === activeClass?.id;
              const isEditing = editingClassId === cls.id;
              const isConfirmingDelete = confirmDeleteId === cls.id;
              const isCopying = copyingClassId === cls.id;
              const isRowBusy = rowBusyId === cls.id;

              if (isEditing) {
                return (
                  <div key={cls.id} data-testid="class-selector-row" className="px-2 py-1.5">
                    <form
                      onSubmit={(e) => void handleSubmitRename(e, cls.id)}
                      className="space-y-1.5"
                    >
                      <div className="flex items-center gap-1">
                        <input
                          ref={renameInputRef}
                          type="text"
                          value={editingName}
                          onChange={(e) => {
                            setEditingName(e.target.value);
                            if (rowError) setRowError(null);
                          }}
                          maxLength={CLASS_NAME_MAX_LENGTH}
                          aria-label={`重命名班级 ${cls.name}`}
                          disabled={isRowBusy}
                          data-testid="rename-class-input"
                          className="flex-1 min-w-0 h-7 px-2 text-xs bg-[var(--bg-page)] border border-[var(--border-default)] focus:border-[var(--accent)] rounded-md text-[var(--text-primary)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          aria-label={`确认重命名 ${cls.name}`}
                          disabled={isRowBusy}
                          data-testid="confirm-rename-class-button"
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 shrink-0 transition-colors"
                        >
                          {isRowBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label="取消重命名"
                          disabled={isRowBusy}
                          onClick={() => {
                            setEditingClassId(null);
                            setEditingName('');
                            setRowError(null);
                          }}
                          className="w-7 h-7 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] shrink-0 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {rowError && (
                        <div
                          role="alert"
                          className="text-[11px] leading-snug px-0.5"
                          style={{ color: 'var(--danger-text)' }}
                        >
                          {rowError}
                        </div>
                      )}
                    </form>
                  </div>
                );
              }

              if (isConfirmingDelete) {
                return (
                  <div
                    key={cls.id}
                    data-testid="class-selector-row"
                    className="px-2.5 py-2 space-y-1.5"
                    style={{ backgroundColor: 'var(--danger-bg)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-xs font-medium truncate"
                        style={{ color: 'var(--danger-text)' }}
                      >
                        确认删除「{cls.name}」？
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={isRowBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            setRowError(null);
                          }}
                          className="h-6 px-2 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] border border-[var(--border-default)] rounded-md transition-colors"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={isRowBusy}
                          data-testid="confirm-delete-class-button"
                          onClick={() => void handleConfirmDelete(cls.id)}
                          className="inline-flex items-center justify-center gap-1 h-6 px-2 text-[11px] font-medium text-white rounded-md disabled:opacity-50 transition-colors"
                          style={{ backgroundColor: 'var(--danger-text)' }}
                        >
                          {isRowBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : '删除'}
                        </button>
                      </div>
                    </div>
                    {rowError && (
                      <div
                        role="alert"
                        className="text-[11px] leading-snug"
                        style={{ color: 'var(--danger-text)' }}
                      >
                        {rowError}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <div
                  key={cls.id}
                  data-testid="class-selector-row"
                  className={`group flex items-center gap-1 transition-colors ${
                    selected
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={anyBusy}
                    data-testid="class-selector-option"
                    onClick={() => {
                      onSelectClass(cls.id);
                      setOpen(false);
                      resetTransientStates();
                    }}
                    className={`flex-1 min-w-0 flex items-center gap-1.5 pl-3 pr-1 py-2 text-left text-xs ${
                      selected ? 'font-medium' : ''
                    }`}
                  >
                    <span className="truncate">{cls.name}</span>
                    {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                  </button>

                  <div className="flex items-center gap-0.5 pr-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`复制班级 ${cls.name}`}
                      disabled={anyBusy}
                      data-testid="copy-class-button"
                      onClick={() => void handleCopyRow(cls.id)}
                      className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
                    >
                      {isCopying ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`重命名班级 ${cls.name}`}
                      disabled={anyBusy}
                      data-testid="rename-class-button"
                      onClick={() => {
                        setAdding(false);
                        setError(null);
                        setConfirmDeleteId(null);
                        setRowError(null);
                        setEditingClassId(cls.id);
                        setEditingName(cls.name);
                      }}
                      className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40 transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {classes.length > 1 && (
                      <button
                        type="button"
                        aria-label={`删除班级 ${cls.name}`}
                        disabled={anyBusy}
                        data-testid="delete-class-button"
                        onClick={() => {
                          setAdding(false);
                          setError(null);
                          setEditingClassId(null);
                          setEditingName('');
                          setRowError(null);
                          setConfirmDeleteId(cls.id);
                        }}
                        className="w-6 h-6 inline-flex items-center justify-center rounded-md text-[var(--text-muted)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] disabled:opacity-40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {rowError && !editingClassId && !confirmDeleteId && (
            <div
              role="alert"
              className="px-3 py-1.5 text-[11px] border-t border-[var(--border-subtle)]"
              style={{ color: 'var(--danger-text)', backgroundColor: 'var(--danger-bg)' }}
            >
              {rowError}
            </div>
          )}

          <div className="border-t border-[var(--border-subtle)]">
            {adding ? (
              <form onSubmit={(e) => void handleSubmitNewClass(e)} className="p-2.5 space-y-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (error) setError(null);
                  }}
                  maxLength={CLASS_NAME_MAX_LENGTH}
                  placeholder="班级名称"
                  disabled={submitting}
                  data-testid="new-class-input"
                  className="w-full h-8 px-2.5 text-xs bg-[var(--bg-page)] border border-[var(--border-default)] focus:border-[var(--accent)] rounded-lg text-[var(--text-primary)] placeholder:text-[var(--text-faint)] focus:outline-none"
                />
                {error && (
                  <div
                    role="alert"
                    className="text-[11px] leading-snug"
                    style={{ color: 'var(--danger-text)' }}
                  >
                    {error}
                  </div>
                )}
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setAdding(false);
                      setNewName('');
                      setError(null);
                    }}
                    className="h-7 px-2.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] rounded-md transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="confirm-add-class-button"
                    className="inline-flex items-center justify-center gap-1 h-7 px-2.5 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 rounded-md transition-colors"
                  >
                    {submitting ? <Loader2 className="w-3 h-3 animate-spin" /> : '添加'}
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                aria-label="添加班级"
                disabled={anyBusy}
                data-testid="add-class-button"
                onClick={() => {
                  setEditingClassId(null);
                  setEditingName('');
                  setConfirmDeleteId(null);
                  setRowError(null);
                  setAdding(true);
                  setError(null);
                }}
                className="w-full h-9 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-text)] hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
