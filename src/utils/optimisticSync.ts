import type { Quiz, Student } from '../types/gradebook';

function matchesTargetClass(itemClassId: string | undefined, targetClassId: string): boolean {
  return !itemClassId || itemClassId === targetClassId;
}

export function applyCellScorePatch(
  quizzes: Quiz[],
  targetClassId: string,
  quizId: string,
  studentId: string,
  score: number | null,
  nowMs = Date.now(),
): Quiz[] {
  return quizzes.map((q) => {
    if (q.id !== quizId || !matchesTargetClass(q.classId, targetClassId)) {
      return q;
    }
    const nextScores = { ...q.scores };
    if (score === null) {
      delete nextScores[studentId];
    } else {
      nextScores[studentId] = score;
    }
    return { ...q, scores: nextScores, updatedAtMs: nowMs };
  });
}

export function applyCellColorPatch(
  quizzes: Quiz[],
  targetClassId: string,
  quizId: string,
  studentId: string,
  color: string | null,
  nowMs = Date.now(),
): Quiz[] {
  return quizzes.map((q) => {
    if (q.id !== quizId || !matchesTargetClass(q.classId, targetClassId)) {
      return q;
    }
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
      updatedAtMs: nowMs,
    };
  });
}

export function applyRenameStudentPatch(
  students: Student[],
  targetClassId: string,
  studentId: string,
  newName: string,
  nowMs = Date.now(),
): Student[] {
  return students.map((s) =>
    s.id === studentId && matchesTargetClass(s.classId, targetClassId)
      ? { ...s, name: newName, updatedAtMs: nowMs }
      : s,
  );
}

export function applyDeleteStudentPatch(
  students: Student[],
  quizzes: Quiz[],
  targetClassId: string,
  studentId: string,
): { students: Student[]; quizzes: Quiz[] } {
  const nextStudents = students.filter(
    (s) => !(s.id === studentId && matchesTargetClass(s.classId, targetClassId)),
  );
  const nextQuizzes = quizzes.map((q) => {
    if (!matchesTargetClass(q.classId, targetClassId)) return q;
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
      if (Object.keys(nextColors).length === 0) {
        nextColors = undefined;
      }
    }
    return { ...q, scores: nextScores, cellColors: nextColors };
  });
  return { students: nextStudents, quizzes: nextQuizzes };
}

export function applyUpdateQuizPatch(
  quizzes: Quiz[],
  targetClassId: string,
  input: {
    quizId: string;
    title: string;
    date: string;
    maxScore: number;
    scores: Record<string, number>;
  },
  nowMs = Date.now(),
): Quiz[] {
  return quizzes.map((q) =>
    q.id === input.quizId && matchesTargetClass(q.classId, targetClassId)
      ? {
          ...q,
          title: input.title,
          date: input.date,
          maxScore: input.maxScore,
          scores: { ...input.scores },
          updatedAtMs: nowMs,
        }
      : q,
  );
}

export function applyDeleteQuizPatch(
  quizzes: Quiz[],
  targetClassId: string,
  quizId: string,
): Quiz[] {
  return quizzes.filter(
    (q) => !(q.id === quizId && matchesTargetClass(q.classId, targetClassId)),
  );
}

export function mergeRestoredStudentsCredentials(
  restoredStudents: Student[],
  currentStudents: Student[],
): Student[] {
  const currentById = new Map(currentStudents.map((s) => [s.id, s]));
  return restoredStudents.map((s) => {
    const current = currentById.get(s.id);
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
}

export interface KeyedSerialQueue {
  enqueue: (key: string, task: () => Promise<void>) => Promise<void>;
  isPending: (key: string) => boolean;
}

/**
 * Ensures rapid consecutive background sync requests for the same entity key
 * execute strictly in user order without overlapping out-of-order writes.
 */
export function createKeyedSerialQueue(): KeyedSerialQueue {
  const tails = new Map<string, Promise<void>>();
  const counts = new Map<string, number>();

  return {
    enqueue(key: string, task: () => Promise<void>): Promise<void> {
      const prev = tails.get(key) ?? Promise.resolve();
      counts.set(key, (counts.get(key) ?? 0) + 1);

      const next = prev
        .catch(() => {
          // Swallow previous failure so later queued edits still run in order
        })
        .then(task)
        .finally(() => {
          const remaining = (counts.get(key) ?? 1) - 1;
          if (remaining <= 0) {
            counts.delete(key);
            if (tails.get(key) === next) {
              tails.delete(key);
            }
          } else {
            counts.set(key, remaining);
          }
        });

      tails.set(key, next);
      return next;
    },
    isPending(key: string): boolean {
      return (counts.get(key) ?? 0) > 0;
    },
  };
}
