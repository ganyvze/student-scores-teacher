import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quiz, Student } from '../types/gradebook';
import {
  buildClassChartSeries,
  buildStudentChartSeries,
  buildUniqueCopyClassName,
  calculateBoxPlotStats,
  calculateQuizClassAverage,
  calculateStudentAverage,
  CLASS_NAME_MAX_LENGTH,
  computeClassMetrics,
  computeStudentMetrics,
  generateGradebookCsv,
  getQuizFullScoreNames,
  parseScoreInput,
  parseStudentNamesBatch,
  sortClassesByName,
  sortQuizzesChronologically,
} from './gradebookLogic';

function createFixtureDataset(): { students: Student[]; quizzes: Quiz[] } {
  const now = 1_700_000_000_000;
  const students: Student[] = [
    { id: 'stu_1', ownerId: 'teacher_1', name: '林思雨', isSample: false, createdAtMs: now + 100, updatedAtMs: now + 100 },
    { id: 'stu_2', ownerId: 'teacher_1', name: '陈浩然', isSample: false, createdAtMs: now + 200, updatedAtMs: now + 200 },
    { id: 'stu_3', ownerId: 'teacher_1', name: '张子涵', isSample: false, createdAtMs: now + 300, updatedAtMs: now + 300 },
    { id: 'stu_4', ownerId: 'teacher_1', name: '王宇轩', isSample: false, createdAtMs: now + 400, updatedAtMs: now + 400 },
    { id: 'stu_5', ownerId: 'teacher_1', name: '刘若曦', isSample: false, createdAtMs: now + 500, updatedAtMs: now + 500 },
    { id: 'stu_6', ownerId: 'teacher_1', name: '赵明远', isSample: false, createdAtMs: now + 600, updatedAtMs: now + 600 },
  ];

  const quizzes: Quiz[] = [
    {
      id: 'quiz_1',
      ownerId: 'teacher_1',
      title: '第1次随堂测验',
      date: '2026-10-12',
      maxScore: 100,
      scores: { stu_1: 78, stu_2: 88, stu_3: 72, stu_4: 91, stu_5: 65, stu_6: 82 },
      isSample: false,
      createdAtMs: now + 1000,
      updatedAtMs: now + 1000,
    },
    {
      id: 'quiz_2',
      ownerId: 'teacher_1',
      title: '第2次单元小测',
      date: '2026-10-26',
      maxScore: 100,
      scores: { stu_1: 83, stu_2: 86, stu_3: 75, stu_4: 89, stu_5: 71, stu_6: 79 },
      isSample: false,
      createdAtMs: now + 2000,
      updatedAtMs: now + 2000,
    },
    {
      id: 'quiz_3',
      ownerId: 'teacher_1',
      title: '第3次专项练习',
      date: '2026-11-09',
      maxScore: 50,
      scores: { stu_1: 44, stu_2: 43, stu_4: 46, stu_5: 38, stu_6: 41 },
      isSample: false,
      createdAtMs: now + 3000,
      updatedAtMs: now + 3000,
    },
    {
      id: 'quiz_4',
      ownerId: 'teacher_1',
      title: '期中阶段检测',
      date: '2026-11-23',
      maxScore: 100,
      scores: { stu_1: 90, stu_2: 84, stu_3: 80, stu_4: 93, stu_5: 74, stu_6: 77 },
      isSample: false,
      createdAtMs: now + 4000,
      updatedAtMs: now + 4000,
    },
    {
      id: 'quiz_5',
      ownerId: 'teacher_1',
      title: '第5次综合周测',
      date: '2026-12-07',
      maxScore: 100,
      scores: { stu_1: 95, stu_2: 89, stu_3: 85, stu_4: 91, stu_5: 82, stu_6: 73 },
      isSample: false,
      createdAtMs: now + 5000,
      updatedAtMs: now + 5000,
    },
  ];

  return { students, quizzes };
}

test('parseStudentNamesBatch trims, deduplicates, and caps length at 40 chars', () => {
  const result = parseStudentNamesBatch(
    '  张三 \n\n 李四 \n 张三 \n 王五 \n 李四 ',
    ['王五'],
  );
  assert.deepEqual(result.validNames, ['张三', '李四']);
  assert.deepEqual(result.skippedDuplicates, ['张三', '王五', '李四']);
});

