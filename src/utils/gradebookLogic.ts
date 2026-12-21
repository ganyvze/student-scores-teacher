import type {
  BoxPlotStats,
  ChartPoint,
  ClassChartPoint,
  ClassMetrics,
  GradeClass,
  Quiz,
  ScoreMode,
  Student,
  StudentMetrics,
} from '../types/gradebook';

export const CLASS_SCOPE_ID = '__class__';
export const DEFAULT_CLASS_NAME = '默认班级';
export const CLASS_NAME_MAX_LENGTH = 40;
export const STUDENT_NAME_MAX_LENGTH = 40;
export const QUIZ_TITLE_MAX_LENGTH = 60;
export const QUIZ_MAX_SCORE_LIMIT = 1000;
export const QUIZ_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function sortClassesByName(classes: GradeClass[]): GradeClass[] {
  return [...classes].sort((a, b) => {
    const cmp = a.name.trim().localeCompare(b.name.trim(), 'zh-Hans-CN', {
      numeric: true,
      sensitivity: 'base',
    });
    if (cmp !== 0) return cmp;
    return a.id.localeCompare(b.id, undefined, { numeric: true });
  });
}

export function buildUniqueCopyClassName(
  sourceName: string,
  existingNames: string[],
): string {
  const existingSet = new Set(existingNames.map((n) => n.trim()));
  const base = sourceName.trim() || DEFAULT_CLASS_NAME;

  const formatWithSuffix = (suffix: string): string => {
    const maxBaseLen = Math.max(1, CLASS_NAME_MAX_LENGTH - suffix.length);
    return `${base.slice(0, maxBaseLen).trimEnd()}${suffix}`.slice(0, CLASS_NAME_MAX_LENGTH);
  };

  const first = formatWithSuffix(' (副本)');
  if (!existingSet.has(first)) return first;

  for (let i = 2; i <= 500; i++) {
    const candidate = formatWithSuffix(` (副本 ${i})`);
    if (!existingSet.has(candidate)) return candidate;
  }
  return formatWithSuffix(` (${Date.now()})`);
}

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

