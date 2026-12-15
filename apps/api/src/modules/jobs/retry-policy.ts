export interface RetryDecisionInput {
  enabled: boolean;
  retryable: boolean;
  attempt: number;
  maxAttempts: number;
}

export function shouldScheduleRetry(input: RetryDecisionInput): boolean {
  return (
    input.enabled && input.retryable && input.attempt + 1 < input.maxAttempts
  );
}

export function computeRetryDelayMs(
  currentAttempt: number,
  baseSeconds: number,
  maxSeconds: number,
): number {
  const nextAttempt = currentAttempt + 1;
  const seconds = Math.min(baseSeconds * 2 ** (nextAttempt - 1), maxSeconds);
  return seconds * 1000;
}
