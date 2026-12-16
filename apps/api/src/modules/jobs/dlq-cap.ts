import type { Logger } from '@nestjs/common';
import type Redis from 'ioredis';

export interface DlqCapOptions {
  stream: string;
  maxlen: number;
  alertAt: number;
}

export type DlqCapacityLevel = 'ok' | 'near' | 'reached';

type DlqAddClient = Pick<Redis, 'xadd'>;
type DlqLengthClient = Pick<Redis, 'xlen'>;

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

/**
 * Writes one DLQ entry with an approximate MAXLEN cap so a poison-message
 * flood can never grow Redis without bound. Approximate trimming is O(1) per
 * XADD and may keep a few entries beyond the cap (one macro node).
 */
export async function addToDlq(
  client: DlqAddClient,
  options: Pick<DlqCapOptions, 'stream' | 'maxlen'>,
  payload: string,
): Promise<void> {
  await client.xadd(
    options.stream,
    'MAXLEN',
    '~',
    options.maxlen,
    '*',
    'payload',
    payload,
  );
}

export function dlqCapacityLevel(
  length: number,
  maxlen: number,
  alertAt: number,
): DlqCapacityLevel {
  if (length >= maxlen) {
    return 'reached';
  }

  return length >= alertAt ? 'near' : 'ok';
}

/**
 * Logs a warning when the DLQ is near its cap and an error once the cap is
 * reached (the oldest entries are then being dropped).
 */
export function logDlqCapacity(
  level: DlqCapacityLevel,
  options: Pick<DlqCapOptions, 'stream' | 'maxlen'>,
  logger: Pick<Logger, 'warn' | 'error'>,
  length: number,
): void {
  if (level === 'reached') {
    logger.error(
      `dlq_capacity_reached stream=${options.stream} length=${length} maxlen=${options.maxlen}`,
    );
  } else if (level === 'near') {
    logger.warn(
      `dlq_near_capacity stream=${options.stream} length=${length} maxlen=${options.maxlen}`,
    );
  }
}

/**
 * Inspects the DLQ length and logs near/full capacity. Advisory only: a
 * failed XLEN is logged and never fails the DLQ write or an ACK.
 */
export async function alertIfDlqNearCapacity(
  client: DlqLengthClient,
  options: Pick<DlqCapOptions, 'stream' | 'maxlen' | 'alertAt'>,
  logger: Pick<Logger, 'warn' | 'error'>,
): Promise<void> {
  let length: number;

  try {
    length = await client.xlen(options.stream);
  } catch (error) {
    logger.warn(
      `dlq_length_check_failed stream=${options.stream} errorName=${errorName(
        error,
      )}`,
    );
    return;
  }

  logDlqCapacity(
    dlqCapacityLevel(length, options.maxlen, options.alertAt),
    options,
    logger,
    length,
  );
}
