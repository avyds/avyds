import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import {
  applyDlqReplay,
  parseDlqEntry,
  parseDlqStreamEntries,
  planDlqReplay,
  type DlqReplayAuditEvent,
  type RawDlqEntry,
} from './dlq-replay';
import { ResultContractValidator } from './result-contract.validator';

const JOBS_STREAM = 'forecast:jobs';
const RESULTS_STREAM = 'forecast:results';
const DLQ_STREAM = 'forecast:dlq';
const CONTRACTS_DIR = resolve(__dirname, '../../../../../contracts/v1');

/** Same contracts/v1 validation the result consumer and the script use. */
function realResultValidator(): ResultContractValidator {
  const config = {
    get: (key: string) => (key === 'CONTRACTS_DIR' ? CONTRACTS_DIR : undefined),
  } as unknown as ConfigService;

  return new ResultContractValidator(config);
}

function resultEnvelope(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 'result.v1',
    jobId: '11111111-1111-4111-8111-111111111111',
    status: 'RUNNING',
    attempt: 0,
    producedAt: '2026-11-16T10:00:10.000Z',
    durationMs: 5,
    ...overrides,
  };
}

function jobPayload(jobId = '11111111-1111-4111-8111-111111111111'): string {
  return JSON.stringify({
    schemaVersion: 'job.v1',
    jobId,
    userId: '22222222-2222-4222-8222-222222222222',
    planTier: 'free',
    request: { market: 'crypto', symbol: 'BTCUSDT' },
    requestedAt: '2026-11-16T10:00:00.000Z',
    attempt: 1,
  });
}

function dlqEntry(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    schemaVersion: 'dlq.v1',
    sourceStream: JOBS_STREAM,
    sourceId: '1700000000000-0',
    reason: 'worker_error',
    originalPayload: jobPayload(),
    failedAt: '2026-11-16T10:00:10.000Z',
    ...overrides,
  };
}

function rawEntry(payload: unknown, entryId = '1700000000000-0'): RawDlqEntry {
  return { entryId, payload };
}

describe('parseDlqEntry', () => {
  it('parses a valid JSON payload', () => {
    expect(parseDlqEntry(JSON.stringify(dlqEntry()))).toEqual(dlqEntry());
  });

  it('accepts an already parsed object', () => {
    expect(parseDlqEntry(dlqEntry())).toMatchObject({
      schemaVersion: 'dlq.v1',
      sourceStream: JOBS_STREAM,
    });
  });

  it.each([
    ['invalid JSON', '{not-json'],
    ['null', null],
    ['array', []],
    ['wrong schema', dlqEntry({ schemaVersion: 'dlq.v2' })],
    ['missing sourceStream', dlqEntry({ sourceStream: undefined })],
    ['empty sourceId', dlqEntry({ sourceId: '' })],
    ['missing reason', dlqEntry({ reason: undefined })],
    ['invalid failedAt', dlqEntry({ failedAt: 'not-a-date' })],
  ])('rejects %s', (_label, value) => {
    expect(parseDlqEntry(value)).toBeNull();
  });

  it('requires the originalPayload key even when it is null', () => {
    const entry = dlqEntry();
    delete entry.originalPayload;

    expect(parseDlqEntry(entry)).toBeNull();
    expect(parseDlqEntry(dlqEntry({ originalPayload: null }))).not.toBeNull();
  });
});

describe('parseDlqStreamEntries', () => {
  it('normalizes XRANGE rows and ignores malformed rows', () => {
    const response = [
      ['1-0', ['payload', JSON.stringify(dlqEntry())]],
      ['2-0', ['other', 'x']],
      ['bad'],
    ];

    expect(parseDlqStreamEntries(response)).toEqual([
      { entryId: '1-0', payload: JSON.stringify(dlqEntry()) },
      { entryId: '2-0', payload: undefined },
    ]);
    expect(parseDlqStreamEntries(null)).toEqual([]);
  });
});

