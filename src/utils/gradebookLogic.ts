import type { ChartPoint, Quiz, ScoreMode, Student, StudentMetrics } from '../types/gradebook';

export const STUDENT_NAME_MAX_LENGTH = 40;
export const QUIZ_TITLE_MAX_LENGTH = 60;
export const QUIZ_MAX_SCORE_LIMIT = 1000;
export const QUIZ_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function sortQuizzesChronologically(quizzes: Quiz[]): Quiz[] {
  return [...quizzes].sort((a, b) => {
    const dateCompare = a.date.localeCompare(b.date);
    if (dateCompare !== 0) return dateCompare;
    return a.createdAtMs - b.createdAtMs;
  });
}

export function parseStudentNamesBatch(
  rawText: string,
  existingNames: string[],
): {
  validNames: string[];
  skippedDuplicates: string[];
  truncatedNames: string[];
} {
  const existingSet = new Set(existingNames.map((n) => n.trim()));
  const seenInBatch = new Set<string>();
  const validNames: string[] = [];
  const skippedDuplicates: string[] = [];
  const truncatedNames: string[] = [];

  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    let normalized = trimmed;
    if (normalized.length > STUDENT_NAME_MAX_LENGTH) {
      normalized = normalized.slice(0, STUDENT_NAME_MAX_LENGTH);
      truncatedNames.push(trimmed);
    }

    if (existingSet.has(normalized) || seenInBatch.has(normalized)) {
      skippedDuplicates.push(normalized);
      continue;
    }

    seenInBatch.add(normalized);
    validNames.push(normalized);
  }

  return { validNames, skippedDuplicates, truncatedNames };
}

export function parseScoreInput(
  raw: string,
  maxScore: number,
): { valid: boolean; value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { valid: true, value: null };
  }

  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { valid: false, value: null, error: '请输入有效数字' };
  }
  if (parsed < 0) {
    return { valid: false, value: null, error: '分数不能小于 0' };
  }
  if (parsed > maxScore) {
    return { valid: false, value: null, error: `分数不能超过满分 ${maxScore}` };
  }

  return { valid: true, value: roundToOneDecimal(parsed) };
}

export function toPercentage(score: number, maxScore: number): number {
  if (maxScore <= 0) return 0;
  return roundToOneDecimal((score / maxScore) * 100);
}

export function calculateStudentAverage(
  studentId: string,
  quizzes: Quiz[],
  mode: ScoreMode = 'raw',
): number | null {
  const values: number[] = [];

  for (const quiz of quizzes) {
    const score = quiz.scores[studentId];
    if (typeof score === 'number' && Number.isFinite(score)) {
      values.push(mode === 'percent' ? toPercentage(score, quiz.maxScore) : score);
    }
  }

  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return roundToOneDecimal(sum / values.length);
}

export function calculateQuizClassAverage(
  quiz: Quiz,
  mode: ScoreMode = 'raw',
): number | null {
  const values: number[] = [];
  for (const score of Object.values(quiz.scores)) {
    if (typeof score === 'number' && Number.isFinite(score)) {
      values.push(mode === 'percent' ? toPercentage(score, quiz.maxScore) : score);
    }
  }

  if (values.length === 0) return null;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return roundToOneDecimal(sum / values.length);
}

export function computeStudentMetrics(
  studentId: string,
  sortedQuizzes: Quiz[],
  mode: ScoreMode,
): StudentMetrics {
  const attended: Array<{ value: number; quiz: Quiz }> = [];

  for (const quiz of sortedQuizzes) {
    const rawScore = quiz.scores[studentId];
    if (typeof rawScore === 'number' && Number.isFinite(rawScore)) {
      const value = mode === 'percent' ? toPercentage(rawScore, quiz.maxScore) : rawScore;
      attended.push({ value, quiz });
    }
  }

  if (attended.length === 0) {
    return {
      latestValue: null,
      latestQuizTitle: null,
      latestMaxScore: null,
      historicalAverage: null,
      highestValue: null,
      deltaFromPrevious: null,
      attendedCount: 0,
      totalQuizCount: sortedQuizzes.length,
    };
  }

  const latest = attended[attended.length - 1];
  const previous = attended.length >= 2 ? attended[attended.length - 2] : null;
  const sum = attended.reduce((acc, item) => acc + item.value, 0);
  const highest = Math.max(...attended.map((item) => item.value));

  return {
    latestValue: latest.value,
    latestQuizTitle: latest.quiz.title,
    latestMaxScore: latest.quiz.maxScore,
    historicalAverage: roundToOneDecimal(sum / attended.length),
    highestValue: roundToOneDecimal(highest),
    deltaFromPrevious: previous ? roundToOneDecimal(latest.value - previous.value) : null,
    attendedCount: attended.length,
    totalQuizCount: sortedQuizzes.length,
  };
}

export function buildStudentChartSeries(
  studentId: string,
  sortedQuizzes: Quiz[],
): ChartPoint[] {
  return sortedQuizzes.map((quiz) => {
    const rawScore = quiz.scores[studentId];
    const hasScore = typeof rawScore === 'number' && Number.isFinite(rawScore);
    const attendedScores = Object.values(quiz.scores).filter(
      (s): s is number => typeof s === 'number' && Number.isFinite(s),
    );

    return {
      quizId: quiz.id,
      title: quiz.title,
      date: quiz.date,
      maxScore: quiz.maxScore,
      studentScore: hasScore ? rawScore : null,
      studentPercent: hasScore ? toPercentage(rawScore, quiz.maxScore) : null,
      classAverage: calculateQuizClassAverage(quiz, 'raw'),
      classPercentAverage: calculateQuizClassAverage(quiz, 'percent'),
      attendedCount: attendedScores.length,
    };
  });
}

function escapeCsvCell(cell: string): string {
  if (/[",\n\r]/.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }
  return cell;
}

export function generateGradebookCsv(students: Student[], sortedQuizzes: Quiz[]): string {
  const headers = [
    '学生姓名',
    ...sortedQuizzes.map((q) => `${q.title} (${q.date} · 满分${q.maxScore})`),
    '历史平均分',
  ];

  const rows = students.map((student) => {
    const scoreCells = sortedQuizzes.map((quiz) => {
      const score = quiz.scores[student.id];
      return typeof score === 'number' && Number.isFinite(score) ? String(score) : '缺考';
    });
    const avg = calculateStudentAverage(student.id, sortedQuizzes, 'raw');
    return [student.name, ...scoreCells, avg !== null ? String(avg) : '—'];
  });

  const csvLines = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return `\uFEFF${csvLines.join('\r\n')}`;
}
