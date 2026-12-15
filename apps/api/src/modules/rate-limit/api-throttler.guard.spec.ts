import { resolveThrottlerTracker } from './api-throttler.guard';

describe('resolveThrottlerTracker', () => {
  it('uses the authenticated user id', () => {
    expect(
      resolveThrottlerTracker({
        user: { id: 'user-123' },
        ip: '198.51.100.10',
        headers: { authorization: 'Bearer secret-token', 'x-api-key': 'sgk_x' },
      }),
    ).toBe('user:user-123');
  });

  it('prefers a user id over any client address', () => {
    expect(
      resolveThrottlerTracker({
        user: { id: 'user-456' },
        ips: ['203.0.113.7'],
        ip: '198.51.100.11',
      }),
    ).toBe('user:user-456');
  });

  it('falls back to the first forwarded IP', () => {
    expect(
      resolveThrottlerTracker({
        ips: ['203.0.113.7', '198.51.100.11'],
        ip: '198.51.100.11',
        socket: { remoteAddress: '127.0.0.1' },
      }),
    ).toBe('ip:203.0.113.7');
  });

  it('falls back to req.ip when there are no forwarded addresses', () => {
    expect(
      resolveThrottlerTracker({
        ips: [],
        ip: '198.51.100.20',
      }),
    ).toBe('ip:198.51.100.20');
  });

  it('falls back to the socket address and then to unknown', () => {
    expect(
      resolveThrottlerTracker({
        socket: { remoteAddress: '127.0.0.1' },
      }),
    ).toBe('ip:127.0.0.1');

    expect(resolveThrottlerTracker({})).toBe('ip:unknown');
  });

  it('never includes credentials or sensitive headers in the tracker', () => {
    const tracker = resolveThrottlerTracker({
      user: { id: 'user-789' },
      headers: {
        authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.secret.signature',
        'x-api-key': 'sgk_0123456789abcdef_secret',
        cookie: 'signalo_refresh=secret-refresh-token',
      },
      ip: '198.51.100.30',
    });

    expect(tracker).toBe('user:user-789');

    for (const sensitive of [
      'Bearer',
      'eyJhbGciOiJIUzI1NiJ9',
      'sgk_',
      'signalo_refresh',
      '198.51.100.30',
    ]) {
      expect(tracker).not.toContain(sensitive);
    }
  });
});
