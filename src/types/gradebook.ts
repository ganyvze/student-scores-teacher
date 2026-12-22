export interface GradeClass {
  id: string;
  name: string;
  createdAtMs: number;
}

export interface Student {
  id: string;
  classId?: string;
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
  classId?: string;
  ownerId: string;
  title: string;
  date: string; // YYYY-MM-DD
  maxScore: number;
  scores: Record<string, number>;
  cellColors?: Record<string, string>;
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

export type AiThinkingLevel = 'off' | 'low' | 'medium' | 'high';

export interface AddStudentAction {
  type: 'add_student';
  name: string;
}

export interface RenameStudentAction {
  type: 'rename_student';
  studentId: string;
  oldName: string;
  newName: string;
}

export interface DeleteStudentAction {
  type: 'delete_student';
  studentId: string;
  studentName: string;
}

export interface CreateQuizAction {
  type: 'create_quiz';
  tempQuizKey: string;
  title: string;
  quizDate: string;
  maxScore: number;
}

export interface UpdateQuizAction {
  type: 'update_quiz';
  quizId: string;
  title: string;
  quizDate: string;
  maxScore: number;
}

export interface DeleteQuizAction {
  type: 'delete_quiz';
  quizId: string;
  quizTitle: string;
  quizDate?: string;
}

export interface UpsertScoreAction {
  type: 'upsert_score';
  studentId?: string | null;
  tempStudentName?: string | null;
  quizId?: string | null;
  tempQuizKey?: string | null;
  studentName: string;
  quizTitle: string;
  oldScore: number | null;
  newScore: number | null;
}

export interface DeleteScoreAction {
  type: 'delete_score';
  studentId: string;
  quizId: string;
  studentName: string;
  quizTitle: string;
  oldScore: number | null;
}

export interface SetCellColorAction {
  type: 'set_cell_color';
  studentId?: string | null;
  tempStudentName?: string | null;
  quizId?: string | null;
  tempQuizKey?: string | null;
  studentName: string;
  quizTitle: string;
  oldColor: string | null;
  newColor: string | null;
}

export type AiAction =
  | AddStudentAction
  | RenameStudentAction
  | DeleteStudentAction
  | CreateQuizAction
  | UpdateQuizAction
  | DeleteQuizAction
  | UpsertScoreAction
  | DeleteScoreAction
  | SetCellColorAction;

export interface AiProposalResponse {
  ok: boolean;
  summary: string;
  actions: AiAction[];
  model?: string;
  reasoning?: string;
  thinkingDurationSec?: number;
}

export interface AiApplyResponse {
  ok: boolean;
  appliedCount: number;
  createdStudents: number;
  renamedStudents: number;
  deletedStudents: number;
  createdQuizzes: number;
  updatedQuizzes: number;
  deletedQuizzes: number;
  upsertedScores: number;
  deletedScores: number;
  updatedCellColors?: number;
}

export interface AiImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  base64Data: string;
  dataUrl: string;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
}

export type AiProposalStatus = 'pending' | 'applied' | 'withdrawn';

export type AiChatMessageKind = 'message' | 'topic_divider';

export interface AiConversationHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  kind?: AiChatMessageKind;
  text: string;
  images?: Array<{ id: string; name: string; dataUrl: string }>;
  thinkingLevel?: AiThinkingLevel;
  reasoning?: string;
  thinkingDurationSec?: number;
  actions?: AiAction[];
  proposalStatus?: AiProposalStatus;
  appliedResult?: AiApplyResponse;
  error?: string;
  createdAtMs: number;
}
