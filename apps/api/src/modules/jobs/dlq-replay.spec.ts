import {
  applyDlqReplay,
  parseDlqEntry,
  parseDlqStreamEntries,
  planDlqReplay,
  type RawDlqEntry,
} from './dlq-replay';

const JOBS_STREAM = 'forecast:jobs';
const DLQ_STREAM = 'forecast:dlq';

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

describe('applyDlqReplay', () => {
  let xadd: jest.Mock;
  let xdel: jest.Mock;

  beforeEach(() => {
    xadd = jest.fn().mockResolvedValue('1700000000001-0');
    xdel = jest.fn().mockResolvedValue(1);
  });

  function apply(entries: RawDlqEntry[], applyChanges: boolean) {
    return applyDlqReplay({ xadd, xdel }, entries, {
      jobsStream: JOBS_STREAM,
      dlqStream: DLQ_STREAM,
      apply: applyChanges,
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
      skipped: 0,
      failed: 0,
    });
    expect(xadd).not.toHaveBeenCalled();
    expect(xdel).not.toHaveBeenCalled();
  });
});
