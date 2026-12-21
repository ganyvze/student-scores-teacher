import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { ArrowLeft, Check, Loader2, X } from 'lucide-react';
import type { AiAction, AiProposalStatus, Quiz, Student } from '../types/gradebook';
import { parseScoreInput } from '../utils/gradebookLogic';
import {
  CELL_COLOR_PRESETS,
  buildFrostedCellStyle,
  clampContextMenuPosition,
  getCellColorHex,
  getCellColorLabel,
} from '../utils/cellColors';
import {
  buildAiDiffMatrix,
  calculateDiffColumnAverage,
  calculateDiffRowAverage,
  formatDiffScore,
  updateCellColorInActions,
  updateCellScoreInActions,
  type DiffQuizColumn,
  type DiffStudentRow,
} from '../utils/aiDiff';

interface AiDiffApprovalViewProps {
  students: Student[];
  quizzes: Quiz[];
  actions: AiAction[];
  status: AiProposalStatus;
  applying: boolean;
  resolvedTheme?: 'light' | 'dark';
  errorMessage: string | null;
  onChangeActions: (nextActions: AiAction[]) => void;
  onBack: () => void;
  onWithdraw: () => void;
  onApprove: () => void;
}

interface EditingDiffCell {
  rowKey: string;
  colKey: string;
  draft: string;
  error: string | null;
}

interface ColorMenuState {
  row: DiffStudentRow;
  col: DiffQuizColumn;
  left: number;
  top: number;
}

const COLOR_MENU_WIDTH = 228;
const COLOR_MENU_HEIGHT = 92;

