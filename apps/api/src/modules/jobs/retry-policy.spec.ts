import { computeRetryDelayMs, shouldScheduleRetry } from './retry-policy';

describe('shouldScheduleRetry', () => {
  const enabled = {
    enabled: true,
    retryable: true,
    attempt: 0,
    maxAttempts: 3,
  };

  it('schedules a retry while an attempt budget remains', () => {
    expect(shouldScheduleRetry(enabled)).toBe(true);
    expect(shouldScheduleRetry({ ...enabled, attempt: 1 })).toBe(true);
  });

  it('stops at the attempt budget', () => {
    expect(shouldScheduleRetry({ ...enabled, attempt: 2 })).toBe(false);
    expect(shouldScheduleRetry({ ...enabled, attempt: 9 })).toBe(false);
  });

  it('never schedules when retry is disabled', () => {
    expect(shouldScheduleRetry({ ...enabled, enabled: false })).toBe(false);
  });

  it('never schedules a non-retryable error', () => {
    expect(shouldScheduleRetry({ ...enabled, retryable: false })).toBe(false);
  });

  it('treats a single-attempt budget as final', () => {
    expect(
      shouldScheduleRetry({ ...enabled, maxAttempts: 1, attempt: 0 }),
    ).toBe(false);
  });
});

describe('computeRetryDelayMs', () => {
  it('uses exponential backoff from the current attempt', () => {
    expect(computeRetryDelayMs(0, 5, 300)).toBe(5_000);
    expect(computeRetryDelayMs(1, 5, 300)).toBe(10_000);
    expect(computeRetryDelayMs(2, 5, 300)).toBe(20_000);
  });

  it('caps the delay at the configured maximum', () => {
    expect(computeRetryDelayMs(5, 5, 30)).toBe(30_000);
    expect(computeRetryDelayMs(20, 5, 300)).toBe(300_000);
  });

  it('supports a base delay equal to the maximum', () => {
    expect(computeRetryDelayMs(0, 60, 60)).toBe(60_000);
    expect(computeRetryDelayMs(3, 60, 60)).toBe(60_000);
  });
});
