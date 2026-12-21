import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiChatMessage } from '../types/gradebook';
import {
  AI_CHAT_STORAGE_KEY,
  appendNewTopicDivider,
  canStartNewTopic,
  deleteTurnFromMessages,
  extractAiContextHistory,
  formatAiMessageTime,
  getAiChatStorageKey,
  groupMessagesIntoTurns,
} from './aiChatStorage';

test('groupMessagesIntoTurns pairs user and assistant messages and keeps topic dividers standalone', () => {
  const messages: AiChatMessage[] = [
    { id: 'u1', role: 'user', text: 'first', createdAtMs: 1 },
    { id: 'a1', role: 'assistant', text: 'reply 1', createdAtMs: 2 },
    { id: 't1', role: 'assistant', kind: 'topic_divider', text: '已开启新话题', createdAtMs: 3 },
    { id: 'u2', role: 'user', text: 'second', createdAtMs: 4 },
    { id: 'u3', role: 'user', text: 'third', createdAtMs: 5 },
    { id: 'a3', role: 'assistant', text: 'reply 3', createdAtMs: 6 },
    { id: 'a4', role: 'assistant', text: 'orphan reply', createdAtMs: 7 },
  ];

  const turns = groupMessagesIntoTurns(messages);
  assert.equal(turns.length, 5);
  assert.deepEqual(turns[0].messageIds, ['u1', 'a1']);
  assert.equal(turns[1].isTopicDivider, true);
  assert.deepEqual(turns[1].messageIds, ['t1']);
  assert.deepEqual(turns[2].messageIds, ['u2']);
  assert.deepEqual(turns[3].messageIds, ['u3', 'a3']);
  assert.deepEqual(turns[4].messageIds, ['a4']);
});

test('deleteTurnFromMessages removes selected turn and strips leading or duplicate dividers', () => {
  const messages: AiChatMessage[] = [
    { id: 'u1', role: 'user', text: 'first', createdAtMs: 1 },
    { id: 'a1', role: 'assistant', text: 'reply 1', createdAtMs: 2 },
    { id: 't1', role: 'assistant', kind: 'topic_divider', text: '已开启新话题', createdAtMs: 3 },
    { id: 'u2', role: 'user', text: 'second', createdAtMs: 4 },
    { id: 'a2', role: 'assistant', text: 'reply 2', createdAtMs: 5 },
  ];

  // Deleting the only turn before a divider drops the now-leading divider cleanly
  const remaining = deleteTurnFromMessages(messages, ['u1', 'a1']);
  assert.deepEqual(
    remaining.map((m) => m.id),
    ['u2', 'a2'],
  );
});

test('appendNewTopicDivider inserts a divider only when active topic has messages', () => {
  assert.equal(canStartNewTopic([]), false);

  const initial: AiChatMessage[] = [
    { id: 'u1', role: 'user', text: 'hello', createdAtMs: 10 },
    { id: 'a1', role: 'assistant', text: 'hi', createdAtMs: 20 },
  ];
  assert.equal(canStartNewTopic(initial), true);

  const withDivider = appendNewTopicDivider(initial, 30);
  assert.equal(withDivider.length, 3);
  assert.equal(withDivider[2].kind, 'topic_divider');
  assert.equal(canStartNewTopic(withDivider), false);

  // Calling again right away does not stack duplicate dividers
  assert.equal(appendNewTopicDivider(withDivider, 40).length, 3);
});

test('extractAiContextHistory slices after last topic divider, skips errors, and summarizes proposal status', () => {
  const messages: AiChatMessage[] = [
    { id: 'u0', role: 'user', text: '旧话题问题', createdAtMs: 1 },
    { id: 'a0', role: 'assistant', text: '旧话题回答', createdAtMs: 2 },
    { id: 't1', role: 'assistant', kind: 'topic_divider', text: '已开启新话题', createdAtMs: 3 },
    { id: 'u1', role: 'user', text: '把林思雨第1次测验改成95', createdAtMs: 4 },
    {
      id: 'a1',
      role: 'assistant',
      text: '已生成改分提案。',
      proposalStatus: 'applied',
      actions: [
        {
          type: 'upsert_score',
          studentId: '1',
          quizId: '10',
          studentName: '林思雨',
          quizTitle: '第1次测验',
          oldScore: 85,
          newScore: 95,
        },
      ],
      createdAtMs: 5,
    },
    { id: 'u_err', role: 'user', text: '失败的请求', createdAtMs: 6 },
    { id: 'a_err', role: 'assistant', text: '', error: '网络异常', createdAtMs: 7 },
    {
      id: 'u2',
      role: 'user',
      text: '再查一下平均分',
      images: [{ id: 'img1', name: 'sheet.png', dataUrl: 'data:image/png;base64,AAA' }],
      createdAtMs: 8,
    },
    { id: 'a2', role: 'assistant', text: '当前平均分是 90 分。', createdAtMs: 9 },
  ];

  const history = extractAiContextHistory(messages);
  assert.equal(history.length, 4);
  assert.equal(history[0].role, 'user');
  assert.equal(history[0].content, '把林思雨第1次测验改成95');
  assert.equal(history[1].role, 'assistant');
  assert.match(history[1].content, /已确认应用/);
  assert.match(history[1].content, /林思雨/);
  assert.equal(history[2].role, 'user');
  assert.match(history[2].content, /^\[附带 1 张图片\]/);
  assert.equal(history[3].role, 'assistant');
  assert.equal(history[3].content, '当前平均分是 90 分。');

  // After starting a new topic, context history becomes empty
  const reset = appendNewTopicDivider(messages, 10);
  assert.deepEqual(extractAiContextHistory(reset), []);
});

test('formatAiMessageTime formats same-day, same-year, and cross-year timestamps cleanly', () => {
  const now = new Date(2026, 9, 15, 16, 45).getTime(); // 2026-10-15 16:45
  const sameDay = new Date(2026, 9, 15, 9, 5).getTime();
  const sameYear = new Date(2026, 8, 2, 14, 8).getTime();
  const prevYear = new Date(2025, 11, 31, 23, 59).getTime();

  assert.equal(formatAiMessageTime(sameDay, now), '09:05');
  assert.equal(formatAiMessageTime(sameYear, now), '9/2 14:08');
  assert.equal(formatAiMessageTime(prevYear, now), '2025/12/31 23:59');
});

test('getAiChatStorageKey isolates AI conversation storage per classId', () => {
  assert.equal(getAiChatStorageKey('1'), `${AI_CHAT_STORAGE_KEY}_1`);
  assert.equal(getAiChatStorageKey(' 2 '), `${AI_CHAT_STORAGE_KEY}_2`);
  assert.notEqual(getAiChatStorageKey('1'), getAiChatStorageKey('2'));
  assert.equal(getAiChatStorageKey(''), AI_CHAT_STORAGE_KEY);
});