export function AiDiffApprovalView({
  students,
  quizzes,
  actions,
  status,
  applying,
  resolvedTheme = 'light',
  errorMessage,
  onChangeActions,
  onBack,
  onWithdraw,
  onApprove,
}: AiDiffApprovalViewProps) {
  const [editingCell, setEditingCell] = useState<EditingDiffCell | null>(null);
  const [colorMenu, setColorMenu] = useState<ColorMenuState | null>(null);
  const colorMenuRef = useRef<HTMLDivElement | null>(null);
  const readOnly = status !== 'pending' || applying;

  useEffect(() => {
    if (!colorMenu) return;
    function handleOutsideClick(e: globalThis.MouseEvent) {
      if (colorMenuRef.current && colorMenuRef.current.contains(e.target as Node)) return;
      setColorMenu(null);
    }
    function handleEsc(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') setColorMenu(null);
    }
    window.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [colorMenu]);

  const matrix = useMemo(
    () => buildAiDiffMatrix(students, quizzes, actions),
    [students, quizzes, actions],
  );

  function startEditCell(row: DiffStudentRow, col: DiffQuizColumn) {
    if (readOnly || row.isDeleted || col.isDeleted) return;
    const cell = matrix.cells[row.rowKey]?.[col.colKey];
    const current = cell?.newScore;
    setEditingCell({
      rowKey: row.rowKey,
      colKey: col.colKey,
      draft: typeof current === 'number' && Number.isFinite(current) ? String(current) : '',
      error: null,
    });
  }

  function commitEditCell(row: DiffStudentRow, col: DiffQuizColumn) {
    if (!editingCell) return;
    const parsed = parseScoreInput(editingCell.draft, col.maxScore);
    if (!parsed.valid) {
      setEditingCell((prev) =>
        prev ? { ...prev, error: parsed.error ?? '无效分数' } : null,
      );
      return;
    }

    const nextActions = updateCellScoreInActions(
      actions,
      students,
      quizzes,
      row,
      col,
      parsed.value,
    );
    setEditingCell(null);
    onChangeActions(nextActions);
  }

  function handleCellContextMenu(
    row: DiffStudentRow,
    col: DiffQuizColumn,
    e: ReactMouseEvent<HTMLElement>,
  ) {
    if (readOnly || row.isDeleted || col.isDeleted) return;
    e.preventDefault();
    const pos = clampContextMenuPosition(
      e.clientX,
      e.clientY,
      COLOR_MENU_WIDTH,
      COLOR_MENU_HEIGHT,
      window.innerWidth,
      window.innerHeight,
    );
    setEditingCell(null);
    setColorMenu({ row, col, left: pos.left, top: pos.top });
  }

  function handleSelectCellColor(nextColor: string | null) {
    if (!colorMenu) return;
    const nextActions = updateCellColorInActions(
      actions,
      quizzes,
      colorMenu.row,
      colorMenu.col,
      nextColor,
    );
    setColorMenu(null);
    onChangeActions(nextActions);
  }

  function handleKeyDown(
    row: DiffStudentRow,
    col: DiffQuizColumn,
    e: KeyboardEvent<HTMLInputElement>,
  ) {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEditCell(row, col);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingCell(null);
    }
  }

  const newQuizCount = matrix.columns.filter((c) => c.isNew).length;
  const updatedQuizCount = matrix.columns.filter((c) => c.isUpdated).length;
  const deletedQuizCount = matrix.columns.filter((c) => c.isDeleted).length;
  const newStudentCount = matrix.rows.filter((r) => r.isNew).length;
  const renamedStudentCount = matrix.rows.filter((r) => r.isRenamed).length;
  const deletedStudentCount = matrix.rows.filter((r) => r.isDeleted).length;

  return (
    <div className="space-y-4 min-w-0">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回对话
          </button>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[var(--text-primary)] truncate">
              变更审批详情（共 {actions.length} 条）
            </h2>
            <p className="text-xs text-[var(--text-muted)] truncate">
              {[
                matrix.changedCellCount > 0 ? `成绩变动 ${matrix.changedCellCount} 处` : null,
                matrix.changedColorCellCount > 0 ? `颜色变动 ${matrix.changedColorCellCount} 处` : null,
                newStudentCount > 0 ? `新增学生 ${newStudentCount} 人` : null,
                renamedStudentCount > 0 ? `改名 ${renamedStudentCount} 人` : null,
                deletedStudentCount > 0 ? `删除学生 ${deletedStudentCount} 人` : null,
                newQuizCount > 0 ? `新建小测 ${newQuizCount} 次` : null,
                updatedQuizCount > 0 ? `更新小测 ${updatedQuizCount} 次` : null,
                deletedQuizCount > 0 ? `删除小测 ${deletedQuizCount} 次` : null,
              ]
                .filter(Boolean)
                .join(' · ') || '点击单元格微调分数，右键设置颜色'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {status === 'pending' ? (
            <>
              <button
                type="button"
                disabled={applying}
                onClick={onWithdraw}
                className="h-9 px-4 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--bg-card)] hover:bg-[var(--bg-hover)] disabled:opacity-50 border border-[var(--border-default)] rounded-lg transition-colors whitespace-nowrap"
              >
                撤回
              </button>
              <button
                type="button"
                disabled={applying || actions.length === 0}
                onClick={onApprove}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {applying ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                同意并写入
              </button>
            </>
          ) : (
            <span
              className="inline-flex items-center gap-1 h-8 px-3 rounded-lg text-xs font-medium"
              style={
                status === 'applied'
                  ? {
                      backgroundColor: 'var(--delta-up-bg)',
                      color: 'var(--delta-up-text)',
                    }
                  : {
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-muted)',
                    }
              }
            >
              {status === 'applied' ? '已写入成绩表' : '已撤回'}
            </span>
          )}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl px-4 py-2.5 text-xs border"
          style={{
            backgroundColor: 'var(--danger-bg)',
            borderColor: 'var(--danger-border)',
            color: 'var(--danger-text)',
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Diff Matrix Table — matching main gradebook table structure */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl overflow-hidden min-w-0">
        <div
          className="overflow-auto max-h-[calc(100vh-220px)] min-h-[220px] table-scrollbar w-full"
          tabIndex={0}
          aria-label="变更审批对比表格"
        >
          <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr className="bg-[var(--bg-hover)]">
                <th className="sticky top-0 left-0 z-30 bg-[var(--bg-hover)] text-left font-medium text-xs text-[var(--text-secondary)] px-4 py-3 border-b border-r border-[var(--border-default)] min-w-[136px] whitespace-nowrap">
                  学生姓名
                </th>
                {matrix.columns.map((col) => {
                  const classAvg = col.isDeleted
                    ? null
                    : calculateDiffColumnAverage(col.colKey, matrix.rows, matrix.cells);
                  return (
                    <th
                      key={col.colKey}
                      className="sticky top-0 z-20 bg-[var(--bg-hover)] text-right font-medium px-3.5 py-3 border-b border-r border-[var(--border-subtle)] min-w-[156px] align-top"
                      style={
                        col.isDeleted
                          ? {
                              background:
                                'linear-gradient(var(--danger-bg), var(--danger-bg)), var(--bg-hover)',
                            }
                          : col.isNew || col.isUpdated
                            ? {
                                background:
                                  'linear-gradient(var(--delta-up-bg), var(--delta-up-bg)), var(--bg-hover)',
                              }
                            : undefined
                      }
                    >
                      <div className="space-y-0.5 text-left">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {col.isDeleted ? (
                              <span
                                className="line-through"
                                style={{ color: 'var(--danger-text)' }}
                              >
                                {col.title}
                              </span>
                            ) : col.oldTitle && col.oldTitle !== col.title ? (
                              <>
                                <span className="line-through text-[var(--text-faint)] font-normal mr-1">
                                  {col.oldTitle}
                                </span>
                                <span style={{ color: 'var(--delta-up-text)' }}>{col.title}</span>
                              </>
                            ) : (
                              col.title
                            )}
                          </span>
                          {col.isDeleted && (
                            <span
                              className="text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--bg-card)',
                                color: 'var(--danger-text)',
                              }}
                            >
                              删除
                            </span>
                          )}
                          {col.isNew && !col.isDeleted && (
                            <span
                              className="text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--delta-up-bg)',
                                color: 'var(--delta-up-text)',
                              }}
                            >
                              新增
                            </span>
                          )}
                          {col.isUpdated && !col.isNew && !col.isDeleted && (
                            <span
                              className="text-[10px] font-medium px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                color: 'var(--accent-text)',
                              }}
                            >
                              更新
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-normal text-[var(--text-muted)] font-mono-num whitespace-nowrap">
                          {col.oldDate && col.oldDate !== col.date ? (
                            <>
                              <span className="line-through text-[var(--text-faint)] mr-1">
                                {col.oldDate}
                              </span>
                              <span style={{ color: 'var(--delta-up-text)' }}>{col.date}</span>
                            </>
                          ) : (
                            col.date
                          )}
                          {' · 满分 '}
                          {col.oldMaxScore !== null && col.oldMaxScore !== col.maxScore ? (
                            <>
                              <span className="line-through text-[var(--text-faint)] mr-1">
                                {col.oldMaxScore}
                              </span>
                              <span style={{ color: 'var(--delta-up-text)' }}>{col.maxScore}</span>
                            </>
                          ) : (
                            col.maxScore
                          )}
                        </div>
                        <div className="text-[11px] font-normal font-mono-num text-[var(--text-faint)] whitespace-nowrap">
                          均分 {classAvg !== null ? classAvg : '—'}
                        </div>
                      </div>
                    </th>
                  );
                })}
                <th className="sticky top-0 right-0 z-30 text-right font-medium text-xs text-[var(--text-secondary)] px-4 py-3 min-w-[104px] bg-[var(--bg-hover)] border-b border-l border-[var(--border-default)] whitespace-nowrap">
                  历史平均分
                </th>
              </tr>
            </thead>

            <tbody>
              {matrix.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={matrix.columns.length + 2}
                    className="px-4 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    暂无学生数据。
                  </td>
                </tr>
              ) : (
                matrix.rows.map((row) => {
                  const rowAvg = row.isDeleted
                    ? null
                    : calculateDiffRowAverage(row.rowKey, matrix.columns, matrix.cells);
                  return (
                    <tr
                      key={row.rowKey}
                      className="group hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td
                        className="sticky left-0 z-10 bg-[var(--bg-card)] group-hover:bg-[var(--bg-hover)] px-4 py-2.5 border-b border-r border-[var(--border-default)] transition-colors whitespace-nowrap"
                        style={
                          row.isDeleted
                            ? {
                                background:
                                  'linear-gradient(var(--danger-bg), var(--danger-bg)), var(--bg-card)',
                              }
                            : row.isNew
                              ? {
                                  background:
                                    'linear-gradient(var(--delta-up-bg), var(--delta-up-bg)), var(--bg-card)',
                                }
                              : undefined
                        }
                      >
                        <div className="inline-flex items-center gap-1.5 text-sm font-medium">
                          {row.isDeleted ? (
                            <span
                              className="line-through"
                              style={{ color: 'var(--danger-text)' }}
                            >
                              {row.displayName}
                            </span>
                          ) : row.isRenamed && row.oldName ? (
                            <>
                              <span className="line-through text-[var(--text-faint)] font-normal">
                                {row.oldName}
                              </span>
                              <span style={{ color: 'var(--delta-up-text)' }}>
                                {row.displayName}
                              </span>
                            </>
                          ) : (
                            <span
                              style={
                                row.isNew
                                  ? { color: 'var(--delta-up-text)' }
                                  : { color: 'var(--text-primary)' }
                              }
                            >
                              {row.displayName}
                            </span>
                          )}
                          {row.isDeleted && (
                            <span
                              className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: 'var(--bg-card)',
                                color: 'var(--danger-text)',
                              }}
                            >
                              删除
                            </span>
                          )}
                          {row.isNew && !row.isDeleted && (
                            <span
                              className="text-[10px] font-medium px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: 'var(--bg-card)',
                                color: 'var(--delta-up-text)',
                              }}
                            >
                              新
                            </span>
                          )}
                        </div>
                      </td>

                      {matrix.columns.map((col) => {
                        const cell = matrix.cells[row.rowKey]?.[col.colKey];
                        const isRowOrColDeleted = row.isDeleted || col.isDeleted;
                        const isEditing =
                          !isRowOrColDeleted &&
                          editingCell?.rowKey === row.rowKey &&
                          editingCell?.colKey === col.colKey;
                        const frostedStyle = !isRowOrColDeleted
                          ? buildFrostedCellStyle(cell?.newColor, resolvedTheme)
                          : undefined;
                        const oldColorHex = getCellColorHex(cell?.oldColor, resolvedTheme);
                        const newColorHex = getCellColorHex(cell?.newColor, resolvedTheme);

                        return (
                          <td
                            key={col.colKey}
                            onContextMenu={(e) => handleCellContextMenu(row, col, e)}
                            className="px-2 py-1.5 text-right border-b border-r border-[var(--border-subtle)] font-mono-num"
                            style={
                              isRowOrColDeleted
                                ? { backgroundColor: 'var(--danger-bg)' }
                                : cell?.hasScoreDiff && !frostedStyle
                                  ? { backgroundColor: 'var(--delta-up-bg)' }
                                  : undefined
                            }
                          >
                            {isRowOrColDeleted ? (
                              <div className="w-full h-8 px-2 inline-flex items-center justify-end text-sm">
                                {cell?.oldScore !== null && cell?.oldScore !== undefined ? (
                                  <span
                                    className="line-through text-xs"
                                    style={{ color: 'var(--danger-text)' }}
                                  >
                                    {cell.oldScore}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-faint)] text-xs">缺考</span>
                                )}
                              </div>
                            ) : isEditing ? (
                              <div className="flex flex-col items-end">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoFocus
                                  value={editingCell.draft}
                                  placeholder="留空缺考"
                                  onFocus={(e) => e.target.select()}
                                  onChange={(e) =>
                                    setEditingCell((prev) =>
                                      prev ? { ...prev, draft: e.target.value, error: null } : null,
                                    )
                                  }
                                  onBlur={() => commitEditCell(row, col)}
                                  onKeyDown={(e) => handleKeyDown(row, col, e)}
                                  aria-label={`修改 ${row.displayName} ${col.title} 新分数`}
                                  className="w-24 h-7 px-2 text-right text-sm font-mono-num bg-[var(--bg-input)] text-[var(--text-primary)] border rounded-md focus:outline-none"
                                  style={{
                                    borderColor: editingCell.error
                                      ? 'var(--danger-solid)'
                                      : 'var(--accent)',
                                  }}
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
                                disabled={readOnly}
                                onClick={() => startEditCell(row, col)}
                                style={frostedStyle}
                                className={`w-full h-8 px-2 rounded-md inline-flex items-center justify-end gap-1.5 text-sm transition-colors ${
                                  readOnly
                                    ? 'cursor-default'
                                    : frostedStyle
                                      ? 'cursor-pointer hover:brightness-95'
                                      : 'hover:bg-[var(--bg-subtle)] cursor-pointer'
                                }`}
                              >
                                {cell?.hasColorDiff && (
                                  <span
                                    className="inline-flex items-center gap-0.5 mr-auto shrink-0"
                                    aria-label={`颜色从${getCellColorLabel(cell.oldColor)}改为${getCellColorLabel(cell.newColor)}`}
                                  >
                                    {oldColorHex && (
                                      <span
                                        className="w-2 h-2 rounded-full border border-black/15 opacity-55"
                                        style={{ backgroundColor: oldColorHex }}
                                      />
                                    )}
                                    {newColorHex ? (
                                      <span
                                        className="w-2.5 h-2.5 rounded-full border border-white/80 shadow-xs"
                                        style={{ backgroundColor: newColorHex }}
                                      />
                                    ) : (
                                      <span className="inline-flex items-center justify-center w-3 h-3 rounded-full border border-[var(--border-default)] bg-[var(--bg-card)] text-[var(--text-faint)]">
                                        <X className="w-2 h-2" />
                                      </span>
                                    )}
                                  </span>
                                )}
                                {cell?.hasScoreDiff ? (
                                  <>
                                    <span className="line-through text-[var(--text-faint)] text-xs">
                                      {formatDiffScore(cell.oldScore)}
                                    </span>
                                    <span
                                      className="font-semibold"
                                      style={{ color: 'var(--delta-up-text)' }}
                                    >
                                      {formatDiffScore(cell.newScore)}
                                    </span>
                                  </>
                                ) : cell?.newScore !== null && cell?.newScore !== undefined ? (
                                  <span className="text-[var(--text-primary)]">
                                    {cell.newScore}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-faint)] text-xs">缺考</span>
                                )}
                              </button>
                            )}
                          </td>
                        );
                      })}

                      <td
                        className="sticky right-0 z-10 px-4 py-2.5 text-right border-b border-l border-[var(--border-default)] font-mono-num text-sm font-medium text-[var(--text-secondary)] bg-[var(--bg-card)] group-hover:bg-[var(--bg-hover)] whitespace-nowrap transition-colors"
                        style={
                          row.isDeleted
                            ? {
                                background:
                                  'linear-gradient(var(--danger-bg), var(--danger-bg)), var(--bg-card)',
                              }
                            : undefined
                        }
                      >
                        {rowAvg !== null ? rowAvg : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {colorMenu && (
        <div
          ref={colorMenuRef}
          role="menu"
          aria-label="设置审批单元格颜色"
          className="fixed z-50 rounded-xl border border-[var(--border-default)] p-2.5 shadow-xl"
          style={{
            left: colorMenu.left,
            top: colorMenu.top,
            width: COLOR_MENU_WIDTH,
            backgroundColor:
              resolvedTheme === 'dark' ? 'rgba(24, 24, 27, 0.92)' : 'rgba(255, 255, 255, 0.92)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
            <span className="text-[11px] font-medium text-[var(--text-muted)] truncate">
              {colorMenu.row.displayName} · {colorMenu.col.title}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1.5">
            {CELL_COLOR_PRESETS.map((preset) => {
              const activeColor = matrix.cells[colorMenu.row.rowKey]?.[colorMenu.col.colKey]?.newColor;
              const isSelected = activeColor === preset.id;
              const swatch = resolvedTheme === 'dark' ? preset.swatchDark : preset.swatchLight;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectCellColor(preset.id)}
                  aria-label={preset.label}
                  className="w-6 h-6 rounded-full border transition-transform flex items-center justify-center shrink-0"
                  style={{
                    backgroundColor: swatch,
                    borderColor: isSelected ? 'var(--text-primary)' : 'rgba(0,0,0,0.12)',
                    transform: isSelected ? 'scale(1.12)' : undefined,
                  }}
                >
                  {isSelected && <Check className="w-3 h-3 text-white drop-shadow-sm" />}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => handleSelectCellColor(null)}
              aria-label="清除颜色"
              className="w-6 h-6 rounded-full border border-[var(--border-default)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-muted)] flex items-center justify-center shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
