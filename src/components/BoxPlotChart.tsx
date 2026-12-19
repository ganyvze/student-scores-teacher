import { useEffect, useRef, useState } from 'react';
import type { BoxPlotStats, ScoreMode } from '../types/gradebook';

export interface BoxPlotSeriesItem {
  id: string;
  label: string;
  date: string;
  maxScore: number;
  stats: BoxPlotStats | null;
  rawValues: number[];
  highlightValue?: number | null;
  highlightLabel?: string;
}

interface BoxPlotChartProps {
  items: BoxPlotSeriesItem[];
  scoreMode: ScoreMode;
  maxAxisValue: number;
  summaryTitle?: string;
  summaryStats: BoxPlotStats | null;
  summarySubtitle?: string;
  mode: 'class' | 'student';
  showIndividualDots?: boolean;
}

function deterministicJitter(index: number, seed: number): number {
  const x = Math.sin((index + 1) * 12.9898 + (seed + 1) * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function buildNiceTicks(maxValue: number, steps = 5): number[] {
  if (maxValue <= 0) return [0];
  const rawStep = maxValue / steps;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let niceStep = magnitude;
  if (normalized > 5) niceStep = 10 * magnitude;
  else if (normalized > 2) niceStep = 5 * magnitude;
  else if (normalized > 1) niceStep = 2 * magnitude;

  const ticks: number[] = [];
  for (let v = 0; v < maxValue; v += niceStep) {
    ticks.push(Math.round(v * 10) / 10);
  }
  if (ticks[ticks.length - 1] !== maxValue) {
    ticks.push(maxValue);
  }
  return ticks;
}

function HorizontalSummaryBoxPlot({
  title,
  subtitle,
  stats,
  maxAxisValue,
  unit,
}: {
  title: string;
  subtitle?: string;
  stats: BoxPlotStats;
  maxAxisValue: number;
  unit: string;
}) {
  const safeMax = Math.max(maxAxisValue, stats.max, 1);
  const pct = (val: number) => `${Math.max(0, Math.min(100, (val / safeMax) * 100))}%`;

  const whiskerLeft = (stats.whiskerLow / safeMax) * 100;
  const whiskerRight = (stats.whiskerHigh / safeMax) * 100;
  const q1Pct = (stats.q1 / safeMax) * 100;
  const q3Pct = (stats.q3 / safeMax) * 100;
  const medianPct = (stats.median / safeMax) * 100;
  const meanPct = (stats.mean / safeMax) * 100;

  return (
    <div className="mb-5 p-4 rounded-lg bg-[var(--bg-hover)] border border-[var(--border-subtle)]">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[var(--text-primary)]">
            {title}
          </span>
          {subtitle && (
            <span className="text-[11px] text-[var(--text-muted)]">{subtitle}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)] font-mono-num">
          <span>
            最小 <strong className="text-[var(--text-primary)] font-semibold">{stats.min}{unit}</strong>
          </span>
          <span>
            Q1 <strong className="text-[var(--text-primary)] font-semibold">{stats.q1}{unit}</strong>
          </span>
          <span>
            中位 <strong className="text-[var(--accent-text)] font-semibold">{stats.median}{unit}</strong>
          </span>
          <span>
            Q3 <strong className="text-[var(--text-primary)] font-semibold">{stats.q3}{unit}</strong>
          </span>
          <span>
            最大 <strong className="text-[var(--text-primary)] font-semibold">{stats.max}{unit}</strong>
          </span>
          <span>
            IQR <strong className="text-[var(--text-secondary)] font-medium">{stats.iqr}{unit}</strong>
          </span>
        </div>
      </div>

      <div className="relative h-9 select-none" aria-hidden="true">
        {/* Baseline */}
        <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-[var(--border-default)]" />

        {/* Whisker line */}
        <div
          className="absolute top-1/2 -translate-y-1/2 h-[2px] bg-[var(--accent)] opacity-75"
          style={{
            left: `${whiskerLeft}%`,
            width: `${Math.max(0, whiskerRight - whiskerLeft)}%`,
          }}
        />
        {/* Whisker caps */}
        <div
          className="absolute top-1/2 -translate-y-1/2 w-[2px] h-3.5 bg-[var(--accent)] opacity-80 -ml-[1px]"
          style={{ left: `${whiskerLeft}%` }}
        />
        <div
          className="absolute top-1/2 -translate-y-1/2 w-[2px] h-3.5 bg-[var(--accent)] opacity-80 -ml-[1px]"
          style={{ left: `${whiskerRight}%` }}
        />

        {/* IQR box */}
        <div
          className="absolute top-1/2 -translate-y-1/2 h-6 rounded-[3px] border-[1.75px] border-[var(--accent)]"
          style={{
            left: `${q1Pct}%`,
            width: `${Math.max(0.6, q3Pct - q1Pct)}%`,
            backgroundColor: 'var(--accent-soft-fill)',
          }}
        />

        {/* Median bar */}
        <div
          className="absolute top-1/2 -translate-y-1/2 w-[2.5px] h-6 bg-[var(--accent)] -ml-[1.25px]"
          style={{ left: `${medianPct}%` }}
        />

        {/* Mean diamond */}
        <div
          className="absolute top-1/2 w-2.5 h-2.5 bg-[var(--bg-card)] border-2 border-[var(--accent)] -translate-x-1/2 -translate-y-1/2 rotate-45"
          style={{ left: `${meanPct}%` }}
          title={`均值 ${stats.mean}${unit}`}
        />

        {/* Outliers */}
        {stats.outliers.map((val, idx) => (
          <div
            key={`${val}-${idx}`}
            className="absolute top-1/2 w-2 h-2 rounded-full border-[1.5px] border-[var(--danger-solid)] bg-[var(--bg-card)] -translate-x-1/2 -translate-y-1/2"
            style={{ left: pct(val) }}
          />
        ))}
      </div>

      <div className="flex justify-between text-[10px] text-[var(--text-faint)] font-mono-num mt-0.5">
        <span>0{unit}</span>
        <span>{Math.round((safeMax / 2) * 10) / 10}{unit}</span>
        <span>{safeMax}{unit}</span>
      </div>
    </div>
  );
}

export function BoxPlotChart({
  items,
  scoreMode,
  maxAxisValue,
  summaryTitle,
  summaryStats,
  summarySubtitle,
  mode,
  showIndividualDots = true,
}: BoxPlotChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(760);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.floor(el.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const unit = scoreMode === 'percent' ? '%' : ' 分';
  const shortUnit = scoreMode === 'percent' ? '%' : '';
  const height = 310;
  const margin = { top: 20, right: 20, bottom: 42, left: 46 };
  const innerWidth = Math.max(120, width - margin.left - margin.right);
  const innerHeight = height - margin.top - margin.bottom;

  const yMax = Math.max(maxAxisValue, 1);
  const yTicks = buildNiceTicks(yMax, 5);
  const yScale = (val: number) => margin.top + innerHeight - (Math.max(0, Math.min(yMax, val)) / yMax) * innerHeight;

  const step = items.length > 0 ? innerWidth / items.length : innerWidth;
  const boxWidth = Math.min(44, Math.max(18, step * 0.42));
  const capWidth = boxWidth * 0.56;

  const hoveredItem = hoveredIndex !== null ? items[hoveredIndex] : null;
  const hoveredX = hoveredIndex !== null ? margin.left + step * (hoveredIndex + 0.5) : 0;
  const tooltipOnLeft = hoveredX > width * 0.6;

  return (
    <div>
      {summaryStats && summaryTitle && (
        <HorizontalSummaryBoxPlot
          title={summaryTitle}
          subtitle={summarySubtitle}
          stats={summaryStats}
          maxAxisValue={yMax}
          unit={shortUnit}
        />
      )}

      <div
        ref={containerRef}
        className="relative w-full select-none"
        data-testid={mode === 'class' ? 'class-box-plot' : 'student-box-plot'}
      >
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={mode === 'class' ? '班级历次小测得分分布箱线图' : '个人得分在班级历次分布中的位置箱线图'}
          className="block w-full overflow-visible"
        >
          {/* Horizontal grid lines and Y labels */}
          {yTicks.map((tick) => {
            const y = yScale(tick);
            return (
              <g key={tick}>
                <line
                  x1={margin.left}
                  x2={width - margin.right}
                  y1={y}
                  y2={y}
                  stroke={tick === 0 ? 'var(--chart-axis-line)' : 'var(--chart-grid)'}
                  strokeWidth={1}
                />
                <text
                  x={margin.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11}
                  fill="var(--chart-axis)"
                  className="font-mono-num"
                >
                  {scoreMode === 'percent' ? `${tick}%` : tick}
                </text>
              </g>
            );
          })}

          {/* Each quiz box plot */}
          {items.map((item, idx) => {
            const cx = margin.left + step * (idx + 0.5);
            const isHovered = hoveredIndex === idx;
            const labelText =
              item.label.length > (step < 84 ? 4 : 8)
                ? `${item.label.slice(0, step < 84 ? 4 : 7)}…`
                : item.label;

            const isClassAccent = mode === 'class';
            const strokeColor = isClassAccent ? 'var(--accent)' : 'var(--box-neutral-stroke)';
            const fillColor = isClassAccent ? 'var(--accent-soft-fill)' : 'var(--box-neutral-fill)';

            return (
              <g
                key={item.id}
                onMouseEnter={() => setHoveredIndex(idx)}
                onMouseLeave={() => setHoveredIndex(null)}
                onFocus={() => setHoveredIndex(idx)}
                onBlur={() => setHoveredIndex(null)}
                tabIndex={0}
                className="outline-none"
                role="graphics-symbol"
                aria-label={
                  item.stats
                    ? `${item.label}：中位数 ${item.stats.median}${unit}，Q1 ${item.stats.q1}${unit}，Q3 ${item.stats.q3}${unit}`
                    : `${item.label}：暂无成绩`
                }
              >
                {/* Hover column highlight */}
                <rect
                  x={margin.left + step * idx + 2}
                  y={margin.top}
                  width={Math.max(4, step - 4)}
                  height={innerHeight}
                  rx={6}
                  fill={isHovered ? 'var(--bg-subtle)' : 'transparent'}
                  opacity={isHovered ? 0.65 : 0}
                />

                {item.stats ? (
                  <>
                    {/* Whisker line */}
                    <line
                      x1={cx}
                      x2={cx}
                      y1={yScale(item.stats.whiskerHigh)}
                      y2={yScale(item.stats.whiskerLow)}
                      stroke={strokeColor}
                      strokeWidth={1.6}
                      opacity={0.85}
                    />
                    {/* Upper whisker cap */}
                    <line
                      x1={cx - capWidth / 2}
                      x2={cx + capWidth / 2}
                      y1={yScale(item.stats.whiskerHigh)}
                      y2={yScale(item.stats.whiskerHigh)}
                      stroke={strokeColor}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />
                    {/* Lower whisker cap */}
                    <line
                      x1={cx - capWidth / 2}
                      x2={cx + capWidth / 2}
                      y1={yScale(item.stats.whiskerLow)}
                      y2={yScale(item.stats.whiskerLow)}
                      stroke={strokeColor}
                      strokeWidth={1.6}
                      strokeLinecap="round"
                    />

                    {/* IQR Box */}
                    <rect
                      x={cx - boxWidth / 2}
                      y={yScale(item.stats.q3)}
                      width={boxWidth}
                      height={Math.max(3, yScale(item.stats.q1) - yScale(item.stats.q3))}
                      rx={3}
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth={1.8}
                    />

                    {/* Median line */}
                    <line
                      x1={cx - boxWidth / 2}
                      x2={cx + boxWidth / 2}
                      y1={yScale(item.stats.median)}
                      y2={yScale(item.stats.median)}
                      stroke={strokeColor}
                      strokeWidth={2.5}
                    />

                    {/* Individual student score dots (subtle jitter in class mode) */}
                    {showIndividualDots &&
                      mode === 'class' &&
                      item.rawValues.length <= 40 &&
                      item.rawValues.map((val, dotIdx) => {
                        const isOutlier = item.stats?.outliers.some(
                          (o) => Math.abs(o - val) < 1e-6,
                        );
                        if (isOutlier) return null;
                        const jitter = deterministicJitter(dotIdx, idx) * (boxWidth * 0.34);
                        return (
                          <circle
                            key={`${idx}-d-${dotIdx}`}
                            cx={cx + jitter}
                            cy={yScale(val)}
                            r={2.5}
                            fill="var(--accent)"
                            opacity={0.42}
                          />
                        );
                      })}

                    {/* Outliers */}
                    {item.stats.outliers.map((val, outIdx) => (
                      <circle
                        key={`${idx}-o-${outIdx}`}
                        cx={cx}
                        cy={yScale(val)}
                        r={3.5}
                        fill="var(--bg-card)"
                        stroke="var(--danger-solid)"
                        strokeWidth={1.75}
                      />
                    ))}

                    {/* Mean marker (small diamond) */}
                    <polygon
                      points={`${cx},${yScale(item.stats.mean) - 3.5} ${cx + 3.5},${yScale(item.stats.mean)} ${cx},${yScale(item.stats.mean) + 3.5} ${cx - 3.5},${yScale(item.stats.mean)}`}
                      fill="var(--bg-card)"
                      stroke={strokeColor}
                      strokeWidth={1.5}
                    />
                  </>
                ) : (
                  <text
                    x={cx}
                    y={margin.top + innerHeight / 2}
                    textAnchor="middle"
                    fontSize={11}
                    fill="var(--text-faint)"
                  >
                    暂无
                  </text>
                )}

                {/* Highlighted personal score dot in student mode */}
                {mode === 'student' &&
                  typeof item.highlightValue === 'number' &&
                  Number.isFinite(item.highlightValue) && (
                    <g>
                      <circle
                        cx={cx}
                        cy={yScale(item.highlightValue)}
                        r={6.5}
                        fill="var(--accent)"
                        stroke="var(--bg-card)"
                        strokeWidth={2}
                      />
                    </g>
                  )}

                {/* X-axis label */}
                <text
                  x={cx}
                  y={height - 14}
                  textAnchor="middle"
                  fontSize={11}
                  fill={isHovered ? 'var(--text-primary)' : 'var(--chart-axis)'}
                  fontWeight={isHovered ? 600 : 400}
                >
                  {labelText}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Interactive Tooltip */}
        {hoveredItem && (
          <div
            className="pointer-events-none absolute top-3 z-20 min-w-[200px] bg-[var(--bg-card)] border border-[var(--border-default)] rounded-lg px-3.5 py-2.5 shadow-md text-xs"
            style={
              tooltipOnLeft
                ? { left: Math.max(8, hoveredX - 220) }
                : { left: Math.min(width - 216, hoveredX + 16) }
            }
          >
            <div className="font-semibold text-[var(--text-primary)]">
              {hoveredItem.label}
            </div>
            <div className="text-[var(--text-muted)] font-mono-num mt-0.5">
              {hoveredItem.date} · 满分 {hoveredItem.maxScore}
            </div>

            {mode === 'student' && (
              <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-4">
                <span className="text-[var(--text-secondary)]">
                  {hoveredItem.highlightLabel ?? '得分'}
                </span>
                {typeof hoveredItem.highlightValue === 'number' ? (
                  <span className="font-semibold text-[var(--accent-text)] font-mono-num">
                    {hoveredItem.highlightValue}
                    {unit}
                  </span>
                ) : (
                  <span className="text-[var(--text-faint)]">缺考</span>
                )}
              </div>
            )}

            {hoveredItem.stats ? (
              <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] space-y-1 font-mono-num">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-muted)]">参考人数</span>
                  <span className="text-[var(--text-primary)] font-medium">
                    {hoveredItem.stats.count} 人
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-muted)]">最大值 / 最小值</span>
                  <span className="text-[var(--text-primary)]">
                    {hoveredItem.stats.max}
                    {shortUnit} / {hoveredItem.stats.min}
                    {shortUnit}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-muted)]">上四分位 Q3</span>
                  <span className="text-[var(--text-primary)]">
                    {hoveredItem.stats.q3}
                    {shortUnit}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-secondary)] font-medium">中位数</span>
                  <span className="text-[var(--accent-text)] font-semibold">
                    {hoveredItem.stats.median}
                    {shortUnit}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-muted)]">下四分位 Q1</span>
                  <span className="text-[var(--text-primary)]">
                    {hoveredItem.stats.q1}
                    {shortUnit}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-[var(--text-muted)]">平均分</span>
                  <span className="text-[var(--text-primary)]">
                    {hoveredItem.stats.mean}
                    {shortUnit}
                  </span>
                </div>
                {hoveredItem.stats.outliers.length > 0 && (
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-[var(--danger-text)]">离群值</span>
                    <span className="text-[var(--danger-text)]">
                      {hoveredItem.stats.outliers.join(', ')}
                      {shortUnit}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-2 pt-2 border-t border-[var(--border-subtle)] text-[var(--text-faint)]">
                暂无有效成绩数据
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
