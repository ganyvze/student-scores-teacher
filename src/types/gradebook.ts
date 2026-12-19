export interface Student {
  id: string;
  ownerId: string;
  name: string;
  isSample: boolean;
  hasParentCode?: boolean;
  hasQrToken?: boolean;
  parentEnabled?: boolean;
  codeVersion?: number;
  isParentLocked?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface GeneratedParentCodeItem {
  studentId: string;
  name: string;
  code: string;
  codeVersion: number;
  qrUrl?: string;
}

export interface StudentQrCodeResult {
  ok: boolean;
  studentId: string;
  name: string;
  qrUrl?: string;
  parentAppUrl: string;
  hasParentCode?: boolean;
  parentEnabled?: boolean;
  codeVersion?: number;
  decryptFailed?: boolean;
  error?: string;
}

export interface BatchQrCodeItem {
  studentId: string;
  name: string;
  qrUrl: string;
}

export interface BatchQrCodesResult {
  ok: boolean;
  parentAppUrl: string;
  items: BatchQrCodeItem[];
  decryptFailedStudents: Array<{ studentId: string; name: string }>;
}

export type ParentAccessStatus = 'unset' | 'enabled' | 'disabled';

export interface Quiz {
  id: string;
  ownerId: string;
  title: string;
  date: string; // YYYY-MM-DD
  maxScore: number;
  scores: Record<string, number>;
  isSample: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type ScoreMode = 'raw' | 'percent';

export interface StudentMetrics {
  latestValue: number | null;
  latestQuizTitle: string | null;
  latestMaxScore: number | null;
  historicalAverage: number | null;
  highestValue: number | null;
  deltaFromPrevious: number | null;
  attendedCount: number;
  totalQuizCount: number;
}

export interface ChartPoint {
  quizId: string;
  title: string;
  date: string;
  maxScore: number;
  studentScore: number | null;
  studentPercent: number | null;
  classAverage: number | null;
  classPercentAverage: number | null;
  attendedCount: number;
}

export interface BoxPlotStats {
  count: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  iqr: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
}

export interface ClassMetrics {
  latestAverage: number | null;
  latestQuizTitle: string | null;
  latestMaxScore: number | null;
  latestAttendedCount: number;
  fullScoreCount: number | null;
  fullScoreNames: string[];
  latestHighestValue: number | null;
  latestHighestNames: string[];
  deltaFromPrevious: number | null;
  quizWithScoresCount: number;
  totalQuizCount: number;
}

export interface ClassChartPoint {
  quizId: string;
  title: string;
  date: string;
  maxScore: number;
  classAverage: number | null;
  classPercentAverage: number | null;
  attendedCount: number;
  fullScoreCount: number;
  highestRaw: number | null;
  highestPercent: number | null;
  rawValues: number[];
  percentValues: number[];
  rawBoxPlot: BoxPlotStats | null;
  percentBoxPlot: BoxPlotStats | null;
}

