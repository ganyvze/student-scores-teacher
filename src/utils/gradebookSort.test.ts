import test from 'node:test';
import assert from 'node:assert/strict';
import type { Quiz, Student } from '../types/gradebook';
import {
  buildIndexedStudents,
  nextGradebookSortState,
  sortIndexedStudents,
} from './gradebookSort';

function makeFixtures(): { students: Student[]; quizzes: Quiz[] } {
  const now = 1_700_000_000_000;
  const students: Student[] = [
    { id: 's1', ownerId: 't', name: '张三', isSample: false, createdAtMs: now + 1, updatedAtMs: now + 1 },
    { id: 's2', ownerId: 't', name: '李四', isSample: false, createdAtMs: now + 2, updatedAtMs: now + 2 },
    { id: 's3', ownerId: 't', name: '王五', isSample: false, createdAtMs: now + 3, updatedAtMs: now + 3 },
  ];
  const quizzes: Quiz[] = [
    {
      id: 'q1',
      ownerId: 't',
      title: '测验一',
      date: '2026-10-01',
      maxScore: 100,
      scores: { s1: 80, s3: 95 }, // s2 absent
      isSample: false,
      createdAtMs: now + 10,
      updatedAtMs: now + 10,
    },
    {
      id: 'q2',
      ownerId: 't',
      title: '测验二',
      date: '2026-10-08',
      maxScore: 100,
      scores: { s1: 90, s2: 88, s3: 85 },
      isSample: false,
      createdAtMs: now + 20,
      updatedAtMs: now + 20,
    },
  ];
  return { students, quizzes };
}

test('buildIndexedStudents assigns zero-padded 01..09 and unpadded 10+ student numbers', () => {
  const list: Student[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `s_${idx + 1}`,
    ownerId: 't',
    name: `学生${idx + 1}`,
    isSample: false,
    createdAtMs: idx,
    updatedAtMs: idx,
  }));

  const indexed = buildIndexedStudents(list);
  assert.equal(indexed[0].studentNoLabel, '01');
  assert.equal(indexed[3].studentNoLabel, '04');
  assert.equal(indexed[4].studentNoLabel, '05');
  assert.equal(indexed[8].studentNoLabel, '09');
  assert.equal(indexed[9].studentNoLabel, '10');
  assert.equal(indexed[11].studentNoLabel, '12');
});

test('nextGradebookSortState cycles desc -> asc -> null and resets to desc on column switch', () => {
  const s1 = nextGradebookSortState(null, { kind: 'average' });
  assert.deepEqual(s1, { key: { kind: 'average' }, direction: 'desc' });

  const s2 = nextGradebookSortState(s1, { kind: 'average' });
  assert.deepEqual(s2, { key: { kind: 'average' }, direction: 'asc' });

  const s3 = nextGradebookSortState(s2, { kind: 'average' });
  assert.equal(s3, null);

  // Switching column starts fresh at 'desc'
  const switched = nextGradebookSortState(s1, { kind: 'quiz', quizId: 'q1' });
  assert.deepEqual(switched, { key: { kind: 'quiz', quizId: 'q1' }, direction: 'desc' });
});

test('sortIndexedStudents sorts by student_no, student_name, quiz score, and historical average cleanly', () => {
  const { students, quizzes } = makeFixtures();
  const indexed = buildIndexedStudents(students);

  // Default (null) -> studentNo ascending
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, null).map((i) => i.studentNoLabel),
    ['01', '02', '03'],
  );

  // student_no desc -> 03, 02, 01
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, { key: { kind: 'student_no' }, direction: 'desc' }).map(
      (i) => i.studentNoLabel,
    ),
    ['03', '02', '01'],
  );

  // Quiz q1 desc (s3=95, s1=80, s2=absent) -> s3, s1, s2
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, {
      key: { kind: 'quiz', quizId: 'q1' },
      direction: 'desc',
    }).map((i) => i.student.id),
    ['s3', 's1', 's2'],
  );

  // Quiz q1 asc (s1=80, s3=95, s2=absent stays last) -> s1, s3, s2
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, {
      key: { kind: 'quiz', quizId: 'q1' },
      direction: 'asc',
    }).map((i) => i.student.id),
    ['s1', 's3', 's2'],
  );

  // Average: s1=85, s2=88, s3=90 -> desc: s3, s2, s1; asc: s1, s2, s3
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, { key: { kind: 'average' }, direction: 'desc' }).map(
      (i) => i.student.id,
    ),
    ['s3', 's2', 's1'],
  );
  assert.deepEqual(
    sortIndexedStudents(indexed, quizzes, { key: { kind: 'average' }, direction: 'asc' }).map(
      (i) => i.student.id,
    ),
    ['s1', 's2', 's3'],
  );

  // Name desc vs asc reverses order
  const nameAsc = sortIndexedStudents(indexed, quizzes, {
    key: { kind: 'student_name' },
    direction: 'asc',
  }).map((i) => i.student.id);
  const nameDesc = sortIndexedStudents(indexed, quizzes, {
    key: { kind: 'student_name' },
    direction: 'desc',
  }).map((i) => i.student.id);
  assert.deepEqual(nameDesc, [...nameAsc].reverse());
});
