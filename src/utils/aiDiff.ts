import type { AiAction, Quiz, Student } from '../types/gradebook';
import { roundToOneDecimal, sortQuizzesChronologically } from './gradebookLogic';

export interface DiffStudentRow {
  rowKey: string;
  studentId: string | null;
  tempStudentName: string | null;
  displayName: string;
  oldName: string | null;
  isNew: boolean;
  isRenamed: boolean;
  hasAnyChange: boolean;
}

export interface DiffQuizColumn {
  colKey: string;
  quizId: string | null;
  tempQuizKey: string | null;
  title: string;
  date: string;
  maxScore: number;
  oldTitle: string | null;
  oldDate: string | null;
  oldMaxScore: number | null;
  isNew: boolean;
  isUpdated: boolean;
}

export type DiffCellStatus = 'unchanged' | 'changed' | 'added' | 'deleted';

export interface DiffCellData {
  rowKey: string;
  colKey: string;
  oldScore: number | null;
  newScore: number | null;
  status: DiffCellStatus;
  hasDiff: boolean;
}

export interface AiDiffMatrix {
  rows: DiffStudentRow[];
  columns: DiffQuizColumn[];
  cells: Record<string, Record<string, DiffCellData>>;
  changedCellCount: number;
  changedRowCount: number;
}

export function getStudentRowKey(studentId: string | null | undefined, tempStudentName?: string | null): string {
  if (studentId) return `stu:${studentId}`;
  return `new_stu:${(tempStudentName ?? '').trim()}`;
}

export function getQuizColKey(quizId: string | null | undefined, tempQuizKey?: string | null): string {
  if (quizId) return `quiz:${quizId}`;
  return `new_quiz:${(tempQuizKey ?? '').trim()}`;
}

