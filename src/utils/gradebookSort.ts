import type { Quiz, Student } from '../types/gradebook';
import { calculateStudentAverage } from './gradebookLogic';

export type GradebookSortKey =
  | { kind: 'student_no' }
  | { kind: 'student_name' }
  | { kind: 'quiz'; quizId: string }
  | { kind: 'average' };

export type SortDirection = 'desc' | 'asc';

export interface GradebookSortState {
  key: GradebookSortKey;
  direction: SortDirection;
}

export interface IndexedStudent {
  student: Student;
  studentNo: number;
  studentNoLabel: string;
}

export function formatStudentNo(studentNo: number): string {
  return String(studentNo).padStart(2, '0');
}

export function buildIndexedStudents(students: Student[]): IndexedStudent[] {
  return students.map((student, index) => {
    const studentNo = index + 1;
    return {
      student,
      studentNo,
      studentNoLabel: formatStudentNo(studentNo),
    };
  });
}

export function isSameSortKey(a: GradebookSortKey, b: GradebookSortKey): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'quiz' && b.kind === 'quiz') {
    return a.quizId === b.quizId;
  }
  return true;
}

/**
 * 3-state cycle per column:
 * 1st click -> descending ('desc')
 * 2nd click -> ascending ('asc')
 * 3rd click -> null (default: student_no ascending)
 */
export function nextGradebookSortState(
  current: GradebookSortState | null,
  clickedKey: GradebookSortKey,
): GradebookSortState | null {
  if (!current || !isSameSortKey(current.key, clickedKey)) {
    return { key: clickedKey, direction: 'desc' };
  }
  if (current.direction === 'desc') {
    return { key: clickedKey, direction: 'asc' };
  }
  return null;
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  direction: SortDirection,
): number {
  if (a === null && b === null) return 0;
  // Missing / absent entries always stay at the bottom
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === 'desc' ? b - a : a - b;
}

export function sortIndexedStudents(
  items: IndexedStudent[],
  quizzes: Quiz[],
  sortState: GradebookSortState | null,
): IndexedStudent[] {
  if (!sortState) {
    return [...items].sort((a, b) => a.studentNo - b.studentNo);
  }

  const { key, direction } = sortState;

  if (key.kind === 'student_no') {
    return [...items].sort((a, b) =>
      direction === 'desc' ? b.studentNo - a.studentNo : a.studentNo - b.studentNo,
    );
  }

  if (key.kind === 'student_name') {
    return [...items].sort((a, b) => {
      const cmp = a.student.name.localeCompare(b.student.name, 'zh-Hans-CN', {
        numeric: true,
      });
      if (cmp !== 0) {
        return direction === 'desc' ? -cmp : cmp;
      }
      return a.studentNo - b.studentNo;
    });
  }

  if (key.kind === 'quiz') {
    const targetQuiz = quizzes.find((q) => q.id === key.quizId);
    if (!targetQuiz) {
      return [...items].sort((a, b) => a.studentNo - b.studentNo);
    }
    return [...items].sort((a, b) => {
      const rawA = targetQuiz.scores[a.student.id];
      const rawB = targetQuiz.scores[b.student.id];
      const valA = typeof rawA === 'number' && Number.isFinite(rawA) ? rawA : null;
      const valB = typeof rawB === 'number' && Number.isFinite(rawB) ? rawB : null;
      const cmp = compareNullableNumbers(valA, valB, direction);
      return cmp !== 0 ? cmp : a.studentNo - b.studentNo;
    });
  }

  // key.kind === 'average'
  const avgMap = new Map<string, number | null>();
  for (const item of items) {
    avgMap.set(
      item.student.id,
      calculateStudentAverage(item.student.id, quizzes, 'raw'),
    );
  }
  return [...items].sort((a, b) => {
    const avgA = avgMap.get(a.student.id) ?? null;
    const avgB = avgMap.get(b.student.id) ?? null;
    const cmp = compareNullableNumbers(avgA, avgB, direction);
    return cmp !== 0 ? cmp : a.studentNo - b.studentNo;
  });
}
