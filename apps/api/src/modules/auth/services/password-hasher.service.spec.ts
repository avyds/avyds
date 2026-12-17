import { PasswordHasher } from './password-hasher.service';

describe('PasswordHasher', () => {
  const hasher = new PasswordHasher();
  const password = 'correct horse battery staple';

  it('hashes passwords with Argon2id and verifies them', async () => {
    const hash = await hasher.hash(password);

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).toContain('m=19456,t=2,p=1');
    await expect(hasher.verify(hash, password)).resolves.toBe(true);
  });

  it('returns false for a wrong password', async () => {
    const hash = await hasher.hash(password);

    await expect(hasher.verify(hash, 'wrong password')).resolves.toBe(false);
  });

  it('returns false instead of throwing for an invalid hash', async () => {
    await expect(hasher.verify('not-a-valid-hash', password)).resolves.toBe(
      false,
    );
  });

  it('consumes the dummy verify used for unknown accounts', async () => {
    await expect(hasher.verifyDummy('anything')).resolves.toBeUndefined();
  });
});
