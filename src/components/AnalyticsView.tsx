import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ChartPoint,
  ClassChartPoint,
  Quiz,
  ScoreMode,
  Student,
} from '../types/gradebook';
import {
  buildClassChartSeries,
  buildStudentChartSeries,
  calculateBoxPlotStats,
  CLASS_SCOPE_ID,
  computeClassMetrics,
  computeStudentMetrics,
} from '../utils/gradebookLogic';
import { BoxPlotChart, type BoxPlotSeriesItem } from './BoxPlotChart';

interface AnalyticsViewProps {
  students: Student[];
  quizzes: Quiz[];
  selectedStudentId: string | null;
  onSelectStudent: (studentId: string) => void;
  onGoToGradebook: () => void;
}

interface StudentTooltipPayloadItem {
  payload?: ChartPoint;
}

interface ClassTooltipPayloadItem {
  payload?: ClassChartPoint;
}

function CustomStudentTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: StudentTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }

  const point = payload[0].payload;
  const hasPersonal = point.studentScore !== null && point.studentPercent !== null;

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-lg px-3.5 py-2.5 shadow-md text-xs min-w-[200px]">
      <div className="font-semibold text-[var(--text-primary)]">{point.title}</div>
      <div className="text-[var(--text-muted)] font-mono-num mt-0.5">
        {point.date} · 满分 {point.maxScore}
      </div>

      <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">得分</span>
          {hasPersonal ? (
            <span className="font-semibold text-[var(--accent-text)] font-mono-num">
              {point.studentScore} 分（{point.studentPercent}%）
            </span>
          ) : (
            <span className="text-[var(--text-faint)]">缺考</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">当日班级均分</span>
          {point.classAverage !== null ? (
            <span className="font-medium text-[var(--text-primary)] font-mono-num">
              {point.classAverage} 分（{point.classPercentAverage}%）
            </span>
          ) : (
            <span className="text-[var(--text-faint)]">—</span>
          )}
        </div>
      </div>
    </div>
  );
}

function CustomClassTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: ClassTooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }

  const point = payload[0].payload;

  return (
    <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-lg px-3.5 py-2.5 shadow-md text-xs min-w-[210px]">
      <div className="font-semibold text-[var(--text-primary)]">{point.title}</div>
      <div className="text-[var(--text-muted)] font-mono-num mt-0.5">
        {point.date} · 满分 {point.maxScore}
      </div>

      <div className="mt-2.5 pt-2 border-t border-[var(--border-subtle)] space-y-1.5 font-mono-num">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-secondary)]">班级均分</span>
          {point.classAverage !== null ? (
            <span className="font-semibold text-[var(--accent-text)]">
              {point.classAverage} 分（{point.classPercentAverage}%）
            </span>
          ) : (
            <span className="text-[var(--text-faint)]">—</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-muted)]">本次最高分</span>
          {point.highestRaw !== null ? (
            <span className="text-[var(--text-primary)] font-medium">
              {point.highestRaw} 分（{point.highestPercent}%）
            </span>
          ) : (
            <span className="text-[var(--text-faint)]">—</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-muted)]">满分人数</span>
          <span className="text-[var(--text-primary)] font-medium">
            {point.attendedCount > 0 ? `${point.fullScoreCount} 人` : '—'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[var(--text-muted)]">参考人数</span>
          <span className="text-[var(--text-primary)]">{point.attendedCount} 人</span>
        </div>
      </div>
    </div>
  );
}

