type BackoffOptions = {
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
};

const DEFAULT_BASE_DELAY_MS = 1000;

const DEFAULT_MAX_DELAY_MS = 30000;

const MAX_TIMER_DELAY_MS = 2147483647;

export function calculateBackoffDelay(
  retryIndex: number,
  options: BackoffOptions = {}
): number {
  const {
    baseDelayMs = DEFAULT_BASE_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    random = Math.random,
  } = options;

  // 1. Validate retry index.

  if (
    !Number.isSafeInteger(retryIndex) ||
    retryIndex < 0
  ) {
    throw new Error(
      "Retry index must be a non-negative safe integer"
    );
  }

  // 2. Validate initial delay.

  if (
    !Number.isSafeInteger(baseDelayMs) ||
    baseDelayMs <= 0
  ) {
    throw new Error(
      "Base delay must be a positive safe integer"
    );
  }

  // 3. Validate maximum delay.

  if (
    !Number.isSafeInteger(maxDelayMs) ||
    maxDelayMs < baseDelayMs ||
    maxDelayMs > MAX_TIMER_DELAY_MS
  ) {
    throw new Error("Invalid maximum delay");
  }

  // 4. Calculate exponential delay.

  const exponentialDelay = Math.min(
    baseDelayMs * 2 ** retryIndex,
    maxDelayMs
  );

  // 5. Generate and validate randomness.

  const randomValue = random();

  if (
    !Number.isFinite(randomValue) ||
    randomValue < 0 ||
    randomValue >= 1
  ) {
    throw new Error(
      "Random value must be between 0 and 1 (exclusive)"
    );
  }

  // 6. Apply equal jitter.

  const minimumDelay = exponentialDelay / 2;

  return Math.ceil(
    minimumDelay + minimumDelay * randomValue
  );
}