export function buildAiDiffMatrix(
  students: Student[],
  quizzes: Quiz[],
  actions: AiAction[],
): AiDiffMatrix {
  const rowMap = new Map<string, DiffStudentRow>();
  const rowOrder: string[] = [];
  const studentNameToKey = new Map<string, string>();

  for (const s of students) {
    const key = getStudentRowKey(s.id);
    rowMap.set(key, {
      rowKey: key,
      studentId: s.id,
      tempStudentName: null,
      displayName: s.name,
      oldName: null,
      isNew: false,
      isRenamed: false,
      hasAnyChange: false,
    });
    rowOrder.push(key);
    studentNameToKey.set(s.name.trim(), key);
  }

  const colMap = new Map<string, DiffQuizColumn>();
  const colOrder: string[] = [];
  const quizTitleToKey = new Map<string, string>();
  const originalQuizzesById = new Map<string, Quiz>();

  const sortedExisting = sortQuizzesChronologically(quizzes);
  for (const q of sortedExisting) {
    const key = getQuizColKey(q.id);
    originalQuizzesById.set(q.id, q);
    colMap.set(key, {
      colKey: key,
      quizId: q.id,
      tempQuizKey: null,
      title: q.title,
      date: q.date,
      maxScore: q.maxScore,
      oldTitle: null,
      oldDate: null,
      oldMaxScore: null,
      isNew: false,
      isUpdated: false,
    });
    colOrder.push(key);
    quizTitleToKey.set(q.title.trim(), key);
  }

  // Pass 1: apply student additions/renames and quiz creations/updates
  for (const action of actions) {
    if (action.type === 'add_student') {
      const trimmed = action.name.trim();
      if (!trimmed) continue;
      const existingKey = studentNameToKey.get(trimmed);
      if (!existingKey) {
        const key = getStudentRowKey(null, trimmed);
        if (!rowMap.has(key)) {
          rowMap.set(key, {
            rowKey: key,
            studentId: null,
            tempStudentName: trimmed,
            displayName: trimmed,
            oldName: null,
            isNew: true,
            isRenamed: false,
            hasAnyChange: true,
          });
          rowOrder.push(key);
          studentNameToKey.set(trimmed, key);
        }
      }
    } else if (action.type === 'rename_student') {
      const key = getStudentRowKey(action.studentId);
      const row = rowMap.get(key);
      if (row) {
        const nextName = action.newName.trim();
        if (nextName && nextName !== row.displayName) {
          row.oldName = row.oldName ?? action.oldName ?? row.displayName;
          row.displayName = nextName;
          row.isRenamed = true;
          row.hasAnyChange = true;
          studentNameToKey.set(nextName, key);
        }
      }
    } else if (action.type === 'create_quiz') {
      const tempKey = action.tempQuizKey.trim();
      if (!tempKey) continue;
      const key = getQuizColKey(null, tempKey);
      if (!colMap.has(key)) {
        colMap.set(key, {
          colKey: key,
          quizId: null,
          tempQuizKey: tempKey,
          title: action.title.trim(),
          date: action.quizDate.trim(),
          maxScore: roundToOneDecimal(action.maxScore),
          oldTitle: null,
          oldDate: null,
          oldMaxScore: null,
          isNew: true,
          isUpdated: false,
        });
        colOrder.push(key);
        quizTitleToKey.set(action.title.trim(), key);
      }
    } else if (action.type === 'update_quiz') {
      const key = getQuizColKey(action.quizId);
      const col = colMap.get(key);
      if (col) {
        const nextTitle = action.title.trim();
        const nextDate = action.quizDate.trim();
        const nextMax = roundToOneDecimal(action.maxScore);
        if (nextTitle !== col.title || nextDate !== col.date || nextMax !== col.maxScore) {
          col.oldTitle = col.oldTitle ?? col.title;
          col.oldDate = col.oldDate ?? col.date;
          col.oldMaxScore = col.oldMaxScore ?? col.maxScore;
          col.title = nextTitle;
          col.date = nextDate;
          col.maxScore = nextMax;
          col.isUpdated = true;
          quizTitleToKey.set(nextTitle, key);
        }
      }
    }
  }

  // Build baseline cell matrix
  const cells: Record<string, Record<string, DiffCellData>> = {};
  for (const rKey of rowOrder) {
    const row = rowMap.get(rKey)!;
    cells[rKey] = {};
    for (const cKey of colOrder) {
      const col = colMap.get(cKey)!;
      let oldScore: number | null = null;
      if (row.studentId && col.quizId) {
        const quiz = originalQuizzesById.get(col.quizId);
        const val = quiz?.scores[row.studentId];
        if (typeof val === 'number' && Number.isFinite(val)) {
          oldScore = val;
        }
      }
      cells[rKey][cKey] = {
        rowKey: rKey,
        colKey: cKey,
        oldScore,
        newScore: oldScore,
        status: 'unchanged',
        hasDiff: false,
      };
    }
  }

  // Pass 2: apply score upserts and deletes
  for (const action of actions) {
    if (action.type === 'upsert_score') {
      const rKey = resolveActionRowKey(action.studentId, action.tempStudentName, action.studentName, rowMap, studentNameToKey);
      const cKey = resolveActionColKey(action.quizId, action.tempQuizKey, action.quizTitle, colMap, quizTitleToKey);
      if (!rKey || !cKey || !cells[rKey]?.[cKey]) continue;

      const cell = cells[rKey][cKey];
      const normalizedNew =
        typeof action.newScore === 'number' && Number.isFinite(action.newScore)
          ? roundToOneDecimal(action.newScore)
          : null;
      cell.newScore = normalizedNew;
      if (cell.oldScore !== cell.newScore) {
        cell.status = cell.oldScore === null ? 'added' : 'changed';
        cell.hasDiff = true;
        rowMap.get(rKey)!.hasAnyChange = true;
      } else {
        cell.status = 'unchanged';
        cell.hasDiff = false;
      }
    } else if (action.type === 'delete_score') {
      const rKey = getStudentRowKey(action.studentId);
      const cKey = getQuizColKey(action.quizId);
      if (!cells[rKey]?.[cKey]) continue;

      const cell = cells[rKey][cKey];
      cell.newScore = null;
      if (cell.oldScore !== null) {
        cell.status = 'deleted';
        cell.hasDiff = true;
        rowMap.get(rKey)!.hasAnyChange = true;
      } else {
        cell.status = 'unchanged';
        cell.hasDiff = false;
      }
    }
  }

  const rows = rowOrder.map((k) => rowMap.get(k)!);
  const columns = colOrder
    .map((k) => colMap.get(k)!)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.isNew !== b.isNew) return a.isNew ? 1 : -1;
      return a.title.localeCompare(b.title);
    });

  let changedCellCount = 0;
  let changedRowCount = 0;
  for (const row of rows) {
    if (row.hasAnyChange) changedRowCount += 1;
    for (const col of columns) {
      if (cells[row.rowKey]?.[col.colKey]?.hasDiff) {
        changedCellCount += 1;
      }
    }
  }

  return { rows, columns, cells, changedCellCount, changedRowCount };
}

function resolveActionRowKey(
  studentId: string | null | undefined,
  tempStudentName: string | null | undefined,
  studentName: string,
  rowMap: Map<string, DiffStudentRow>,
  studentNameToKey: Map<string, string>,
): string | null {
  if (studentId) {
    const key = getStudentRowKey(studentId);
    if (rowMap.has(key)) return key;
  }
  if (tempStudentName) {
    const key = getStudentRowKey(null, tempStudentName);
    if (rowMap.has(key)) return key;
    const byName = studentNameToKey.get(tempStudentName.trim());
    if (byName && rowMap.has(byName)) return byName;
  }
  const byDisplay = studentNameToKey.get(studentName.trim());
  if (byDisplay && rowMap.has(byDisplay)) return byDisplay;
  return null;
}

