import type Redis from 'ioredis';

const DLQ_SCHEMA_VERSION = 'dlq.v1';
const JOB_SCHEMA_VERSION = 'job.v1';
const STREAM_NAME_MAX_LENGTH = 128;
const REASON_MAX_LENGTH = 500;

export type DlqReplaySourceKind = 'jobs' | 'results';

/** Contract check for result-source payloads (contracts/v1 result envelope). */
export type DlqResultPayloadValidator = (payload: unknown) => boolean;

export interface DlqReplayAuditEvent {
  entryId: string;
  sourceId: string;
  jobId: string;
  sourceStream: string;
  targetStream: string;
  sourceKind: DlqReplaySourceKind;
  /** The reason recorded on the DLQ entry that is being replayed. */
  reason: string;
}

/**
 * Audit sink invoked after a successful XADD and before the DLQ entry is
 * deleted. If it throws, the DLQ entry is retained so the operator can retry
 * the replay (and the audit) instead of silently losing the audit record.
 */
export type DlqReplayAuditSink = (event: DlqReplayAuditEvent) => Promise<void>;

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
  sourceKind: DlqReplaySourceKind;
  sourceStream: string;
  targetStream: string;
  /** The reason recorded on the DLQ entry that is being replayed. */
  reason: string;
}

export interface DlqReplaySkipped {
  entryId: string;
  reason: string;
}

export interface DlqReplayPlan {
  replays: DlqReplayCandidate[];
  skipped: DlqReplaySkipped[];
}

export interface DlqReplayPlanOptions {
  jobsStream: string;
  /**
   * Results stream written by the API result consumer's DLQ path. When set,
   * entries from this stream are replay candidates after contract
   * validation; when unset they keep the legacy `source_stream_mismatch`
   * behaviour.
   */
  resultsStream?: string;
  /**
   * Validates a parsed results-source payload against contracts/v1 (the
   * same schemas the result consumer uses). Required for results-source
   * replay: without it those entries are skipped, never re-driven blind.
   */
  validateResultPayload?: DlqResultPayloadValidator;
}

export interface DlqReplayOptions extends DlqReplayPlanOptions {
  dlqStream: string;
  apply: boolean;
  /** Called once per successful XADD in apply mode; never in dry-run. */
  auditDlqReplayed?: DlqReplayAuditSink;
}

export interface DlqReplayResult {
  scanned: number;
  replayed: number;
  /** Successful replay XADDs that also produced a DLQ_REPLAYED audit row. */
  audited: number;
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

type NormalizedResultPayload =
  | { ok: true; payload: string; jobId: string }
  | {
      ok: false;
      reason: 'invalid_result_payload' | 'result_validation_unavailable';
    };

/**
 * Normalizes a results-source originalPayload and checks it against the
 * injected contracts/v1 validator. The result consumer stores the parsed
 * envelope (or the raw string for unparseable messages) as originalPayload,
 * so both shapes are accepted here and must pass the same contract
 * validation the consumer applies before re-driving. Invalid payloads are
 * never re-driven: the consumer would only dead-letter them again (and a
 * contract-invalid result with an extractable jobId already failed that job
 * terminally with CONTRACT_ERROR on first pass).
 */
function normalizeResultPayload(
  originalPayload: unknown,
  validateResultPayload: DlqResultPayloadValidator | undefined,
): NormalizedResultPayload {
  let parsed: unknown;
  let payload: string;

  if (typeof originalPayload === 'string') {
    try {
      parsed = JSON.parse(originalPayload) as unknown;
    } catch {
      return { ok: false, reason: 'invalid_result_payload' };
    }

    payload = originalPayload;
  } else if (isRecord(originalPayload)) {
    parsed = originalPayload;
    payload = JSON.stringify(originalPayload);
  } else {
    return { ok: false, reason: 'invalid_result_payload' };
  }

  if (
    !isRecord(parsed) ||
    !isBoundedString(parsed.jobId, STREAM_NAME_MAX_LENGTH)
  ) {
    return { ok: false, reason: 'invalid_result_payload' };
  }

  if (!validateResultPayload) {
    return { ok: false, reason: 'result_validation_unavailable' };
  }

  let valid: boolean;

  try {
    valid = validateResultPayload(parsed);
  } catch {
    return { ok: false, reason: 'result_validation_unavailable' };
  }

  if (!valid) {
    return { ok: false, reason: 'invalid_result_payload' };
  }

  return { ok: true, payload, jobId: parsed.jobId };
}

function normalizePlanOptions(
  options: string | DlqReplayPlanOptions,
): DlqReplayPlanOptions {
  return typeof options === 'string' ? { jobsStream: options } : options;
}

/**
 * Decides which DLQ entries may be replayed back to their source stream.
 *
 * - Jobs-source entries (`sourceStream` = jobs stream) wrap a job.v1 payload
 *   and are replayed to the jobs stream, exactly as before.
 * - Results-source entries (`sourceStream` = results stream, written by the
 *   API result consumer) wrap a result.v1 envelope. They are replayed to
 *   the results stream only after passing contracts/v1 validation, so the
 *   result consumer reprocesses them through its normal idempotent path
 *   (attempt/status guards; terminal jobs are ignored). Contract-invalid
 *   entries are skipped and retained in the DLQ for diagnosis.
 * - Everything else is skipped with a safe reason.
 *
 * The string form keeps the legacy jobs-only behaviour for existing callers.
 */
export function planDlqReplay(
  entries: RawDlqEntry[],
  jobsStreamOrOptions: string | DlqReplayPlanOptions,
): DlqReplayPlan {
  const options = normalizePlanOptions(jobsStreamOrOptions);
  const replays: DlqReplayCandidate[] = [];
  const skipped: DlqReplaySkipped[] = [];

  for (const entry of entries) {
    const dlqEntry = parseDlqEntry(entry.payload);

    if (!dlqEntry) {
      skipped.push({ entryId: entry.entryId, reason: 'invalid_entry' });
      continue;
    }

    if (dlqEntry.sourceStream === options.jobsStream) {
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
        sourceKind: 'jobs',
        sourceStream: dlqEntry.sourceStream,
        targetStream: options.jobsStream,
        reason: dlqEntry.reason,
      });
      continue;
    }

