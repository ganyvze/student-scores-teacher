import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isNearScrollBottom,
  shouldInterruptAutoScrollOnUserScroll,
  shouldInterruptAutoScrollOnWheel,
} from './aiAutoScroll';

test('shouldInterruptAutoScrollOnWheel interrupts on upward mouse wheel scroll only', () => {
  assert.equal(shouldInterruptAutoScrollOnWheel(-120), true);
  assert.equal(shouldInterruptAutoScrollOnWheel(-0.5), true);
  assert.equal(shouldInterruptAutoScrollOnWheel(0), false);
  assert.equal(shouldInterruptAutoScrollOnWheel(120), false);
  assert.equal(shouldInterruptAutoScrollOnWheel(Number.NaN), false);
});

test('isNearScrollBottom detects bottom position within threshold', () => {
  assert.equal(
    isNearScrollBottom({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 }),
    true,
  );
  assert.equal(
    isNearScrollBottom({ scrollTop: 585, scrollHeight: 1000, clientHeight: 400 }),
    true,
  );
  assert.equal(
    isNearScrollBottom({ scrollTop: 500, scrollHeight: 1000, clientHeight: 400 }),
    false,
  );
});

test('shouldInterruptAutoScrollOnUserScroll ignores programmatic and shrinking updates, catches upward scrollbar drag', () => {
  const atBottom = { scrollTop: 600, scrollHeight: 1000, clientHeight: 400 };
  const scrolledUp = { scrollTop: 500, scrollHeight: 1000, clientHeight: 400 };
  const shrunk = { scrollTop: 450, scrollHeight: 850, clientHeight: 400 };

  assert.equal(shouldInterruptAutoScrollOnUserScroll(atBottom, scrolledUp, true), false);
  assert.equal(shouldInterruptAutoScrollOnUserScroll(atBottom, shrunk, false), false);
  assert.equal(shouldInterruptAutoScrollOnUserScroll(atBottom, scrolledUp, false), true);
});