export function AnalyticsView({
  students,
  quizzes,
  selectedStudentId,
  onSelectStudent,
  onGoToGradebook,
}: AnalyticsViewProps) {
  const [scoreMode, setScoreMode] = useState<ScoreMode>('raw');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const isClassScope = selectedStudentId === CLASS_SCOPE_ID;

  const activeStudent = useMemo(() => {
    if (isClassScope || students.length === 0) return null;
    return students.find((s) => s.id === selectedStudentId) ?? students[0];
  }, [isClassScope, students, selectedStudentId]);

  const classSeries = useMemo(() => buildClassChartSeries(quizzes), [quizzes]);

  const classMetrics = useMemo(
    () => computeClassMetrics(students, quizzes, scoreMode),
    [students, quizzes, scoreMode],
  );

  const studentMetrics = useMemo(
    () =>
      activeStudent ? computeStudentMetrics(activeStudent.id, quizzes, scoreMode) : null,
    [activeStudent, quizzes, scoreMode],
  );

  const studentChartSeries = useMemo(
    () => (activeStudent ? buildStudentChartSeries(activeStudent.id, quizzes) : []),
    [activeStudent, quizzes],
  );

  const maxRawAxis = useMemo(() => {
    if (quizzes.length === 0) return 100;
    return Math.max(100, ...quizzes.map((q) => q.maxScore));
  }, [quizzes]);

  const boxPlotItems: BoxPlotSeriesItem[] = useMemo(() => {
    return classSeries.map((item) => {
      const studentPoint = studentChartSeries.find((s) => s.quizId === item.quizId);
      const highlightValue =
        scoreMode === 'percent'
          ? studentPoint?.studentPercent ?? null
          : studentPoint?.studentScore ?? null;

      return {
        id: item.quizId,
        label: item.title,
        date: item.date,
        maxScore: item.maxScore,
        stats: scoreMode === 'percent' ? item.percentBoxPlot : item.rawBoxPlot,
        rawValues: scoreMode === 'percent' ? item.percentValues : item.rawValues,
        highlightValue,
        highlightLabel: activeStudent?.name ?? '得分',
      };
    });
  }, [classSeries, studentChartSeries, scoreMode, activeStudent]);

  const classOverallSummary = useMemo(() => {
    const allValues = classSeries.flatMap((item) =>
      scoreMode === 'percent' ? item.percentValues : item.rawValues,
    );
    return calculateBoxPlotStats(allValues);
  }, [classSeries, scoreMode]);

  const studentOverallSummary = useMemo(() => {
    const values = studentChartSeries
      .map((item) =>
        scoreMode === 'percent' ? item.studentPercent : item.studentScore,
      )
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return calculateBoxPlotStats(values);
  }, [studentChartSeries, scoreMode]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  if (students.length === 0 && quizzes.length === 0) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl px-6 py-16 text-center">
        <div className="max-w-md mx-auto">
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            暂无学生数据可供分析
          </h2>
          <p className="text-sm text-[var(--text-muted)] mt-2 leading-relaxed">
            请先在「成绩录入与总表」中添加学生并录入小测成绩。
          </p>
          <div className="mt-6 flex items-center justify-center">
            <button
              type="button"
              onClick={onGoToGradebook}
              className="h-10 px-5 text-sm font-medium text-[var(--accent-fg)] bg-[var(--accent)] hover:bg-[var(--accent-hover)] rounded-lg transition-colors"
            >
              返回成绩总表
            </button>
          </div>
        </div>
      </div>
    );
  }

  const cycleIds = [CLASS_SCOPE_ID, ...students.map((s) => s.id)];
  const activeScopeId = isClassScope ? CLASS_SCOPE_ID : (activeStudent?.id ?? CLASS_SCOPE_ID);
  const currentCycleIndex = Math.max(0, cycleIds.indexOf(activeScopeId));

  const trimmedSearch = searchText.trim().toLowerCase();
  const showClassOption = !trimmedSearch || '全班'.includes(trimmedSearch);
  const filteredOptions = trimmedSearch
    ? students.filter((s) => s.name.toLowerCase().includes(trimmedSearch))
    : students;

  const unitLabel = scoreMode === 'percent' ? '%' : ' 分';
  const hasMixedMaxScores = new Set(quizzes.map((q) => q.maxScore)).size > 1;

  function formatMetricValue(val: number | null): string {
    if (val === null) return '—';
    return scoreMode === 'percent' ? `${val}%` : `${val}`;
  }

  function stepScope(delta: number) {
    if (cycleIds.length <= 1) return;
    const nextIdx = (currentCycleIndex + delta + cycleIds.length) % cycleIds.length;
    onSelectStudent(cycleIds[nextIdx]);
  }

  function renderDeltaCard(delta: number | null, subtitle: string) {
    return (
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
        <div className="text-xs font-medium text-[var(--text-muted)]">较上次小测变化</div>
        <div className="mt-2 flex items-center gap-2">
          {delta === null ? (
            <span className="text-2xl font-semibold text-[var(--text-faint)] font-mono-num">
              —
            </span>
          ) : delta > 0 ? (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-base font-semibold font-mono-num"
              style={{
                color: 'var(--delta-up-text)',
                backgroundColor: 'var(--delta-up-bg)',
              }}
            >
              <TrendingUp className="w-4 h-4" />+{delta}
              {unitLabel}
            </span>
          ) : delta < 0 ? (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-base font-semibold font-mono-num"
              style={{
                color: 'var(--delta-down-text)',
                backgroundColor: 'var(--delta-down-bg)',
              }}
            >
              <TrendingDown className="w-4 h-4" />
              {delta}
              {unitLabel}
            </span>
          ) : (
            <span
              className="inline-flex items-center px-2.5 py-1 rounded-md text-base font-semibold font-mono-num"
              style={{
                color: 'var(--delta-flat-text)',
                backgroundColor: 'var(--delta-flat-bg)',
              }}
            >
              0{unitLabel}（持平）
            </span>
          )}
        </div>
        <div className="mt-1.5 text-xs text-[var(--text-muted)]">{subtitle}</div>
      </div>
    );
  }

  const highestNamesLabel =
    classMetrics.latestHighestNames.length === 0
      ? '暂无记录'
      : classMetrics.latestHighestNames.length === 1
        ? classMetrics.latestHighestNames[0]
        : `${classMetrics.latestHighestNames[0]} 等 ${classMetrics.latestHighestNames.length} 人`;

  return (
    <div className="space-y-6">
      {/* Top Controls: Scope Selector (全班 / 学生) + Score Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => {
                setDropdownOpen((prev) => !prev);
                setSearchText('');
              }}
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              aria-label="选择要查看的学生或全班"
              className="inline-flex items-center justify-between gap-3 h-10 px-3.5 min-w-[200px] bg-[var(--bg-card)] border border-[var(--border-default)] hover:border-[var(--border-hover)] rounded-lg text-sm font-medium text-[var(--text-primary)] transition-colors"
            >
              <span className="inline-flex items-center gap-2 truncate">
                {isClassScope && <Users className="w-4 h-4 text-[var(--accent-text)] shrink-0" />}
                <span className="truncate">{isClassScope ? '全班' : activeStudent?.name}</span>
              </span>
              <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 mt-1.5 w-64 bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl shadow-lg z-30 overflow-hidden">
                <div className="p-2 border-b border-[var(--border-subtle)]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-faint)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      autoFocus
                      placeholder="输入学生姓名搜索..."
                      aria-label="搜索学生姓名"
                      className="w-full h-8 pl-8 pr-2.5 text-xs bg-[var(--bg-input)] text-[var(--text-primary)] border border-[var(--border-default)] rounded-md focus:outline-none focus:border-[var(--accent)] placeholder:text-[var(--text-faint)]"
                    />
                  </div>
                </div>
                <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
                  {showClassOption && (
                    <li className="border-b border-[var(--border-subtle)] pb-1 mb-1">
                      <button
                        type="button"
                        role="option"
                        aria-selected={isClassScope}
                        onClick={() => {
                          onSelectStudent(CLASS_SCOPE_ID);
                          setDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 text-sm flex items-center gap-2 transition-colors ${
                          isClassScope
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                            : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                        }`}
                      >
                        <Users className="w-3.5 h-3.5 shrink-0" />
                        <span>全班</span>
                      </button>
                    </li>
                  )}

                  {filteredOptions.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-[var(--text-faint)]">
                      {showClassOption ? '无匹配学生' : '无匹配选项'}
                    </li>
                  ) : (
                    filteredOptions.map((student) => {
                      const selected = !isClassScope && student.id === activeStudent?.id;
                      return (
                        <li key={student.id}>
                          <button
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              onSelectStudent(student.id);
                              setDropdownOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-sm transition-colors ${
                              selected
                                ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] font-medium'
                                : 'text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                            }`}
                          >
                            {student.name}
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            )}
          </div>

          <div className="inline-flex items-center border border-[var(--border-default)] bg-[var(--bg-card)] rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => stepScope(-1)}
              disabled={cycleIds.length <= 1}
              aria-label="上一项"
              className="h-10 w-9 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 border-r border-[var(--border-default)] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepScope(1)}
              disabled={cycleIds.length <= 1}
              aria-label="下一项"
              className="h-10 w-9 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Score / Percentage Mode Toggle */}
        <div
          className="inline-flex items-center p-1 bg-[var(--bg-subtle)] rounded-lg self-start sm:self-auto"
          role="group"
          aria-label="分数显示模式"
        >
          <button
            type="button"
            onClick={() => setScoreMode('raw')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scoreMode === 'raw'
                ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            原始分数
          </button>
          <button
            type="button"
            onClick={() => setScoreMode('percent')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scoreMode === 'percent'
                ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            百分制得分率
          </button>
        </div>
      </div>

      {/* 4 Minimalist KPI Cards */}
      {isClassScope ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
            <div className="text-xs font-medium text-[var(--text-muted)]">最近一次平均分</div>
            <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
              {classMetrics.latestAverage !== null ? (
                <>
                  {formatMetricValue(classMetrics.latestAverage)}
                  {scoreMode === 'raw' && classMetrics.latestMaxScore !== null && (
                    <span className="text-sm font-normal text-[var(--text-faint)] ml-1">
                      / {classMetrics.latestMaxScore}
                    </span>
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-muted)] truncate">
              {classMetrics.latestQuizTitle ?? '暂无已录入成绩的小测'}
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
            <div className="text-xs font-medium text-[var(--text-muted)]">满分人数</div>
            <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
              {classMetrics.fullScoreCount !== null ? (
                <>
                  {classMetrics.fullScoreCount}
                  <span className="text-sm font-normal text-[var(--text-faint)] ml-1">人</span>
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
              {classMetrics.latestAttendedCount > 0
                ? `本次参考 ${classMetrics.latestAttendedCount} 人`
                : '暂无参考人数'}
            </div>
          </div>

          <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
            <div className="text-xs font-medium text-[var(--text-muted)]">本次最高分</div>
            <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
              {classMetrics.latestHighestValue !== null ? (
                <>
                  {formatMetricValue(classMetrics.latestHighestValue)}
                  {scoreMode === 'raw' && (
                    <span className="text-sm font-normal text-[var(--text-faint)] ml-1">分</span>
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[var(--text-muted)] truncate">
              {highestNamesLabel}
            </div>
          </div>

          {renderDeltaCard(
            classMetrics.deltaFromPrevious,
            classMetrics.deltaFromPrevious === null
              ? '需至少 2 次有成绩的小测'
              : '对比前一次小测均分',
          )}
        </div>
      ) : (
        studentMetrics && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
              <div className="text-xs font-medium text-[var(--text-muted)]">最近一次成绩</div>
              <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
                {studentMetrics.latestValue !== null ? (
                  <>
                    {formatMetricValue(studentMetrics.latestValue)}
                    {scoreMode === 'raw' && studentMetrics.latestMaxScore !== null && (
                      <span className="text-sm font-normal text-[var(--text-faint)] ml-1">
                        / {studentMetrics.latestMaxScore}
                      </span>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-1.5 text-xs text-[var(--text-muted)] truncate">
                {studentMetrics.latestQuizTitle ?? '暂无参加的小测'}
              </div>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
              <div className="text-xs font-medium text-[var(--text-muted)]">个人历史平均分</div>
              <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
                {studentMetrics.historicalAverage !== null ? (
                  <>
                    {formatMetricValue(studentMetrics.historicalAverage)}
                    {scoreMode === 'raw' && (
                      <span className="text-sm font-normal text-[var(--text-faint)] ml-1">分</span>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                已参加 {studentMetrics.attendedCount} / {studentMetrics.totalQuizCount} 次小测
              </div>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-5">
              <div className="text-xs font-medium text-[var(--text-muted)]">历史最高分</div>
              <div className="mt-2 text-2xl font-semibold text-[var(--text-primary)] font-mono-num">
                {studentMetrics.highestValue !== null ? (
                  <>
                    {formatMetricValue(studentMetrics.highestValue)}
                    {scoreMode === 'raw' && (
                      <span className="text-sm font-normal text-[var(--text-faint)] ml-1">分</span>
                    )}
                  </>
                ) : (
                  '—'
                )}
              </div>
              <div className="mt-1.5 text-xs text-[var(--text-muted)]">
                历次小测最高记录
              </div>
            </div>

            {renderDeltaCard(
              studentMetrics.deltaFromPrevious,
              studentMetrics.deltaFromPrevious === null
                ? '需至少参加 2 次小测'
                : '对比前一次已参加测验',
            )}
          </div>
        )
      )}

      {/* Recharts Trend Line Chart */}
      <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-6">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              成绩变化趋势
            </h2>
          </div>

          <div className="flex items-center gap-5 text-xs text-[var(--text-secondary)] shrink-0">
            {isClassScope ? (
              <span className="inline-flex items-center gap-2">
                <span className="w-5 h-0.5 bg-[var(--accent)] inline-block" />
                班级均分
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 h-0.5 bg-[var(--accent)] inline-block" />
                  个人成绩
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-5 h-0 border-t-2 border-dashed border-[var(--chart-class-line)] inline-block" />
                  班级均分
                </span>
              </>
            )}
          </div>
        </div>

        {quizzes.length === 0 ? (
          <div className="h-[320px] flex flex-col items-center justify-center border border-dashed border-[var(--border-default)] rounded-lg text-sm text-[var(--text-muted)]">
            <p>暂无小测记录，录入小测后即可查看成绩变化趋势图。</p>
            <button
              type="button"
              onClick={onGoToGradebook}
              className="mt-3 text-xs font-medium text-[var(--accent-text)] hover:underline"
            >
              前往成绩录入与总表
            </button>
          </div>
        ) : (
          <div
            className="w-full h-[340px]"
            data-testid={isClassScope ? 'class-trend-chart' : 'student-trend-chart'}
          >
            <ResponsiveContainer width="100%" height="100%">
              {isClassScope ? (
                <LineChart
                  data={classSeries}
                  margin={{ top: 12, right: 20, left: 0, bottom: 8 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="title"
                    padding={{ left: 24, right: 24 }}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                    axisLine={{ stroke: 'var(--chart-axis-line)' }}
                    tickLine={false}
                    dy={8}
                  />
                  <YAxis
                    domain={scoreMode === 'percent' ? [0, 100] : [0, maxRawAxis]}
                    tickFormatter={(v) => (scoreMode === 'percent' ? `${v}%` : `${v}`)}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip content={<CustomClassTooltip />} />
                  <Line
                    type="monotone"
                    dataKey={scoreMode === 'percent' ? 'classPercentAverage' : 'classAverage'}
                    name="班级均分"
                    stroke="var(--accent)"
                    strokeWidth={2.5}
                    dot={{ r: 4.5, fill: 'var(--bg-card)', stroke: 'var(--accent)', strokeWidth: 2.5 }}
                    activeDot={{ r: 6, fill: 'var(--accent)', stroke: 'var(--bg-card)', strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              ) : (
                <LineChart
                  data={studentChartSeries}
                  margin={{ top: 12, right: 20, left: 0, bottom: 8 }}
                >
                  <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="title"
                    padding={{ left: 24, right: 24 }}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                    axisLine={{ stroke: 'var(--chart-axis-line)' }}
                    tickLine={false}
                    dy={8}
                  />
                  <YAxis
                    domain={scoreMode === 'percent' ? [0, 100] : [0, maxRawAxis]}
                    tickFormatter={(v) => (scoreMode === 'percent' ? `${v}%` : `${v}`)}
                    tick={{ fill: 'var(--chart-axis)', fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                    width={44}
                  />
                  <Tooltip content={<CustomStudentTooltip />} />
                  <Line
                    type="monotone"
                    dataKey={scoreMode === 'percent' ? 'classPercentAverage' : 'classAverage'}
                    name="班级均分"
                    stroke="var(--chart-class-line)"
                    strokeWidth={1.75}
                    strokeDasharray="5 5"
                    dot={{ r: 3, fill: 'var(--chart-class-line)', strokeWidth: 0 }}
                    activeDot={{ r: 5, fill: 'var(--chart-class-dot)', strokeWidth: 0 }}
                    connectNulls={true}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey={scoreMode === 'percent' ? 'studentPercent' : 'studentScore'}
                    name={activeStudent?.name ?? '个人成绩'}
                    stroke="var(--accent)"
                    strokeWidth={2.5}
                    dot={{ r: 4.5, fill: 'var(--bg-card)', stroke: 'var(--accent)', strokeWidth: 2.5 }}
                    activeDot={{ r: 6, fill: 'var(--accent)', stroke: 'var(--bg-card)', strokeWidth: 2 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Score Distribution Box Plot Card */}
      {quizzes.length > 0 && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                得分分布箱线图
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-secondary)] shrink-0">
              {isClassScope ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-3.5 h-2.5 rounded-[2px] border border-[var(--accent)] inline-block"
                      style={{ backgroundColor: 'var(--accent-soft-fill)' }}
                    />
                    四分位箱体（Q1–Q3）
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rotate-45 border border-[var(--accent)] bg-[var(--bg-card)] inline-block" />
                    平均分
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-[var(--accent)] opacity-55 inline-block" />
                    学生得分
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full border border-[var(--danger-solid)] bg-[var(--bg-card)] inline-block" />
                    离群值
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[var(--accent)] inline-block" />
                    个人得分
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="w-3.5 h-2.5 rounded-[2px] border border-[var(--box-neutral-stroke)] inline-block"
                      style={{ backgroundColor: 'var(--box-neutral-fill)' }}
                    />
                    班级分布（Q1–Q3）
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rotate-45 border border-[var(--box-neutral-stroke)] bg-[var(--bg-card)] inline-block" />
                    班级均分
                  </span>
                </>
              )}
            </div>
          </div>

          <BoxPlotChart
            items={boxPlotItems}
            scoreMode={scoreMode}
            maxAxisValue={scoreMode === 'percent' ? 100 : maxRawAxis}
            mode={isClassScope ? 'class' : 'student'}
            summaryTitle={isClassScope ? '全班历次汇总' : '个人历次汇总'}
            summarySubtitle={
              scoreMode === 'raw' && hasMixedMaxScores
                ? '不同小测满分不同，建议切换「百分制得分率」对比'
                : isClassScope && classOverallSummary
                  ? `共 ${classOverallSummary.count} 条成绩记录`
                  : studentOverallSummary
                    ? `共参加 ${studentOverallSummary.count} 次小测`
                    : undefined
            }
            summaryStats={isClassScope ? classOverallSummary : studentOverallSummary}
            showIndividualDots={isClassScope}
          />
        </div>
      )}

      {/* Per-Quiz Breakdown Table */}
      {(isClassScope ? classSeries.length > 0 : studentChartSeries.length > 0) && (
        <div className="bg-[var(--bg-card)] border border-[var(--border-default)] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-default)]">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">小测记录</h3>
          </div>
          <div className="overflow-x-auto">
            {isClassScope ? (
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-hover)] border-b border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">小测名称</th>
                    <th className="text-left font-medium px-4 py-2.5">日期</th>
                    <th className="text-right font-medium px-4 py-2.5">满分</th>
                    <th className="text-right font-medium px-4 py-2.5">平均分</th>
                    <th className="text-right font-medium px-5 py-2.5">平均得分率</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {classSeries.map((row) => (
                    <tr
                      key={row.quizId}
                      className="hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="px-5 py-2.5 font-medium text-[var(--text-primary)]">
                        {row.title}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-muted)] font-mono-num">
                        {row.date}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--text-muted)] font-mono-num">
                        {row.maxScore}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num font-semibold text-[var(--text-primary)]">
                        {row.classAverage !== null ? row.classAverage : (
                          <span className="text-[var(--text-faint)] font-normal">—</span>
                        )}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono-num text-[var(--text-secondary)]">
                        {row.classPercentAverage !== null ? `${row.classPercentAverage}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-hover)] border-b border-[var(--border-default)] text-xs text-[var(--text-muted)]">
                  <tr>
                    <th className="text-left font-medium px-5 py-2.5">小测名称</th>
                    <th className="text-left font-medium px-4 py-2.5">日期</th>
                    <th className="text-right font-medium px-4 py-2.5">满分</th>
                    <th className="text-right font-medium px-4 py-2.5">得分</th>
                    <th className="text-right font-medium px-4 py-2.5">得分率</th>
                    <th className="text-right font-medium px-5 py-2.5">班级均分</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {studentChartSeries.map((row) => (
                    <tr
                      key={row.quizId}
                      className="hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="px-5 py-2.5 font-medium text-[var(--text-primary)]">
                        {row.title}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-muted)] font-mono-num">
                        {row.date}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[var(--text-muted)] font-mono-num">
                        {row.maxScore}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num">
                        {row.studentScore !== null ? (
                          <span className="font-semibold text-[var(--text-primary)]">
                            {row.studentScore}
                          </span>
                        ) : (
                          <span className="text-[var(--text-faint)]">缺考</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono-num text-[var(--text-secondary)]">
                        {row.studentPercent !== null ? `${row.studentPercent}%` : '—'}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono-num text-[var(--text-muted)]">
                        {row.classAverage !== null ? row.classAverage : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
