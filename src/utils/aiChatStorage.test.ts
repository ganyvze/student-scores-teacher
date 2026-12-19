import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiChatMessage } from '../types/gradebook';
import { deleteTurnFromMessages, groupMessagesIntoTurns } from './aiChatStorage';

test('groupMessagesIntoTurns pairs user and assistant messages and keeps unpaired messages as turns', () => {
  const messages: AiChatMessage[] = [
    { id: 'u1', role: 'user', text: 'first', createdAtMs: 1 },
    { id: 'a1', role: 'assistant', text: 'reply 1', createdAtMs: 2 },
    { id: 'u2', role: 'user', text: 'second', createdAtMs: 3 },
    { id: 'u3', role: 'user', text: 'third', createdAtMs: 4 },
    { id: 'a3', role: 'assistant', text: 'reply 3', createdAtMs: 5 },
    { id: 'a4', role: 'assistant', text: 'orphan reply', createdAtMs: 6 },
  ];

  const turns = groupMessagesIntoTurns(messages);
  assert.equal(turns.length, 4);
  assert.deepEqual(turns[0].messageIds, ['u1', 'a1']);
  assert.deepEqual(turns[1].messageIds, ['u2']);
  assert.deepEqual(turns[2].messageIds, ['u3', 'a3']);
  assert.deepEqual(turns[3].messageIds, ['a4']);
});

test('deleteTurnFromMessages removes only the selected turn messages', () => {
  const messages: AiChatMessage[] = [
    { id: 'u1', role: 'user', text: 'first', createdAtMs: 1 },
    { id: 'a1', role: 'assistant', text: 'reply 1', createdAtMs: 2 },
    { id: 'u2', role: 'user', text: 'second', createdAtMs: 3 },
    { id: 'a2', role: 'assistant', text: 'reply 2', createdAtMs: 4 },
  ];

  const remaining = deleteTurnFromMessages(messages, ['u1', 'a1']);
  assert.deepEqual(
    remaining.map((m) => m.id),
    ['u2', 'a2'],
  );
});