export function getQuizFullScoreNames(quiz: Quiz, students: Student[]): string[] {
  const names: string[] = [];
  for (const student of students) {
    const score = quiz.scores[student.id];
    if (typeof score === 'number' && Number.isFinite(score) && score >= quiz.maxScore - 1e-6) {
      names.push(student.name);
    }
  }
  return names;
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

function interpolateQuantile(sortedValues: number[], p: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return sortedValues[0];
  const index = (sortedValues.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sortedValues[lower];
  const weight = index - lower;
  return sortedValues[lower] * (1 - weight) + sortedValues[upper] * weight;
}

export function calculateBoxPlotStats(values: number[]): BoxPlotStats | null {
  const clean = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (clean.length === 0) return null;

  const sorted = [...clean].sort((a, b) => a - b);
  const count = sorted.length;
  const min = sorted[0];
  const max = sorted[count - 1];
  const q1Raw = interpolateQuantile(sorted, 0.25);
  const medianRaw = interpolateQuantile(sorted, 0.5);
  const q3Raw = interpolateQuantile(sorted, 0.75);
  const iqrRaw = q3Raw - q1Raw;
  const lowerFence = q1Raw - 1.5 * iqrRaw;
  const upperFence = q3Raw + 1.5 * iqrRaw;

  const inliers = sorted.filter((v) => v >= lowerFence && v <= upperFence);
  const whiskerLowRaw = inliers.length > 0 ? inliers[0] : min;
  const whiskerHighRaw = inliers.length > 0 ? inliers[inliers.length - 1] : max;
  const outliers = sorted
    .filter((v) => v < lowerFence || v > upperFence)
    .map((v) => roundToOneDecimal(v));

  const meanRaw = sorted.reduce((acc, v) => acc + v, 0) / count;

  return {
    count,
    min: roundToOneDecimal(min),
    q1: roundToOneDecimal(q1Raw),
    median: roundToOneDecimal(medianRaw),
    q3: roundToOneDecimal(q3Raw),
    max: roundToOneDecimal(max),
    mean: roundToOneDecimal(meanRaw),
    iqr: roundToOneDecimal(iqrRaw),
    whiskerLow: roundToOneDecimal(whiskerLowRaw),
    whiskerHigh: roundToOneDecimal(whiskerHighRaw),
    outliers,
  };
}

export function computeClassMetrics(
  students: Student[],
  sortedQuizzes: Quiz[],
  mode: ScoreMode,
): ClassMetrics {
  const studentNameById = new Map(students.map((s) => [s.id, s.name]));

  const quizzesWithScores: Array<{
    quiz: Quiz;
    avgValue: number;
    entries: Array<{ studentId: string; raw: number; value: number }>;
  }> = [];

  for (const quiz of sortedQuizzes) {
    const entries: Array<{ studentId: string; raw: number; value: number }> = [];
    for (const [studentId, raw] of Object.entries(quiz.scores)) {
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        entries.push({
          studentId,
          raw,
          value: mode === 'percent' ? toPercentage(raw, quiz.maxScore) : raw,
        });
      }
    }
    if (entries.length > 0) {
      const sum = entries.reduce((acc, item) => acc + item.value, 0);
      quizzesWithScores.push({
        quiz,
        avgValue: roundToOneDecimal(sum / entries.length),
        entries,
      });
    }
  }

  if (quizzesWithScores.length === 0) {
    return {
      latestAverage: null,
      latestQuizTitle: null,
      latestMaxScore: null,
      latestAttendedCount: 0,
      fullScoreCount: null,
      fullScoreNames: [],
      latestHighestValue: null,
      latestHighestNames: [],
      deltaFromPrevious: null,
      quizWithScoresCount: 0,
      totalQuizCount: sortedQuizzes.length,
    };
  }

  const latest = quizzesWithScores[quizzesWithScores.length - 1];
  const previous =
    quizzesWithScores.length >= 2
      ? quizzesWithScores[quizzesWithScores.length - 2]
      : null;

  const fullScoreEntries = latest.entries.filter(
    (entry) => entry.raw >= latest.quiz.maxScore - 1e-6,
  );
  const fullScoreCount = fullScoreEntries.length;
  const fullScoreNames = fullScoreEntries
    .map((entry) => studentNameById.get(entry.studentId))
    .filter((name): name is string => Boolean(name));
  const highestValue = Math.max(...latest.entries.map((entry) => entry.value));
  const highestNames = latest.entries
    .filter((entry) => Math.abs(entry.value - highestValue) < 1e-6)
    .map((entry) => studentNameById.get(entry.studentId))
    .filter((name): name is string => Boolean(name));

  return {
    latestAverage: latest.avgValue,
    latestQuizTitle: latest.quiz.title,
    latestMaxScore: latest.quiz.maxScore,
    latestAttendedCount: latest.entries.length,
    fullScoreCount,
    fullScoreNames,
    latestHighestValue: roundToOneDecimal(highestValue),
    latestHighestNames: highestNames,
    deltaFromPrevious: previous
      ? roundToOneDecimal(latest.avgValue - previous.avgValue)
      : null,
    quizWithScoresCount: quizzesWithScores.length,
    totalQuizCount: sortedQuizzes.length,
  };
}

export function buildClassChartSeries(sortedQuizzes: Quiz[]): ClassChartPoint[] {
  return sortedQuizzes.map((quiz) => {
    const rawValues = Object.values(quiz.scores).filter(
      (s): s is number => typeof s === 'number' && Number.isFinite(s),
    );
    const percentValues = rawValues.map((s) => toPercentage(s, quiz.maxScore));
    const fullScoreCount = rawValues.filter(
      (s) => s >= quiz.maxScore - 1e-6,
    ).length;

    return {
      quizId: quiz.id,
      title: quiz.title,
      date: quiz.date,
      maxScore: quiz.maxScore,
      classAverage: calculateQuizClassAverage(quiz, 'raw'),
      classPercentAverage: calculateQuizClassAverage(quiz, 'percent'),
      attendedCount: rawValues.length,
      fullScoreCount,
      highestRaw: rawValues.length > 0 ? roundToOneDecimal(Math.max(...rawValues)) : null,
      highestPercent:
        percentValues.length > 0 ? roundToOneDecimal(Math.max(...percentValues)) : null,
      rawValues,
      percentValues,
      rawBoxPlot: calculateBoxPlotStats(rawValues),
      percentBoxPlot: calculateBoxPlotStats(percentValues),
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