    if (
      options.resultsStream !== undefined &&
      dlqEntry.sourceStream === options.resultsStream
    ) {
      const result = normalizeResultPayload(
        dlqEntry.originalPayload,
        options.validateResultPayload,
      );

      if (!result.ok) {
        skipped.push({ entryId: entry.entryId, reason: result.reason });
        continue;
      }

      replays.push({
        entryId: entry.entryId,
        sourceId: dlqEntry.sourceId,
        jobId: result.jobId,
        payload: result.payload,
        sourceKind: 'results',
        sourceStream: dlqEntry.sourceStream,
        targetStream: options.resultsStream,
        reason: dlqEntry.reason,
      });
      continue;
    }

    skipped.push({
      entryId: entry.entryId,
      reason: 'source_stream_mismatch',
    });
  }

  return { replays, skipped };
}

/**
 * Replays planned entries in order back to their source stream. XDEL only
 * runs after a successful XADD (and audit, when a sink is configured), so a
 * failed requeue or audit keeps the DLQ entry. A crash between the
 * operations can produce a duplicate message; both consumers are idempotent
 * (worker by jobId, result consumer by attempt/status guards).
 *
 * The audit sink runs after XADD and before XDEL: auditing first could
 * record a replay that never happened, and auditing after XDEL could lose
 * the audit record entirely if the write fails.
 */
export async function applyDlqReplay(
  redis: DlqReplayClient,
  entries: RawDlqEntry[],
  options: DlqReplayOptions,
): Promise<DlqReplayResult> {
  const plan = planDlqReplay(entries, options);
  const result: DlqReplayResult = {
    scanned: entries.length,
    replayed: 0,
    audited: 0,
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
        replay.targetStream,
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

      if (options.auditDlqReplayed) {
        try {
          await options.auditDlqReplayed({
            entryId: replay.entryId,
            sourceId: replay.sourceId,
            jobId: replay.jobId,
            sourceStream: replay.sourceStream,
            targetStream: replay.targetStream,
            sourceKind: replay.sourceKind,
            reason: replay.reason,
          });
          result.audited += 1;
        } catch {
          // The message was requeued but not audited. Keep the DLQ entry so
          // a rerun can audit it; the duplicate stream message is tolerated
          // by the idempotent consumers.
          result.failed += 1;
          result.failedEntries.push({
            entryId: replay.entryId,
            reason: 'audit_failed',
          });
          continue;
        }
      }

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
