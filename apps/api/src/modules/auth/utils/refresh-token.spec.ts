import { generateRefreshToken, hashRefreshToken } from './refresh-token';

describe('refresh token utilities', () => {
  it('hashes deterministically to 64 hex characters', () => {
    const raw = 'a-refresh-token';

    const first = hashRefreshToken(raw);
    const second = hashRefreshToken(raw);

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
  });

  it('generates random, URL-safe opaque tokens', () => {
    const first = generateRefreshToken();
    const second = generateRefreshToken();

    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('never returns the raw token from the hash function', () => {
    const raw = generateRefreshToken();
    const hash = hashRefreshToken(raw);

    expect(hash).not.toBe(raw);
    expect(hash).not.toContain(raw);
  });
});
