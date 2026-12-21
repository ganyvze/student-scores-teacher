import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiAction, Quiz, Student } from '../types/gradebook';
import {
  buildAiDiffMatrix,
  calculateDiffColumnAverage,
  calculateDiffRowAverage,
  updateCellColorInActions,
  updateCellScoreInActions,
} from './aiDiff';

const baseStudents: Student[] = [
  {
    id: '1',
    ownerId: 'd1',
    name: '林思雨',
    isSample: false,
    createdAtMs: 1000,
    updatedAtMs: 1000,
  },
  {
    id: '2',
    ownerId: 'd1',
    name: '张子涵',
    isSample: false,
    createdAtMs: 1001,
    updatedAtMs: 1001,
  },
];

const baseQuizzes: Quiz[] = [
  {
    id: '10',
    ownerId: 'd1',
    title: '第1次测验',
    date: '2026-10-01',
    maxScore: 100,
    scores: { '1': 85, '2': 92 },
    isSample: false,
    createdAtMs: 2000,
    updatedAtMs: 2000,
  },
];

test('buildAiDiffMatrix handles all 6 controlled action types and links temp keys', () => {
  const actions: AiAction[] = [
    { type: 'add_student', name: '陈明' },
    { type: 'rename_student', studentId: '2', oldName: '张子涵', newName: '张子涵（转）' },
    {
      type: 'create_quiz',
      tempQuizKey: 'new_q1',
      title: '第2次测验',
      quizDate: '2026-10-15',
      maxScore: 120,
    },
    {
      type: 'update_quiz',
      quizId: '10',
      title: '第1次小测',
      quizDate: '2026-10-01',
      maxScore: 100,
    },
    {
      type: 'upsert_score',
      studentId: '1',
      quizId: '10',
      studentName: '林思雨',
      quizTitle: '第1次小测',
      oldScore: 85,
      newScore: 95,
    },
    {
      type: 'upsert_score',
      tempStudentName: '陈明',
      tempQuizKey: 'new_q1',
      studentName: '陈明',
      quizTitle: '第2次测验',
      oldScore: null,
      newScore: 114,
    },
    {
      type: 'delete_score',
      studentId: '2',
      quizId: '10',
      studentName: '张子涵',
      quizTitle: '第1次测验',
      oldScore: 92,
    },
  ];

  const matrix = buildAiDiffMatrix(baseStudents, baseQuizzes, actions);

  assert.equal(matrix.rows.length, 3);
  assert.equal(matrix.columns.length, 2);
  assert.equal(matrix.changedCellCount, 3);

  const renamedRow = matrix.rows.find((r) => r.studentId === '2')!;
  assert.equal(renamedRow.isRenamed, true);
  assert.equal(renamedRow.oldName, '张子涵');
  assert.equal(renamedRow.displayName, '张子涵（转）');

  const newRow = matrix.rows.find((r) => r.isNew)!;
  assert.equal(newRow.displayName, '陈明');

  const updatedCol = matrix.columns.find((c) => c.quizId === '10')!;
  assert.equal(updatedCol.isUpdated, true);
  assert.equal(updatedCol.title, '第1次小测');
  assert.equal(updatedCol.oldTitle, '第1次测验');

  const newCol = matrix.columns.find((c) => c.isNew)!;
  assert.equal(newCol.title, '第2次测验');

  assert.equal(matrix.cells['stu:1']['quiz:10'].oldScore, 85);
  assert.equal(matrix.cells['stu:1']['quiz:10'].newScore, 95);
  assert.equal(matrix.cells['stu:1']['quiz:10'].hasDiff, true);

  assert.equal(matrix.cells['stu:2']['quiz:10'].oldScore, 92);
  assert.equal(matrix.cells['stu:2']['quiz:10'].newScore, null);
  assert.equal(matrix.cells['stu:2']['quiz:10'].status, 'deleted');

  assert.equal(matrix.cells['new_stu:陈明']['new_quiz:new_q1'].oldScore, null);
  assert.equal(matrix.cells['new_stu:陈明']['new_quiz:new_q1'].newScore, 114);
  assert.equal(matrix.cells['new_stu:陈明']['new_quiz:new_q1'].status, 'added');

  assert.equal(calculateDiffColumnAverage('quiz:10', matrix.rows, matrix.cells), 95);
  assert.equal(calculateDiffRowAverage('new_stu:陈明', matrix.columns, matrix.cells), 114);
});

test('updateCellScoreInActions updates existing proposal, adds new edit, and removes no-op revert', () => {
  const initial: AiAction[] = [
    {
      type: 'upsert_score',
      studentId: '1',
      quizId: '10',
      studentName: '林思雨',
      quizTitle: '第1次测验',
      oldScore: 85,
      newScore: 95,
    },
  ];
  const matrix = buildAiDiffMatrix(baseStudents, baseQuizzes, initial);
  const row1 = matrix.rows.find((r) => r.studentId === '1')!;
  const row2 = matrix.rows.find((r) => r.studentId === '2')!;
  const col1 = matrix.columns[0];

  // Tweak proposed score 95 -> 98
  const tweaked = updateCellScoreInActions(initial, baseStudents, baseQuizzes, row1, col1, 98);
  assert.equal(tweaked.length, 1);
  assert.equal(tweaked[0].type, 'upsert_score');
  if (tweaked[0].type === 'upsert_score') {
    assert.equal(tweaked[0].newScore, 98);
  }

  // Revert back to original score 85 removes the no-op action
  const reverted = updateCellScoreInActions(tweaked, baseStudents, baseQuizzes, row1, col1, 85);
  assert.equal(reverted.length, 0);

  // Edit previously untouched cell to absent (null) adds an upsert_score action
  const addedAbsent = updateCellScoreInActions(reverted, baseStudents, baseQuizzes, row2, col1, null);
  assert.equal(addedAbsent.length, 1);
  assert.equal(addedAbsent[0].type, 'upsert_score');
  if (addedAbsent[0].type === 'upsert_score') {
    assert.equal(addedAbsent[0].oldScore, 92);
    assert.equal(addedAbsent[0].newScore, null);
  }
});

