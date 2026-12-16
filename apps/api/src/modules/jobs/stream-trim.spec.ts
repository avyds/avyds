import {
  compareStreamIds,
  findGroupLastDeliveredId,
  nextStreamId,
  parseStreamId,
  readPendingCount,
  ResultsStreamTrimmer,
} from './stream-trim';

const STREAM = 'forecast:results';
const GROUP = 'forecast-api';

function groupsResponse(lastDeliveredId: string, name = GROUP): unknown[] {
  return [
    [
      'name',
      name,
      'consumers',
      '1',
      'pending',
      '0',
      'last-delivered-id',
      lastDeliveredId,
      'entries-read',
      '10',
      'lag',
      '0',
    ],
  ];
}

describe('stream ID helpers', () => {
  it('parses and compares IDs numerically, not lexicographically', () => {
    expect(parseStreamId('123-4')).toEqual({
      milliseconds: 123n,
      sequence: 4n,
    });
    expect(parseStreamId('1')).toBeNull();
    expect(parseStreamId('a-b')).toBeNull();
    expect(compareStreamIds('10-0', '9-0')).toBe(1);
    expect(compareStreamIds('9-0', '10-0')).toBe(-1);
    expect(compareStreamIds('1-0', '1-0')).toBe(0);
    expect(compareStreamIds('1-1', '1-2')).toBe(-1);
    expect(compareStreamIds('bad', '1-0')).toBeNull();
  });

  it('computes the next id used as an XTRIM threshold', () => {
    expect(nextStreamId('123-4')).toBe('123-5');
    expect(nextStreamId('123-18446744073709551615')).toBe('124-0');
    expect(nextStreamId('bad')).toBeNull();
  });

  it('reads pending counts from numeric and string responses', () => {
    expect(readPendingCount([0, null, null, null])).toBe(0);
    expect(readPendingCount(['3', '1-0', '2-0', null])).toBe(3);
    expect(readPendingCount([])).toBeNull();
    expect(readPendingCount(['bad'])).toBeNull();
  });

  it('finds the configured group last-delivered-id', () => {
    expect(findGroupLastDeliveredId(groupsResponse('5-0'), GROUP)).toBe('5-0');
    expect(findGroupLastDeliveredId(groupsResponse('5-0'), 'other')).toBeNull();
    expect(findGroupLastDeliveredId(null, GROUP)).toBeNull();
  });
});

describe('ResultsStreamTrimmer', () => {
  let xpending: jest.Mock;
  let xinfo: jest.Mock;
  let xtrim: jest.Mock;
  let warn: jest.Mock;

  beforeEach(() => {
    xpending = jest.fn().mockResolvedValue([0, null, null, null]);
    xinfo = jest.fn().mockResolvedValue(groupsResponse('123-5'));
    xtrim = jest.fn().mockResolvedValue(5);
    warn = jest.fn();
  });

  function createTrimmer(
    overrides: Partial<{ enabled: boolean; every: number }> = {},
  ): ResultsStreamTrimmer {
    return new ResultsStreamTrimmer(
      () => ({ xpending, xinfo, xtrim }),
      {
        stream: STREAM,
        group: GROUP,
        enabled: true,
        every: 1,
        ...overrides,
      },
      { warn },
    );
  }

  it('does not trim while the group still has pending entries', async () => {
    xpending.mockResolvedValue([1, '123-5', '123-5', ['consumer']]);

    await createTrimmer().recordAck('123-5');

    expect(xinfo).not.toHaveBeenCalled();
    expect(xtrim).not.toHaveBeenCalled();
  });

  it('does not trim when the ACKed id is older than last-delivered-id', async () => {
    await createTrimmer().recordAck('123-4');

    expect(xinfo).toHaveBeenCalledWith('GROUPS', STREAM);
    expect(xtrim).not.toHaveBeenCalled();
  });

  it('trims with MINID after the newest delivered entry is ACKed', async () => {
    await createTrimmer().recordAck('123-5');

    expect(xtrim).toHaveBeenCalledWith(STREAM, 'MINID', '123-6');
  });

  it('swallows trim errors and only logs a safe event', async () => {
    xtrim.mockRejectedValueOnce(
      new Error('redis://:secret@redis:6379 payload={broken}'),
    );

    await expect(createTrimmer().recordAck('123-5')).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledWith('stream_trim_failed');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('payload');
  });

  it('swallows inspection errors as well', async () => {
    xpending.mockRejectedValueOnce(new Error('redis down'));

    await expect(createTrimmer().recordAck('123-5')).resolves.toBeUndefined();

    expect(xtrim).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('stream_trim_failed');
  });

  it('checks only every configured number of ACKs', async () => {
    const trimmer = createTrimmer({ every: 3 });

    await trimmer.recordAck('123-5');
    await trimmer.recordAck('123-5');

    expect(xpending).not.toHaveBeenCalled();

    await trimmer.recordAck('123-5');

    expect(xpending).toHaveBeenCalledTimes(1);
    expect(xtrim).toHaveBeenCalledTimes(1);
  });

  it('does nothing at all when trim is disabled', async () => {
    const trimmer = createTrimmer({ enabled: false, every: 1 });

    await trimmer.recordAck('123-5');

    expect(xpending).not.toHaveBeenCalled();
    expect(xinfo).not.toHaveBeenCalled();
    expect(xtrim).not.toHaveBeenCalled();
  });

  it('does not trim when the group or its last-delivered id is unknown', async () => {
    xinfo.mockResolvedValue(groupsResponse('123-5', 'other-group'));

    await createTrimmer().recordAck('123-5');

    expect(xtrim).not.toHaveBeenCalled();
  });

  it('is stream-agnostic: the same guards hold for forecast:jobs', async () => {
    const jobsGroup = 'forecast-workers';
    xinfo.mockResolvedValue(groupsResponse('123-5', jobsGroup));
    const trimmer = new ResultsStreamTrimmer(
      () => ({ xpending, xinfo, xtrim }),
      {
        stream: 'forecast:jobs',
        group: jobsGroup,
        enabled: true,
        every: 1,
      },
      { warn },
    );

    await trimmer.recordAck('123-5');

    expect(xpending).toHaveBeenCalledWith('forecast:jobs', jobsGroup);
    expect(xinfo).toHaveBeenCalledWith('GROUPS', 'forecast:jobs');
    expect(xtrim).toHaveBeenCalledWith('forecast:jobs', 'MINID', '123-6');
  });
});
