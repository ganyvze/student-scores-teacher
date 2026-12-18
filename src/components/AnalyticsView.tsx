import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  TrendingDown,
  TrendingUp,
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
import type { ChartPoint, Quiz, ScoreMode, Student } from '../types/gradebook';
import {
  buildStudentChartSeries,
  computeStudentMetrics,
} from '../utils/gradebookLogic';

interface AnalyticsViewProps {
  students: Student[];
  quizzes: Quiz[];
  selectedStudentId: string | null;
  onSelectStudent: (studentId: string) => void;
  onGoToGradebook: () => void;
}

interface TooltipPayloadItem {
  payload?: ChartPoint;
}

function CustomScoreTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }

  const point = payload[0].payload;
  const hasPersonal = point.studentScore !== null && point.studentPercent !== null;

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg px-3.5 py-2.5 shadow-sm text-xs min-w-[200px]">
      <div className="font-semibold text-[#0F172A]">{point.title}</div>
      <div className="text-[#64748B] font-mono-num mt-0.5">
        {point.date} · 满分 {point.maxScore}
      </div>

      <div className="mt-2.5 pt-2 border-t border-[#F1F5F9] space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569]">得分</span>
          {hasPersonal ? (
            <span className="font-semibold text-[#2563EB] font-mono-num">
              {point.studentScore} 分（{point.studentPercent}%）
            </span>
          ) : (
            <span className="text-[#94A3B8]">缺考</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#475569]">当日班级均分</span>
          {point.classAverage !== null ? (
            <span className="font-medium text-[#334155] font-mono-num">
              {point.classAverage} 分（{point.classPercentAverage}%）
            </span>
          ) : (
            <span className="text-[#94A3B8]">—</span>
          )}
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

  const activeStudent = useMemo(() => {
    if (students.length === 0) return null;
    return students.find((s) => s.id === selectedStudentId) ?? students[0];
  }, [students, selectedStudentId]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  if (students.length === 0) {
    return (
      <div className="bg-white border border-[#E2E8F0] rounded-xl px-6 py-16 text-center">
        <div className="max-w-md mx-auto">
          <h2 className="text-lg font-semibold text-[#0F172A]">暂无学生数据可供分析</h2>
          <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
            请先在「成绩录入与总表」中添加学生并录入小测成绩。
          </p>
          <div className="mt-6 flex items-center justify-center">
            <button
              type="button"
              onClick={onGoToGradebook}
              className="h-10 px-5 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors"
            >
              返回成绩总表
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentIndex = activeStudent
    ? students.findIndex((s) => s.id === activeStudent.id)
    : 0;

  const filteredOptions = searchText.trim()
    ? students.filter((s) =>
        s.name.toLowerCase().includes(searchText.trim().toLowerCase()),
      )
    : students;

  const metrics = activeStudent
    ? computeStudentMetrics(activeStudent.id, quizzes, scoreMode)
    : null;
  const chartSeries = activeStudent
    ? buildStudentChartSeries(activeStudent.id, quizzes)
    : [];

  const maxRawAxis = useMemo(() => {
    if (quizzes.length === 0) return 100;
    return Math.max(100, ...quizzes.map((q) => q.maxScore));
  }, [quizzes]);

  const unitLabel = scoreMode === 'percent' ? '%' : ' 分';

  function formatMetricValue(val: number | null): string {
    if (val === null) return '—';
    return scoreMode === 'percent' ? `${val}%` : `${val}`;
  }

  function stepStudent(delta: number) {
    if (students.length <= 1) return;
    const nextIdx = (currentIndex + delta + students.length) % students.length;
    onSelectStudent(students[nextIdx].id);
  }

  return (
    <div className="space-y-6">
      {/* Top Controls: Student Selector + Score Mode Toggle */}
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
              aria-label="选择要查看的学生"
              className="inline-flex items-center justify-between gap-3 h-10 px-3.5 min-w-[200px] bg-white border border-[#E2E8F0] hover:border-[#CBD5E1] rounded-lg text-sm font-medium text-[#0F172A] transition-colors"
            >
              <span className="truncate">{activeStudent?.name}</span>
              <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
            </button>

            {dropdownOpen && (
              <div className="absolute left-0 mt-1.5 w-64 bg-white border border-[#E2E8F0] rounded-xl shadow-sm z-30 overflow-hidden">
                <div className="p-2 border-b border-[#F1F5F9]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      autoFocus
                      placeholder="输入学生姓名搜索..."
                      aria-label="搜索学生姓名"
                      className="w-full h-8 pl-8 pr-2.5 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-md focus:outline-none focus:border-[#2563EB]"
                    />
                  </div>
                </div>
                <ul role="listbox" className="max-h-60 overflow-y-auto py-1">
                  {filteredOptions.length === 0 ? (
                    <li className="px-3 py-2 text-xs text-[#94A3B8]">无匹配学生</li>
                  ) : (
                    filteredOptions.map((student) => {
                      const selected = student.id === activeStudent?.id;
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
                                ? 'bg-[#EFF6FF] text-[#2563EB] font-medium'
                                : 'text-[#0F172A] hover:bg-[#F8FAFC]'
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

          <div className="inline-flex items-center border border-[#E2E8F0] bg-white rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => stepStudent(-1)}
              disabled={students.length <= 1}
              aria-label="上一位学生"
              className="h-10 w-9 flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 border-r border-[#E2E8F0] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepStudent(1)}
              disabled={students.length <= 1}
              aria-label="下一位学生"
              className="h-10 w-9 flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-40 transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Score / Percentage Mode Toggle */}
        <div
          className="inline-flex items-center p-1 bg-[#F1F5F9] rounded-lg self-start sm:self-auto"
          role="group"
          aria-label="分数显示模式"
        >
          <button
            type="button"
            onClick={() => setScoreMode('raw')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scoreMode === 'raw'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            原始分数
          </button>
          <button
            type="button"
            onClick={() => setScoreMode('percent')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              scoreMode === 'percent'
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            百分制得分率
          </button>
        </div>
      </div>

      {/* 4 Minimalist KPI Cards */}
      {metrics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B]">最近一次成绩</div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono-num">
              {metrics.latestValue !== null ? (
                <>
                  {formatMetricValue(metrics.latestValue)}
                  {scoreMode === 'raw' && metrics.latestMaxScore !== null && (
                    <span className="text-sm font-normal text-[#94A3B8] ml-1">
                      / {metrics.latestMaxScore}
                    </span>
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[#64748B] truncate">
              {metrics.latestQuizTitle ?? '暂无参加的小测'}
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B]">个人历史平均分</div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono-num">
              {metrics.historicalAverage !== null ? (
                <>
                  {formatMetricValue(metrics.historicalAverage)}
                  {scoreMode === 'raw' && (
                    <span className="text-sm font-normal text-[#94A3B8] ml-1">分</span>
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[#64748B] tabular-nums">
              已参加 {metrics.attendedCount} / {metrics.totalQuizCount} 次小测
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B]">历史最高分</div>
            <div className="mt-2 text-2xl font-semibold text-[#0F172A] font-mono-num">
              {metrics.highestValue !== null ? (
                <>
                  {formatMetricValue(metrics.highestValue)}
                  {scoreMode === 'raw' && (
                    <span className="text-sm font-normal text-[#94A3B8] ml-1">分</span>
                  )}
                </>
              ) : (
                '—'
              )}
            </div>
            <div className="mt-1.5 text-xs text-[#64748B]">
              历次小测最高记录
            </div>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
            <div className="text-xs font-medium text-[#64748B]">较上次小测变化</div>
            <div className="mt-2 flex items-center gap-2">
              {metrics.deltaFromPrevious === null ? (
                <span className="text-2xl font-semibold text-[#94A3B8] font-mono-num">—</span>
              ) : metrics.deltaFromPrevious > 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-base font-semibold text-[#15803D] bg-[#F0FDF4] font-mono-num">
                  <TrendingUp className="w-4 h-4" />+{metrics.deltaFromPrevious}
                  {unitLabel}
                </span>
              ) : metrics.deltaFromPrevious < 0 ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-base font-semibold text-[#B91C1C] bg-[#FEF2F2] font-mono-num">
                  <TrendingDown className="w-4 h-4" />
                  {metrics.deltaFromPrevious}
                  {unitLabel}
                </span>
              ) : (
                <span className="inline-flex items-center px-2.5 py-1 rounded-md text-base font-semibold text-[#475569] bg-[#F1F5F9] font-mono-num">
                  0{unitLabel}（持平）
                </span>
              )}
            </div>
            <div className="mt-1.5 text-xs text-[#64748B]">
              {metrics.deltaFromPrevious === null
                ? '需至少参加 2 次小测'
                : '对比前一次已参加测验'}
            </div>
          </div>
        </div>
      )}

      {/* Recharts Trend Line Chart */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-6">
          <div>
            <h2 className="text-base font-semibold text-[#0F172A]">
              成绩变化趋势
            </h2>
          </div>

          <div className="flex items-center gap-5 text-xs text-[#475569] shrink-0">
            <span className="inline-flex items-center gap-2">
              <span className="w-5 h-0.5 bg-[#2563EB] inline-block" />
              个人成绩
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="w-5 h-0 border-t-2 border-dashed border-[#94A3B8] inline-block" />
              班级均分
            </span>
          </div>
        </div>

        {quizzes.length === 0 ? (
          <div className="h-[320px] flex flex-col items-center justify-center border border-dashed border-[#E2E8F0] rounded-lg text-sm text-[#64748B]">
            <p>暂无小测记录，录入小测后即可查看成绩变化趋势图。</p>
            <button
              type="button"
              onClick={onGoToGradebook}
              className="mt-3 text-xs font-medium text-[#2563EB] hover:underline"
            >
              前往成绩录入与总表
            </button>
          </div>
        ) : (
          <div className="w-full h-[340px]" data-testid="student-trend-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartSeries}
                margin={{ top: 12, right: 20, left: 0, bottom: 8 }}
              >
                <CartesianGrid stroke="#F1F5F9" vertical={false} />
                <XAxis
                  dataKey="title"
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={{ stroke: '#E2E8F0' }}
                  tickLine={false}
                  dy={8}
                />
                <YAxis
                  domain={scoreMode === 'percent' ? [0, 100] : [0, maxRawAxis]}
                  tickFormatter={(v) => (scoreMode === 'percent' ? `${v}%` : `${v}`)}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip content={<CustomScoreTooltip />} />
                <Line
                  type="monotone"
                  dataKey={scoreMode === 'percent' ? 'classPercentAverage' : 'classAverage'}
                  name="班级均分"
                  stroke="#94A3B8"
                  strokeWidth={1.75}
                  strokeDasharray="5 5"
                  dot={{ r: 3, fill: '#94A3B8', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#64748B', strokeWidth: 0 }}
                  connectNulls={true}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey={scoreMode === 'percent' ? 'studentPercent' : 'studentScore'}
                  name={activeStudent?.name ?? '个人成绩'}
                  stroke="#2563EB"
                  strokeWidth={2.5}
                  dot={{ r: 4.5, fill: '#FFFFFF', stroke: '#2563EB', strokeWidth: 2.5 }}
                  activeDot={{ r: 6, fill: '#2563EB', stroke: '#FFFFFF', strokeWidth: 2 }}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Per-Quiz Breakdown Table */}
      {chartSeries.length > 0 && (
        <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E2E8F0]">
            <h3 className="text-sm font-semibold text-[#0F172A]">小测记录</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs text-[#64748B]">
                <tr>
                  <th className="text-left font-medium px-5 py-2.5">小测名称</th>
                  <th className="text-left font-medium px-4 py-2.5">日期</th>
                  <th className="text-right font-medium px-4 py-2.5">满分</th>
                  <th className="text-right font-medium px-4 py-2.5">得分</th>
                  <th className="text-right font-medium px-4 py-2.5">得分率</th>
                  <th className="text-right font-medium px-5 py-2.5">班级均分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {chartSeries.map((row) => (
                  <tr key={row.quizId} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-5 py-2.5 font-medium text-[#0F172A]">{row.title}</td>
                    <td className="px-4 py-2.5 text-[#64748B] font-mono-num">{row.date}</td>
                    <td className="px-4 py-2.5 text-right text-[#64748B] font-mono-num">
                      {row.maxScore}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num">
                      {row.studentScore !== null ? (
                        <span className="font-semibold text-[#0F172A]">{row.studentScore}</span>
                      ) : (
                        <span className="text-[#94A3B8]">缺考</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num text-[#475569]">
                      {row.studentPercent !== null ? `${row.studentPercent}%` : '—'}
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono-num text-[#64748B]">
                      {row.classAverage !== null ? row.classAverage : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
