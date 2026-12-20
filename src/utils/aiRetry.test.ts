import assert from 'node:assert/strict';
import test from 'node:test';
import { retryUntilSameErrorLimit } from './aiRetry.ts';

test('retryUntilSameErrorLimit succeeds silently after transient errors', async () => {
  let calls = 0;
  const retried: Array<{ attempt: number; msg: string; count: number }> = [];

  const result = await retryUntilSameErrorLimit(
    async () => {
      calls += 1;
      if (calls < 3) {
        throw new Error('上游繁忙，请重试');
      }
      return 'ok';
    },
    {
      sameErrorLimit: 3,
      retryDelayMs: 0,
      sleep: async () => {},
      onRetry: (attempt, msg, count) => retried.push({ attempt, msg, count }),
    },
  );

  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(retried, [
    { attempt: 1, msg: '上游繁忙，请重试', count: 1 },
    { attempt: 2, msg: '上游繁忙，请重试', count: 2 },
  ]);
});

test('retryUntilSameErrorLimit throws only after 3 consecutive identical errors', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      retryUntilSameErrorLimit(
        async () => {
          calls += 1;
          throw new Error('  JSON   解析失败  ');
        },
        { sameErrorLimit: 3, retryDelayMs: 0, sleep: async () => {} },
      ),
    /JSON\s+解析失败/,
  );
  assert.equal(calls, 3);
});

test('retryUntilSameErrorLimit resets streak when a different error occurs', async () => {
  const errors = ['错误 A', '错误 A', '错误 B', '错误 B', '错误 A', '错误 A', '错误 A'];
  let calls = 0;

  await assert.rejects(
    () =>
      retryUntilSameErrorLimit(
        async () => {
          const msg = errors[calls++];
          throw new Error(msg);
        },
        { sameErrorLimit: 3, maxTotalAttempts: 10, retryDelayMs: 0, sleep: async () => {} },
      ),
    /错误 A/,
  );
  assert.equal(calls, 7);
});

test('retryUntilSameErrorLimit aborts immediately when shouldRetry returns false', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      retryUntilSameErrorLimit(
        async () => {
          calls += 1;
          throw new Error('未授权');
        },
        {
          sameErrorLimit: 3,
          shouldRetry: () => false,
        },
      ),
    /未授权/,
  );
  assert.equal(calls, 1);
});