function resolveActionColKey(
  quizId: string | null | undefined,
  tempQuizKey: string | null | undefined,
  quizTitle: string,
  colMap: Map<string, DiffQuizColumn>,
  quizTitleToKey: Map<string, string>,
): string | null {
  if (quizId) {
    const key = getQuizColKey(quizId);
    if (colMap.has(key)) return key;
  }
  if (tempQuizKey) {
    const key = getQuizColKey(null, tempQuizKey);
    if (colMap.has(key)) return key;
  }
  const byTitle = quizTitleToKey.get(quizTitle.trim());
  if (byTitle && colMap.has(byTitle)) return byTitle;
  return null;
}

export function updateCellScoreInActions(
  actions: AiAction[],
  students: Student[],
  quizzes: Quiz[],
  row: DiffStudentRow,
  col: DiffQuizColumn,
  nextScore: number | null,
): AiAction[] {
  const normalizedNext =
    typeof nextScore === 'number' && Number.isFinite(nextScore)
      ? roundToOneDecimal(nextScore)
      : null;

  let oldScore: number | null = null;
  if (row.studentId && col.quizId) {
    const originalQuiz = quizzes.find((q) => q.id === col.quizId);
    const val = originalQuiz?.scores[row.studentId];
    if (typeof val === 'number' && Number.isFinite(val)) {
      oldScore = val;
    }
  }

  // Match helper against action targets
  const matchesTarget = (action: AiAction): boolean => {
    if (action.type !== 'upsert_score' && action.type !== 'delete_score') return false;
    const actionStudentMatch = row.studentId
      ? action.studentId === row.studentId
      : action.type === 'upsert_score' &&
        (action.tempStudentName?.trim() === row.tempStudentName?.trim() ||
          action.studentName.trim() === row.displayName.trim());
    const actionQuizMatch = col.quizId
      ? action.quizId === col.quizId
      : action.type === 'upsert_score' &&
        action.tempQuizKey?.trim() === col.tempQuizKey?.trim();
    return Boolean(actionStudentMatch && actionQuizMatch);
  };

  const existingIdx = actions.findIndex(matchesTarget);

  // Reverting an existing cell to its original baseline score removes the no-op action
  if (row.studentId && col.quizId && oldScore === normalizedNext) {
    if (existingIdx !== -1) {
      return actions.filter((_, idx) => idx !== existingIdx);
    }
    return actions;
  }

  const nextAction: AiAction = {
    type: 'upsert_score',
    studentId: row.studentId ?? null,
    tempStudentName: row.studentId ? null : (row.tempStudentName ?? row.displayName),
    quizId: col.quizId ?? null,
    tempQuizKey: col.quizId ? null : col.tempQuizKey,
    studentName: row.displayName,
    quizTitle: col.title,
    oldScore,
    newScore: normalizedNext,
  };

  if (existingIdx !== -1) {
    return actions.map((item, idx) => (idx === existingIdx ? nextAction : item));
  }

  // Ignore creating an absent entry for a brand-new student/quiz that had no score before
  if (oldScore === null && normalizedNext === null) {
    return actions;
  }

  void students;
  return [...actions, nextAction];
}

export function formatDiffScore(score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '缺考';
  return String(score);
}

export function calculateDiffColumnAverage(
  colKey: string,
  rows: DiffStudentRow[],
  cells: Record<string, Record<string, DiffCellData>>,
): number | null {
  const vals: number[] = [];
  for (const row of rows) {
    const score = cells[row.rowKey]?.[colKey]?.newScore;
    if (typeof score === 'number' && Number.isFinite(score)) {
      vals.push(score);
    }
  }
  if (vals.length === 0) return null;
  const sum = vals.reduce((acc, v) => acc + v, 0);
  return roundToOneDecimal(sum / vals.length);
}

export function calculateDiffRowAverage(
  rowKey: string,
  columns: DiffQuizColumn[],
  cells: Record<string, Record<string, DiffCellData>>,
): number | null {
  const vals: number[] = [];
  for (const col of columns) {
    const score = cells[rowKey]?.[col.colKey]?.newScore;
    if (typeof score === 'number' && Number.isFinite(score)) {
      vals.push(score);
    }
  }
  if (vals.length === 0) return null;
  const sum = vals.reduce((acc, v) => acc + v, 0);
  return roundToOneDecimal(sum / vals.length);
}
