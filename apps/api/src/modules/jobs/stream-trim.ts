import type { Logger } from '@nestjs/common';
import type Redis from 'ioredis';

const MAX_SEQUENCE = 18_446_744_073_709_551_615n;
const STREAM_TRIM_WARNING = 'stream_trim_failed';

export interface StreamId {
  milliseconds: bigint;
  sequence: bigint;
}

export interface StreamTrimOptions {
  stream: string;
  group: string;
  enabled: boolean;
  every: number;
}

type StreamTrimClient = Pick<Redis, 'xpending' | 'xinfo' | 'xtrim'>;

export function parseStreamId(value: string): StreamId | null {
  const match = /^(\d+)-(\d+)$/.exec(value);

  if (!match) {
    return null;
  }

  return {
    milliseconds: BigInt(match[1]),
    sequence: BigInt(match[2]),
  };
}

/**
 * Returns -1, 0 or 1 for valid stream IDs and null when either ID is malformed.
 * Numeric comparison is required because `10-0` sorts before `9-0` as text.
 */
export function compareStreamIds(left: string, right: string): number | null {
  const first = parseStreamId(left);
  const second = parseStreamId(right);

  if (!first || !second) {
    return null;
  }

  if (first.milliseconds !== second.milliseconds) {
    return first.milliseconds < second.milliseconds ? -1 : 1;
  }

  if (first.sequence !== second.sequence) {
    return first.sequence < second.sequence ? -1 : 1;
  }

  return 0;
}

/** Smallest ID strictly greater than the given ID, used as XTRIM MINID. */
export function nextStreamId(value: string): string | null {
  const parsed = parseStreamId(value);

  if (!parsed) {
    return null;
  }

  if (parsed.sequence < MAX_SEQUENCE) {
    return `${parsed.milliseconds}-${parsed.sequence + 1n}`;
  }

  return `${parsed.milliseconds + 1n}-0`;
}

export function readPendingCount(response: unknown): number | null {
  if (!Array.isArray(response) || response.length === 0) {
    return null;
  }

  const raw = response[0];
  const count =
    typeof raw === 'number'
      ? raw
      : typeof raw === 'string' && raw.trim().length > 0
        ? Number(raw)
        : Number.NaN;

  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

/**
 * Parses the flat field/value arrays returned by XINFO GROUPS. Only the
 * configured group's last-delivered-id is returned.
 */
export function findGroupLastDeliveredId(
  groups: unknown,
  groupName: string,
): string | null {
  if (!Array.isArray(groups)) {
    return null;
  }

  for (const group of groups) {
    if (!Array.isArray(group)) {
      continue;
    }

    let name: string | undefined;
    let lastDeliveredId: string | undefined;

    for (let index = 0; index + 1 < group.length; index += 2) {
      const field = String(group[index]);
      const value = group[index + 1];

      if (field === 'name' && typeof value === 'string') {
        name = value;
      }

      if (field === 'last-delivered-id' && typeof value === 'string') {
        lastDeliveredId = value;
      }
    }

    if (name === groupName && lastDeliveredId) {
      return lastDeliveredId;
    }
  }

  return null;
}

/**
 * Trims the result stream only when it is provably safe: the consumer group
 * has no pending entries, and the ACKed entry is the newest entry delivered to
 * the group. Any inspection or trim error is swallowed so an ACK is never
 * turned into a processing failure.
 */
export class ResultsStreamTrimmer {
  private ackedSinceLastCheck = 0;

  constructor(
    private readonly getClient: () => StreamTrimClient,
    private readonly options: StreamTrimOptions,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  async recordAck(ackedId: string): Promise<void> {
    if (!this.options.enabled) {
      return;
    }

    this.ackedSinceLastCheck += 1;

    if (this.ackedSinceLastCheck < this.options.every) {
      return;
    }

    this.ackedSinceLastCheck = 0;

    try {
      await this.trimIfSafe(ackedId);
    } catch {
      this.logger.warn(STREAM_TRIM_WARNING);
    }
  }

  private async trimIfSafe(ackedId: string): Promise<void> {
    const client = this.getClient();
    const pending = await client.xpending(
      this.options.stream,
      this.options.group,
    );
    const pendingCount = readPendingCount(pending);

    // Unknown pending state is treated as unsafe.
    if (pendingCount === null || pendingCount > 0) {
      return;
    }

    const groups = await client.xinfo('GROUPS', this.options.stream);
    const lastDeliveredId = findGroupLastDeliveredId(
      groups,
      this.options.group,
    );

    if (lastDeliveredId === null) {
      return;
    }

    const comparison = compareStreamIds(ackedId, lastDeliveredId);

    // Only trim when this ACK covers the newest delivered entry. An older ACK
    // can hide a newer entry that another consumer has not ACKed yet.
    if (comparison === null || comparison < 0) {
      return;
    }

    const trimBefore = nextStreamId(ackedId);

    if (trimBefore === null) {
      return;
    }

    await client.xtrim(this.options.stream, 'MINID', trimBefore);
  }
}