test('buildAiDiffMatrix handles delete_student and delete_quiz cleanly and excludes them from averages', () => {
  const twoQuizzes: Quiz[] = [
    ...baseQuizzes,
    {
      id: '20',
      ownerId: 'd1',
      title: '第2次测验',
      date: '2026-10-10',
      maxScore: 100,
      scores: { '1': 90, '2': 70 },
      isSample: false,
      createdAtMs: 2001,
      updatedAtMs: 2001,
    },
  ];

  const actions: AiAction[] = [
    { type: 'delete_student', studentId: '2', studentName: '张子涵' },
    { type: 'delete_quiz', quizId: '20', quizTitle: '第2次测验', quizDate: '2026-10-10' },
  ];

  const matrix = buildAiDiffMatrix(baseStudents, twoQuizzes, actions);
  const deletedRow = matrix.rows.find((r) => r.studentId === '2')!;
  const survivingRow = matrix.rows.find((r) => r.studentId === '1')!;
  const deletedCol = matrix.columns.find((c) => c.quizId === '20')!;
  const survivingCol = matrix.columns.find((c) => c.quizId === '10')!;

  assert.equal(deletedRow.isDeleted, true);
  assert.equal(deletedRow.hasAnyChange, true);
  assert.equal(survivingRow.isDeleted, false);
  assert.equal(deletedCol.isDeleted, true);
  assert.equal(survivingCol.isDeleted, false);
  assert.equal(matrix.changedCellCount, 0);

  // Deleted student and quiz cells show deleted status and null newScore
  assert.equal(matrix.cells['stu:2']['quiz:10'].status, 'deleted');
  assert.equal(matrix.cells['stu:2']['quiz:10'].newScore, null);
  assert.equal(matrix.cells['stu:1']['quiz:20'].status, 'deleted');
  assert.equal(matrix.cells['stu:1']['quiz:20'].newScore, null);

  // Averages exclude deleted student and deleted quiz
  assert.equal(calculateDiffColumnAverage('quiz:10', matrix.rows, matrix.cells), 85);
  assert.equal(calculateDiffRowAverage('stu:1', matrix.columns, matrix.cells), 85);

  // Editing a cell on a deleted row or column is a no-op
  const unchanged = updateCellScoreInActions(
    actions,
    baseStudents,
    twoQuizzes,
    deletedRow,
    survivingCol,
    99,
  );
  assert.equal(unchanged.length, 2);
});

test('buildAiDiffMatrix and updateCellColorInActions track cell color changes independently of scores', () => {
  const coloredQuizzes: Quiz[] = [
    {
      ...baseQuizzes[0],
      cellColors: { '1': 'sky' },
    },
  ];

  const actions: AiAction[] = [
    { type: 'add_student', name: '陈明' },
    {
      type: 'set_cell_color',
      studentId: '1',
      quizId: '10',
      studentName: '林思雨',
      quizTitle: '第1次测验',
      oldColor: 'sky',
      newColor: 'rose',
    },
    {
      type: 'set_cell_color',
      tempStudentName: '陈明',
      quizId: '10',
      studentName: '陈明',
      quizTitle: '第1次测验',
      oldColor: null,
      newColor: 'emerald',
    },
  ];

  const matrix = buildAiDiffMatrix(baseStudents, coloredQuizzes, actions);
  assert.equal(matrix.changedCellCount, 0);
  assert.equal(matrix.changedColorCellCount, 2);

  const cell1 = matrix.cells['stu:1']['quiz:10'];
  assert.equal(cell1.oldColor, 'sky');
  assert.equal(cell1.newColor, 'rose');
  assert.equal(cell1.hasColorDiff, true);
  assert.equal(cell1.hasScoreDiff, false);
  assert.equal(cell1.hasDiff, true);
  assert.equal(cell1.status, 'changed');

  const cellNew = matrix.cells['new_stu:陈明']['quiz:10'];
  assert.equal(cellNew.newColor, 'emerald');
  assert.equal(cellNew.hasColorDiff, true);

  // Tweaking existing color updates in place
  const row1 = matrix.rows.find((r) => r.studentId === '1')!;
  const col1 = matrix.columns[0];
  const updated = updateCellColorInActions(actions, coloredQuizzes, row1, col1, 'amber');
  assert.equal(updated.length, 3);
  const updatedAction = updated.find((a) => a.type === 'set_cell_color' && a.studentId === '1');
  assert.ok(updatedAction && updatedAction.type === 'set_cell_color');
  assert.equal(updatedAction.newColor, 'amber');

  // Reverting color to baseline ('sky') removes the no-op action
  const reverted = updateCellColorInActions(updated, coloredQuizzes, row1, col1, 'sky');
  assert.equal(reverted.length, 2);

  // Clearing baseline color ('sky' -> null) creates a clear action
  const cleared = updateCellColorInActions(reverted, coloredQuizzes, row1, col1, null);
  assert.equal(cleared.length, 3);
  const clearAction = cleared.find((a) => a.type === 'set_cell_color' && a.studentId === '1');
  assert.ok(clearAction && clearAction.type === 'set_cell_color');
  assert.equal(clearAction.oldColor, 'sky');
  assert.equal(clearAction.newColor, null);
});

