import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quiz, Student } from '../types/gradebook';
import {
  applyCellColorPatch,
  applyCellScorePatch,
  applyDeleteQuizPatch,
  applyDeleteStudentPatch,
  applyRenameStudentPatch,
  applyUpdateQuizPatch,
  createKeyedSerialQueue,
  mergeRestoredStudentsCredentials,
} from './optimisticSync';

const baseStudents: Student[] = [
  {
    id: '1',
    classId: 'c1',
    ownerId: 'u',
    name: '林思雨',
    isSample: false,
    hasParentCode: true,
    hasQrToken: true,
    parentEnabled: false,
    codeVersion: 3,
    isParentLocked: false,
    createdAtMs: 100,
    updatedAtMs: 100,
  },
  {
    id: '2',
    classId: 'c2',
    ownerId: 'u',
    name: '张子涵',
    isSample: false,
    createdAtMs: 101,
    updatedAtMs: 101,
  },
];

const baseQuizzes: Quiz[] = [
  {
    id: '10',
    classId: 'c1',
    ownerId: 'u',
    title: '第1次小测',
    date: '2026-10-01',
    maxScore: 100,
    scores: { '1': 88 },
    cellColors: { '1': 'sky' },
    isSample: false,
    createdAtMs: 100,
    updatedAtMs: 100,
  },
  {
    id: '20',
    classId: 'c2',
    ownerId: 'u',
    title: 'B班小测',
    date: '2026-10-01',
    maxScore: 100,
    scores: { '2': 75 },
    isSample: false,
    createdAtMs: 101,
    updatedAtMs: 101,
  },
];

test('applyCellScorePatch updates and clears scores only within target class', () => {
  const updated = applyCellScorePatch(baseQuizzes, 'c1', '10', '1', 96, 500);
  assert.equal(updated[0].scores['1'], 96);
  assert.equal(updated[0].updatedAtMs, 500);
  assert.equal(updated[1].scores['2'], 75);
  assert.equal(baseQuizzes[0].scores['1'], 88); // immutable

  const cleared = applyCellScorePatch(updated, 'c1', '10', '1', null, 600);
  assert.equal('1' in cleared[0].scores, false);

  // Wrong class must leave quiz untouched
  const ignored = applyCellScorePatch(baseQuizzes, 'c2', '10', '1', 50, 700);
  assert.equal(ignored[0].scores['1'], 88);

  // Cloud mode quizzes without classId still match targetClassId
  const cloudQuiz: Quiz = { ...baseQuizzes[0], classId: undefined };
  const cloudPatched = applyCellScorePatch([cloudQuiz], 'c1', '10', '1', 99, 800);
  assert.equal(cloudPatched[0].scores['1'], 99);
});

test('applyCellColorPatch sets and removes cellColors cleanly without leaving empty objects', () => {
  const recolored = applyCellColorPatch(baseQuizzes, 'c1', '10', '1', 'rose', 500);
  assert.equal(recolored[0].cellColors?.['1'], 'rose');
  assert.equal(baseQuizzes[0].cellColors?.['1'], 'sky');

  const cleared = applyCellColorPatch(recolored, 'c1', '10', '1', null, 600);
  assert.equal(cleared[0].cellColors, undefined);
});

test('student and quiz optimistic patches isolate classes and preserve immutability', () => {
  const renamed = applyRenameStudentPatch(baseStudents, 'c1', '1', '林雨', 500);
  assert.equal(renamed[0].name, '林雨');
  assert.equal(renamed[1].name, '张子涵');

  const deleted = applyDeleteStudentPatch(baseStudents, baseQuizzes, 'c1', '1');
  assert.equal(deleted.students.length, 1);
  assert.equal(deleted.students[0].id, '2');
  assert.equal('1' in deleted.quizzes[0].scores, false);
  assert.equal(deleted.quizzes[0].cellColors, undefined);
  assert.equal(deleted.quizzes[1].scores['2'], 75);

  const quizUpdated = applyUpdateQuizPatch(
    baseQuizzes,
    'c1',
    { quizId: '10', title: '单元小测', date: '2026-10-02', maxScore: 120, scores: { '1': 110 } },
    500,
  );
  assert.equal(quizUpdated[0].title, '单元小测');
  assert.equal(quizUpdated[0].maxScore, 120);
  assert.equal(quizUpdated[0].scores['1'], 110);
  assert.equal(quizUpdated[0].cellColors?.['1'], 'sky');

  const quizDeleted = applyDeleteQuizPatch(baseQuizzes, 'c1', '10');
  assert.deepEqual(
    quizDeleted.map((q) => q.id),
    ['20'],
  );
});

test('mergeRestoredStudentsCredentials retains live parent credentials during optimistic undo', () => {
  const snapshotStudent: Student = {
    ...baseStudents[0],
    hasParentCode: false,
    hasQrToken: false,
    parentEnabled: true,
    codeVersion: 1,
    isParentLocked: true,
  };
  const merged = mergeRestoredStudentsCredentials([snapshotStudent], baseStudents);
  assert.equal(merged[0].hasParentCode, true);
  assert.equal(merged[0].hasQrToken, true);
  assert.equal(merged[0].parentEnabled, false);
  assert.equal(merged[0].codeVersion, 3);
  assert.equal(merged[0].isParentLocked, false);
});

test('createKeyedSerialQueue executes tasks for the same key strictly in order even after failures', async () => {
  const queue = createKeyedSerialQueue();
  const order: string[] = [];

  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });

  const p1 = queue.enqueue('cell:10:1', async () => {
    order.push('start-1');
    await firstGate;
    order.push('fail-1');
    throw new Error('network error');
  });
  const p2 = queue.enqueue('cell:10:1', async () => {
    order.push('start-2');
    order.push('done-2');
  });
  const pOther = queue.enqueue('cell:10:2', async () => {
    order.push('other-key');
  });

  assert.equal(queue.isPending('cell:10:1'), true);
  releaseFirst();
  await Promise.allSettled([p1, p2, pOther]);
  assert.equal(queue.isPending('cell:10:1'), false);
  assert.deepEqual(order.filter((x) => x !== 'other-key'), [
    'start-1',
    'fail-1',
    'start-2',
    'done-2',
  ]);
  assert.ok(order.includes('other-key'));
});