describe('planDlqReplay', () => {
  it('replays a job.v1 payload from the jobs stream', () => {
    const payload = jobPayload();
    const plan = planDlqReplay(
      [rawEntry(JSON.stringify(dlqEntry({ originalPayload: payload })))],
      JOBS_STREAM,
    );

    expect(plan.skipped).toEqual([]);
    expect(plan.replays).toEqual([
      {
        entryId: '1700000000000-0',
        sourceId: '1700000000000-0',
        jobId: '11111111-1111-4111-8111-111111111111',
        payload,
        sourceKind: 'jobs',
        sourceStream: JOBS_STREAM,
        targetStream: JOBS_STREAM,
        reason: 'worker_error',
      },
    ]);
  });

  it('compacts an object originalPayload', () => {
    const plan = planDlqReplay(
      [rawEntry(dlqEntry({ originalPayload: JSON.parse(jobPayload()) }))],
      JOBS_STREAM,
    );

    expect(plan.replays[0].payload).toBe(jobPayload());
  });

  it('skips entries from another source stream', () => {
    const plan = planDlqReplay(
      [rawEntry(dlqEntry({ sourceStream: 'forecast:results' }), '1-0')],
      JOBS_STREAM,
    );

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '1-0', reason: 'source_stream_mismatch' },
    ]);
  });

  it.each([
    ['invalid dlq entry', '{not-json', 'invalid_entry'],
    [
      'wrong job version',
      JSON.stringify(
        dlqEntry({
          originalPayload: JSON.stringify({
            schemaVersion: 'job.v2',
            jobId: 'x',
          }),
        }),
      ),
      'invalid_job_payload',
    ],
    [
      'missing jobId',
      JSON.stringify(
        dlqEntry({
          originalPayload: JSON.stringify({ schemaVersion: 'job.v1' }),
        }),
      ),
      'invalid_job_payload',
    ],
    [
      'string original payload that is not JSON',
      JSON.stringify(dlqEntry({ originalPayload: 'not-json' })),
      'invalid_job_payload',
    ],
    [
      'non-object original payload',
      JSON.stringify(dlqEntry({ originalPayload: 42 })),
      'invalid_job_payload',
    ],
  ])('skips %s safely', (_label, payload, reason) => {
    const plan = planDlqReplay([rawEntry(payload, '5-0')], JOBS_STREAM);

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([{ entryId: '5-0', reason }]);
    expect(JSON.stringify(plan)).not.toContain('token');
  });
});

describe('planDlqReplay results-source entries', () => {
  const validator = realResultValidator();
  const validateResultPayload = (payload: unknown): boolean =>
    validator.validate(payload).ok;

  function planResults(payload: unknown, entryId = '7-0') {
    return planDlqReplay(
      [
        rawEntry(
          JSON.stringify(
            dlqEntry({
              sourceStream: RESULTS_STREAM,
              reason: 'job_not_found',
              originalPayload: payload,
            }),
          ),
          entryId,
        ),
      ],
      {
        jobsStream: JOBS_STREAM,
        resultsStream: RESULTS_STREAM,
        validateResultPayload,
      },
    );
  }

  it('plans a contract-valid result envelope (object payload) for the results stream', () => {
    const envelope = resultEnvelope();
    const plan = planResults(envelope);

    expect(plan.skipped).toEqual([]);
    expect(plan.replays).toEqual([
      {
        entryId: '7-0',
        sourceId: '1700000000000-0',
        jobId: envelope.jobId,
        payload: JSON.stringify(envelope),
        sourceKind: 'results',
        sourceStream: RESULTS_STREAM,
        targetStream: RESULTS_STREAM,
        reason: 'job_not_found',
      },
    ]);
  });

  it('plans a contract-valid result envelope stored as a JSON string', () => {
    const raw = JSON.stringify(resultEnvelope());
    const plan = planResults(raw);

    expect(plan.skipped).toEqual([]);
    expect(plan.replays[0].payload).toBe(raw);
    expect(plan.replays[0].targetStream).toBe(RESULTS_STREAM);
  });

  it.each([
    ['OK envelope without result', resultEnvelope({ status: 'OK' })],
    ['unknown schema version', resultEnvelope({ schemaVersion: 'result.v2' })],
    ['job.v1 payload from the results stream', JSON.parse(jobPayload())],
    ['non-JSON string payload', 'not-json'],
    ['missing jobId', resultEnvelope({ jobId: undefined })],
  ])('skips invalid contract payload: %s', (_label, payload) => {
    const plan = planResults(payload);

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '7-0', reason: 'invalid_result_payload' },
    ]);
  });

  it('skips results entries when no validator is configured', () => {
    const plan = planDlqReplay(
      [
        rawEntry(
          JSON.stringify(
            dlqEntry({
              sourceStream: RESULTS_STREAM,
              originalPayload: resultEnvelope(),
            }),
          ),
          '8-0',
        ),
      ],
      { jobsStream: JOBS_STREAM, resultsStream: RESULTS_STREAM },
    );

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '8-0', reason: 'result_validation_unavailable' },
    ]);
  });

  it('skips results entries when the validator throws', () => {
    const plan = planDlqReplay(
      [
        rawEntry(
          JSON.stringify(
            dlqEntry({
              sourceStream: RESULTS_STREAM,
              originalPayload: resultEnvelope(),
            }),
          ),
          '9-0',
        ),
      ],
      {
        jobsStream: JOBS_STREAM,
        resultsStream: RESULTS_STREAM,
        validateResultPayload: () => {
          throw new Error('schema unavailable');
        },
      },
    );

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '9-0', reason: 'result_validation_unavailable' },
    ]);
  });

  it('still skips entries from an unknown stream', () => {
    const plan = planDlqReplay(
      [
        rawEntry(
          JSON.stringify(
            dlqEntry({
              sourceStream: 'forecast:unknown',
              originalPayload: resultEnvelope(),
            }),
          ),
          '10-0',
        ),
      ],
      {
        jobsStream: JOBS_STREAM,
        resultsStream: RESULTS_STREAM,
        validateResultPayload,
      },
    );

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '10-0', reason: 'source_stream_mismatch' },
    ]);
  });

  it('keeps legacy jobs-only behaviour when no results stream is configured', () => {
    const plan = planDlqReplay(
      [
        rawEntry(
          JSON.stringify(
            dlqEntry({
              sourceStream: RESULTS_STREAM,
              originalPayload: resultEnvelope(),
            }),
          ),
          '11-0',
        ),
      ],
      JOBS_STREAM,
    );

    expect(plan.replays).toEqual([]);
    expect(plan.skipped).toEqual([
      { entryId: '11-0', reason: 'source_stream_mismatch' },
    ]);
  });
});