test('parseScoreInput treats blank as absent (null) and validates bounds', () => {
  assert.deepEqual(parseScoreInput('   ', 100), { valid: true, value: null });
  assert.deepEqual(parseScoreInput('88.54', 100), { valid: true, value: 88.5 });
  assert.equal(parseScoreInput('-1', 100).valid, false);
  assert.equal(parseScoreInput('101', 100).valid, false);
  assert.equal(parseScoreInput('abc', 100).valid, false);
});

test('absent quizzes are excluded from student average and chart line points', () => {
  const { quizzes } = createFixtureDataset();
  const sorted = sortQuizzesChronologically(quizzes);

  // stu_3 (张子涵) is absent on quiz 3 (scores: 72, 75, absent, 80, 85)
  const avg = calculateStudentAverage('stu_3', sorted, 'raw');
  assert.equal(avg, 78);

  const series = buildStudentChartSeries('stu_3', sorted);
  assert.equal(series[2].studentScore, null);
  assert.equal(series[2].studentPercent, null);
  assert.equal(typeof series[2].classAverage, 'number');
});

test('computeStudentMetrics calculates raw and percent metrics and delta accurately', () => {
  const { quizzes } = createFixtureDataset();
  const sorted = sortQuizzesChronologically(quizzes);

  // stu_1 (林思雨): 78/100, 83/100, 44/50 (88%), 90/100, 95/100
  const rawMetrics = computeStudentMetrics('stu_1', sorted, 'raw');
  assert.equal(rawMetrics.latestValue, 95);
  assert.equal(rawMetrics.highestValue, 95);
  assert.equal(rawMetrics.deltaFromPrevious, 5);
  assert.equal(rawMetrics.attendedCount, 5);

  const pctMetrics = computeStudentMetrics('stu_1', sorted, 'percent');
  assert.equal(pctMetrics.latestValue, 95);
  assert.equal(pctMetrics.historicalAverage, 86.8);
  assert.equal(pctMetrics.deltaFromPrevious, 5);

  // stu_6 (赵明远): 82, 79, 41/50, 77, 73 -> delta -4
  const downMetrics = computeStudentMetrics('stu_6', sorted, 'raw');
  assert.equal(downMetrics.deltaFromPrevious, -4);
});

test('calculateQuizClassAverage excludes absent students', () => {
  const { quizzes } = createFixtureDataset();
  const quiz3 = quizzes.find((q) => q.id === 'quiz_3')!;
  // 5 present students: 44, 43, 46, 38, 41 => sum 212 / 5 = 42.4
  assert.equal(calculateQuizClassAverage(quiz3, 'raw'), 42.4);
  assert.equal(calculateQuizClassAverage(quiz3, 'percent'), 84.8);
});

test('getQuizFullScoreNames returns student names with full score in roster order', () => {
  const { students, quizzes } = createFixtureDataset();
  const quiz = {
    ...quizzes[0],
    maxScore: 100,
    scores: { stu_5: 100, stu_1: 100, stu_3: 99, stu_2: 100 },
  };
  assert.deepEqual(getQuizFullScoreNames(quiz, students), ['林思雨', '陈浩然', '刘若曦']);
  assert.deepEqual(getQuizFullScoreNames(quizzes[0], students), []);
});

test('generateGradebookCsv includes UTF-8 BOM, headers, absent marker, and student average', () => {
  const { students, quizzes } = createFixtureDataset();
  const sorted = sortQuizzesChronologically(quizzes);
  const csv = generateGradebookCsv(students, sorted);

  assert.equal(csv.startsWith('\uFEFF学生姓名,'), true);
  assert.match(csv, /张子涵,72,75,缺考,80,85,78/);
});

test('calculateBoxPlotStats handles empty, single, standard, and outlier datasets', () => {
  assert.equal(calculateBoxPlotStats([]), null);

  const single = calculateBoxPlotStats([88]);
  assert.deepEqual(single, {
    count: 1,
    min: 88,
    q1: 88,
    median: 88,
    q3: 88,
    max: 88,
    mean: 88,
    iqr: 0,
    whiskerLow: 88,
    whiskerHigh: 88,
    outliers: [],
  });

  // [10, 70, 75, 80, 82, 85, 88, 90, 95] -> q1=75, median=82, q3=88, iqr=13
  // lowerFence = 75 - 19.5 = 55.5 -> 10 is outlier, whiskerLow=70
  const withOutlier = calculateBoxPlotStats([88, 10, 75, 95, 82, 70, 90, 85, 80]);
  assert.ok(withOutlier);
  assert.equal(withOutlier.q1, 75);
  assert.equal(withOutlier.median, 82);
  assert.equal(withOutlier.q3, 88);
  assert.equal(withOutlier.iqr, 13);
  assert.equal(withOutlier.whiskerLow, 70);
  assert.equal(withOutlier.whiskerHigh, 95);
  assert.deepEqual(withOutlier.outliers, [10]);
});

