import type Redis from 'ioredis';

const DLQ_SCHEMA_VERSION = 'dlq.v1';
const JOB_SCHEMA_VERSION = 'job.v1';
const STREAM_NAME_MAX_LENGTH = 128;
const REASON_MAX_LENGTH = 500;

export interface DlqEntry {
  schemaVersion: 'dlq.v1';
  sourceStream: string;
  sourceId: string;
  reason: string;
  originalPayload: unknown;
  failedAt: string;
}

export interface RawDlqEntry {
  entryId: string;
  payload: unknown;
}

export interface DlqReplayCandidate {
  entryId: string;
  sourceId: string;
  jobId: string;
  payload: string;
}

export interface DlqReplaySkipped {
  entryId: string;
  reason: string;
}

export interface DlqReplayPlan {
  replays: DlqReplayCandidate[];
  skipped: DlqReplaySkipped[];
}

export interface DlqReplayOptions {
  jobsStream: string;
  dlqStream: string;
  apply: boolean;
}

export interface DlqReplayResult {
  scanned: number;
  replayed: number;
  skipped: number;
  failed: number;
  skippedEntries: DlqReplaySkipped[];
  failedEntries: DlqReplaySkipped[];
}

type DlqReplayClient = Pick<Redis, 'xadd' | 'xdel'>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isBoundedString(value: unknown, maxLength: number): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function readField(fields: unknown[], name: string): unknown {
  for (let index = 0; index + 1 < fields.length; index += 2) {
    if (String(fields[index]) === name) {
      const value = fields[index + 1];

      if (Buffer.isBuffer(value)) {
        return value.toString('utf8');
      }

      return value;
    }
  }

  return undefined;
}

/** Parses one DLQ stream payload (the JSON string stored in the payload field). */
export function parseDlqEntry(raw: unknown): DlqEntry | null {
  let parsed: unknown = raw;

  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  if (!isRecord(parsed)) {
    return null;
  }

  if (parsed.schemaVersion !== DLQ_SCHEMA_VERSION) {
    return null;
  }

  if (
    !isBoundedString(parsed.sourceStream, STREAM_NAME_MAX_LENGTH) ||
    !isBoundedString(parsed.sourceId, STREAM_NAME_MAX_LENGTH) ||
    !isBoundedString(parsed.reason, REASON_MAX_LENGTH) ||
    typeof parsed.failedAt !== 'string' ||
    Number.isNaN(Date.parse(parsed.failedAt)) ||
    !('originalPayload' in parsed)
  ) {
    return null;
  }

  return {
    schemaVersion: DLQ_SCHEMA_VERSION,
    sourceStream: parsed.sourceStream,
    sourceId: parsed.sourceId,
    reason: parsed.reason,
    originalPayload: parsed.originalPayload,
    failedAt: parsed.failedAt,
  };
}

/** Normalizes an XRANGE response into id/payload pairs without logging data. */
export function parseDlqStreamEntries(response: unknown): RawDlqEntry[] {
  if (!Array.isArray(response)) {
    return [];
  }

  const entries: RawDlqEntry[] = [];

  for (const raw of response) {
    if (!Array.isArray(raw) || raw.length < 2) {
      continue;
    }

    const entryId = raw[0];
    const fields = raw[1];

    if (typeof entryId !== 'string' || !Array.isArray(fields)) {
      continue;
    }

    entries.push({ entryId, payload: readField(fields, 'payload') });
  }

  return entries;
}

function normalizeJobPayload(
  originalPayload: unknown,
): { payload: string; jobId: string } | null {
  let parsed: unknown;
  let payload: string;

  if (typeof originalPayload === 'string') {
    try {
      parsed = JSON.parse(originalPayload) as unknown;
    } catch {
      return null;
    }

    payload = originalPayload;
  } else if (isRecord(originalPayload)) {
    parsed = originalPayload;
    payload = JSON.stringify(originalPayload);
  } else {
    return null;
  }

  if (!isRecord(parsed) || parsed.schemaVersion !== JOB_SCHEMA_VERSION) {
    return null;
  }

  if (!isBoundedString(parsed.jobId, STREAM_NAME_MAX_LENGTH)) {
    return null;
  }

  return { payload, jobId: parsed.jobId };
}

/**
 * Decides which DLQ entries may be replayed to the jobs stream. Only complete
 * dlq.v1 entries that originated from the jobs stream and wrap a job.v1
 * payload are accepted; everything else is skipped with a safe reason.
 */
export function planDlqReplay(
  entries: RawDlqEntry[],
  jobsStream: string,
): DlqReplayPlan {
  const replays: DlqReplayCandidate[] = [];
  const skipped: DlqReplaySkipped[] = [];

  for (const entry of entries) {
    const dlqEntry = parseDlqEntry(entry.payload);

    if (!dlqEntry) {
      skipped.push({ entryId: entry.entryId, reason: 'invalid_entry' });
      continue;
    }

    if (dlqEntry.sourceStream !== jobsStream) {
      skipped.push({
        entryId: entry.entryId,
        reason: 'source_stream_mismatch',
      });
      continue;
    }

    const job = normalizeJobPayload(dlqEntry.originalPayload);

    if (!job) {
      skipped.push({
        entryId: entry.entryId,
        reason: 'invalid_job_payload',
      });
      continue;
    }

    replays.push({
      entryId: entry.entryId,
      sourceId: dlqEntry.sourceId,
      jobId: job.jobId,
      payload: job.payload,
    });
  }

  return { replays, skipped };
}

/**
 * Replays planned entries in order. XDEL only runs after a successful XADD, so
 * a failed requeue keeps the DLQ entry. A crash between the two operations can
 * produce a duplicate job message; the worker is idempotent by jobId.
 */
export async function applyDlqReplay(
  redis: DlqReplayClient,
  entries: RawDlqEntry[],
  options: DlqReplayOptions,
): Promise<DlqReplayResult> {
  const plan = planDlqReplay(entries, options.jobsStream);
  const result: DlqReplayResult = {
    scanned: entries.length,
    replayed: 0,
    skipped: plan.skipped.length,
    failed: 0,
    skippedEntries: plan.skipped,
    failedEntries: [],
  };

  if (!options.apply) {
    return result;
  }

  for (const replay of plan.replays) {
    try {
      const added = await redis.xadd(
        options.jobsStream,
        '*',
        'payload',
        replay.payload,
      );

      if (added === null) {
        result.failed += 1;
        result.failedEntries.push({
          entryId: replay.entryId,
          reason: 'xadd_failed',
        });
        continue;
      }

      result.replayed += 1;

      try {
        await redis.xdel(options.dlqStream, replay.entryId);
      } catch {
        result.failed += 1;
        result.failedEntries.push({
          entryId: replay.entryId,
          reason: 'delete_failed',
        });
      }
    } catch {
      result.failed += 1;
      result.failedEntries.push({
        entryId: replay.entryId,
        reason: 'xadd_failed',
      });
    }
  }

  return result;
}