describe('applyDlqReplay', () => {
  let xadd: jest.Mock;
  let xdel: jest.Mock;

  beforeEach(() => {
    xadd = jest.fn().mockResolvedValue('1700000000001-0');
    xdel = jest.fn().mockResolvedValue(1);
  });

  const validator = realResultValidator();
  const validateResultPayload = (payload: unknown): boolean =>
    validator.validate(payload).ok;

  function resultsOptions() {
    return {
      resultsStream: RESULTS_STREAM,
      validateResultPayload,
    };
  }

  function resultsEntry(payload: unknown, entryId = '1700000000000-0') {
    return rawEntry(
      JSON.stringify(
        dlqEntry({
          sourceStream: RESULTS_STREAM,
          reason: 'job_not_found',
          originalPayload: payload,
        }),
      ),
      entryId,
    );
  }

  function apply(
    entries: RawDlqEntry[],
    applyChanges: boolean,
    extras: {
      auditDlqReplayed?: (event: DlqReplayAuditEvent) => Promise<void>;
      withResults?: boolean;
    } = {},
  ) {
    return applyDlqReplay({ xadd, xdel }, entries, {
      jobsStream: JOBS_STREAM,
      dlqStream: DLQ_STREAM,
      apply: applyChanges,
      ...(extras.withResults ? resultsOptions() : {}),
      auditDlqReplayed: extras.auditDlqReplayed,
    });
  }

  it('does not touch Redis in dry-run mode', async () => {
    const result = await apply(
      [rawEntry(JSON.stringify(dlqEntry())), rawEntry('{bad-json', '2-0')],
      false,
    );

    expect(result).toMatchObject({
      scanned: 2,
      replayed: 0,
      skipped: 1,
      failed: 0,
    });
    expect(result.skippedEntries).toEqual([
      { entryId: '2-0', reason: 'invalid_entry' },
    ]);
    expect(xadd).not.toHaveBeenCalled();
    expect(xdel).not.toHaveBeenCalled();
  });

  it('XADDs first and XDELs only after a successful requeue', async () => {
    const result = await apply([rawEntry(JSON.stringify(dlqEntry()))], true);

    expect(result).toMatchObject({
      scanned: 1,
      replayed: 1,
      skipped: 0,
      failed: 0,
    });
    expect(xadd).toHaveBeenCalledWith(
      JOBS_STREAM,
      '*',
      'payload',
      jobPayload(),
    );
    expect(xdel).toHaveBeenCalledWith(DLQ_STREAM, '1700000000000-0');
    expect(xadd.mock.invocationCallOrder[0]).toBeLessThan(
      xdel.mock.invocationCallOrder[0],
    );
  });

  it('keeps the DLQ entry when XADD fails', async () => {
    xadd.mockRejectedValueOnce(new Error('redis down'));

    const result = await apply([rawEntry(JSON.stringify(dlqEntry()))], true);

    expect(result).toMatchObject({ replayed: 0, failed: 1 });
    expect(result.failedEntries).toEqual([
      { entryId: '1700000000000-0', reason: 'xadd_failed' },
    ]);
    expect(xdel).not.toHaveBeenCalled();
  });

  it('reports a delete failure without hiding the requeue', async () => {
    xdel.mockRejectedValueOnce(new Error('xdel down'));

    const result = await apply([rawEntry(JSON.stringify(dlqEntry()))], true);

    expect(result).toMatchObject({ replayed: 1, failed: 1 });
    expect(result.failedEntries).toEqual([
      { entryId: '1700000000000-0', reason: 'delete_failed' },
    ]);
  });

  it('performs no writes when the input is already empty', async () => {
    const result = await apply([], true);

    expect(result).toMatchObject({
      scanned: 0,
      replayed: 0,
      audited: 0,
      skipped: 0,
      failed: 0,
    });
    expect(xadd).not.toHaveBeenCalled();
    expect(xdel).not.toHaveBeenCalled();
  });

  it('does not touch Redis or the audit sink in dry-run for results entries', async () => {
    const audit = jest
      .fn<Promise<void>, [DlqReplayAuditEvent]>()
      .mockResolvedValue(undefined);
    const result = await apply(
      [
        resultsEntry(resultEnvelope()),
        resultsEntry(resultEnvelope({ status: 'OK' }), '2-0'),
      ],
      false,
      { auditDlqReplayed: audit, withResults: true },
    );

    expect(result).toMatchObject({
      scanned: 2,
      replayed: 0,
      audited: 0,
      skipped: 1,
      failed: 0,
    });
    expect(result.skippedEntries).toEqual([
      { entryId: '2-0', reason: 'invalid_result_payload' },
    ]);
    expect(xadd).not.toHaveBeenCalled();
    expect(xdel).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it('re-drives a valid results entry to the results stream and audits between XADD and XDEL', async () => {
    const audit = jest
      .fn<Promise<void>, [DlqReplayAuditEvent]>()
      .mockResolvedValue(undefined);
    const envelope = resultEnvelope();

    const result = await apply([resultsEntry(envelope)], true, {
      auditDlqReplayed: audit,
      withResults: true,
    });

    expect(result).toMatchObject({
      scanned: 1,
      replayed: 1,
      audited: 1,
      skipped: 0,
      failed: 0,
    });
    expect(xadd).toHaveBeenCalledWith(
      RESULTS_STREAM,
      '*',
      'payload',
      JSON.stringify(envelope),
    );
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledWith({
      entryId: '1700000000000-0',
      sourceId: '1700000000000-0',
      jobId: envelope.jobId,
      sourceStream: RESULTS_STREAM,
      targetStream: RESULTS_STREAM,
      sourceKind: 'results',
      reason: 'job_not_found',
    });
    expect(xdel).toHaveBeenCalledWith(DLQ_STREAM, '1700000000000-0');
    expect(xadd.mock.invocationCallOrder[0]).toBeLessThan(
      audit.mock.invocationCallOrder[0],
    );
    expect(audit.mock.invocationCallOrder[0]).toBeLessThan(
      xdel.mock.invocationCallOrder[0],
    );
  });

  it('audits jobs-source replays with the jobs source kind', async () => {
    const audit = jest
      .fn<Promise<void>, [DlqReplayAuditEvent]>()
      .mockResolvedValue(undefined);

    const result = await apply([rawEntry(JSON.stringify(dlqEntry()))], true, {
      auditDlqReplayed: audit,
    });

    expect(result).toMatchObject({ replayed: 1, audited: 1, failed: 0 });
    expect(xadd).toHaveBeenCalledWith(
      JOBS_STREAM,
      '*',
      'payload',
      jobPayload(),
    );
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({
        jobId: '11111111-1111-4111-8111-111111111111',
        sourceKind: 'jobs',
        sourceStream: JOBS_STREAM,
        targetStream: JOBS_STREAM,
        reason: 'worker_error',
      }),
    );
  });

  it('keeps the DLQ entry and reports audit_failed when the audit sink throws', async () => {
    const audit = jest
      .fn<Promise<void>, [DlqReplayAuditEvent]>()
      .mockRejectedValueOnce(new Error('db down'));

    const result = await apply([resultsEntry(resultEnvelope())], true, {
      auditDlqReplayed: audit,
      withResults: true,
    });

    expect(result).toMatchObject({ replayed: 1, audited: 0, failed: 1 });
    expect(result.failedEntries).toEqual([
      { entryId: '1700000000000-0', reason: 'audit_failed' },
    ]);
    expect(xadd).toHaveBeenCalledWith(
      RESULTS_STREAM,
      '*',
      'payload',
      expect.any(String),
    );
    expect(xdel).not.toHaveBeenCalled();
  });

  it('never re-drives a contract-invalid results entry in apply mode', async () => {
    const audit = jest
      .fn<Promise<void>, [DlqReplayAuditEvent]>()
      .mockResolvedValue(undefined);

    const result = await apply(
      [resultsEntry(resultEnvelope({ status: 'OK' }))],
      true,
      { auditDlqReplayed: audit, withResults: true },
    );

    expect(result).toMatchObject({
      scanned: 1,
      replayed: 0,
      audited: 0,
      skipped: 1,
      failed: 0,
    });
    expect(result.skippedEntries).toEqual([
      { entryId: '1700000000000-0', reason: 'invalid_result_payload' },
    ]);
    expect(xadd).not.toHaveBeenCalled();
    expect(xdel).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });
});
