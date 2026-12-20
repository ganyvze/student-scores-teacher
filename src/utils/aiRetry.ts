export interface RetryOptions {
  /** Stop and throw once the exact same normalized error occurs this many times in a row. */
  sameErrorLimit?: number;
  /** Safety cap on total attempts when errors keep alternating randomly. */
  maxTotalAttempts?: number;
  /** Delay between silent retries in milliseconds. */
  retryDelayMs?: number;
  /** Return false to abort retrying immediately (e.g. 401 session expired or user abort). */
  shouldRetry?: (error: unknown) => boolean;
  /** Optional hook invoked before each silent retry. */
  onRetry?: (attempt: number, errorMessage: string, sameErrorCount: number) => void;
  /** Injectable sleep function for deterministic unit testing. */
  sleep?: (ms: number) => Promise<void>;
}

export function normalizeErrorMessage(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '请求失败，请稍后重试';
  return raw.replace(/\s+/g, ' ').trim() || '请求失败，请稍后重试';
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function retryUntilSameErrorLimit<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const sameErrorLimit = Math.max(1, Math.floor(options.sameErrorLimit ?? 3));
  const maxTotalAttempts = Math.max(sameErrorLimit, Math.floor(options.maxTotalAttempts ?? 9));
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 600);
  const shouldRetry = options.shouldRetry;
  const onRetry = options.onRetry;
  const sleep = options.sleep ?? defaultSleep;

  let lastErrorMsg: string | null = null;
  let sameErrorCount = 0;

  for (let attempt = 1; attempt <= maxTotalAttempts; attempt++) {
    try {
      return await operation(attempt);
    } catch (err) {
      if (shouldRetry && !shouldRetry(err)) {
        throw err;
      }

      const normalized = normalizeErrorMessage(err);
      if (normalized === lastErrorMsg) {
        sameErrorCount += 1;
      } else {
        lastErrorMsg = normalized;
        sameErrorCount = 1;
      }

      if (sameErrorCount >= sameErrorLimit || attempt >= maxTotalAttempts) {
        throw err;
      }

      onRetry?.(attempt, normalized, sameErrorCount);
      if (retryDelayMs > 0) {
        await sleep(retryDelayMs);
      }
    }
  }

  throw new Error(lastErrorMsg ?? '请求失败，请稍后重试');
}