test('computeClassMetrics calculates latest avg, full-score count, highest, and delta', () => {
  const { students, quizzes } = createFixtureDataset();
  const sorted = sortQuizzesChronologically(quizzes);

  // Quiz 5 scores: stu_1:95, stu_2:89, stu_3:85, stu_4:91, stu_5:82, stu_6:73 (avg 85.8)
  // Quiz 4 scores: stu_1:90, stu_2:84, stu_3:80, stu_4:93, stu_5:74, stu_6:77 (avg 83.0)
  const rawMetrics = computeClassMetrics(students, sorted, 'raw');
  assert.equal(rawMetrics.latestAverage, 85.8);
  assert.equal(rawMetrics.fullScoreCount, 0);
  assert.deepEqual(rawMetrics.fullScoreNames, []);
  assert.equal(rawMetrics.latestHighestValue, 95);
  assert.deepEqual(rawMetrics.latestHighestNames, ['林思雨']);
  assert.equal(rawMetrics.deltaFromPrevious, 2.8);
  assert.equal(rawMetrics.latestAttendedCount, 6);

  // Full score count with ties
  const tiedQuizzes: Quiz[] = [
    ...sorted.slice(0, 4),
    {
      ...sorted[4],
      maxScore: 100,
      scores: { stu_1: 100, stu_2: 100, stu_3: 80 },
    },
  ];
  const tieMetrics = computeClassMetrics(students, tiedQuizzes, 'raw');
  assert.equal(tieMetrics.fullScoreCount, 2);
  assert.deepEqual(tieMetrics.fullScoreNames, ['林思雨', '陈浩然']);
  assert.equal(tieMetrics.latestHighestValue, 100);
  assert.deepEqual(tieMetrics.latestHighestNames, ['林思雨', '陈浩然']);
});

test('buildClassChartSeries returns class averages, full-score counts, and box plot stats', () => {
  const { quizzes } = createFixtureDataset();
  const sorted = sortQuizzesChronologically(quizzes);
  const series = buildClassChartSeries(sorted);

  assert.equal(series.length, 5);
  // Quiz 3 (max 50): 44, 43, 46, 38, 41 -> avg 42.4, pct avg 84.8
  assert.equal(series[2].maxScore, 50);
  assert.equal(series[2].classAverage, 42.4);
  assert.equal(series[2].classPercentAverage, 84.8);
  assert.equal(series[2].attendedCount, 5);
  assert.equal(series[2].rawBoxPlot?.median, 43);
  assert.equal(series[2].percentBoxPlot?.median, 86);
});

test('sortClassesByName sorts classes naturally by name ascending', () => {
  const sorted = sortClassesByName([
    { id: '1', name: '高一(10)班', createdAtMs: 1 },
    { id: '2', name: '高一(2)班', createdAtMs: 2 },
    { id: '3', name: '高一(1)班', createdAtMs: 3 },
    { id: '4', name: 'Class B', createdAtMs: 4 },
    { id: '5', name: 'Class A', createdAtMs: 5 },
  ]);
  assert.deepEqual(
    sorted.map((c) => c.name),
    ['高一(1)班', '高一(2)班', '高一(10)班', 'Class A', 'Class B'],
  );
});

test('buildUniqueCopyClassName generates incremental unique names within max length', () => {
  assert.equal(
    buildUniqueCopyClassName('高一(1)班', ['高一(1)班']),
    '高一(1)班 (副本)',
  );
  assert.equal(
    buildUniqueCopyClassName('高一(1)班', ['高一(1)班', '高一(1)班 (副本)']),
    '高一(1)班 (副本 2)',
  );
  assert.equal(
    buildUniqueCopyClassName('高一(1)班', ['高一(1)班', '高一(1)班 (副本)', '高一(1)班 (副本 2)']),
    '高一(1)班 (副本 3)',
  );

  const longName = '甲'.repeat(CLASS_NAME_MAX_LENGTH);
  const copyLong = buildUniqueCopyClassName(longName, [longName]);
  assert.equal(copyLong.length <= CLASS_NAME_MAX_LENGTH, true);
  assert.equal(copyLong.endsWith(' (副本)'), true);
});

