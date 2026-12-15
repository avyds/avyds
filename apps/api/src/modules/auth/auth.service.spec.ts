import { ForbiddenException } from '@nestjs/common';
import { AuthService } from './auth.service';

function makeService(options: {
  requireVerifiedEmail: boolean;
  emailVerifiedAt: Date | null;
}) {
  const user = {
    id: 'user-1',
    email: 'user@example.com',
    displayName: null,
    role: 'USER',
    emailVerifiedAt: options.emailVerifiedAt,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    passwordHash: 'stored-hash',
    disabledAt: null,
    deletionRequestedAt: null,
  };

  const signAsync = jest.fn().mockResolvedValue('access-token');
  const updateUser = jest.fn().mockResolvedValue(user);
  const createRefreshTokenRow = jest.fn().mockResolvedValue({});
  const configValues: Record<string, unknown> = {
    REFRESH_TOKEN_TTL_DAYS: 30,
    WEB_PUBLIC_URL: 'https://example.test',
    REQUIRE_VERIFIED_EMAIL: options.requireVerifiedEmail,
  };

  const service = new AuthService(
    {
      user: { update: updateUser },
      refreshToken: { create: createRefreshTokenRow },
    } as never,
    {
      findAuthByEmail: jest.fn().mockResolvedValue(user),
      toPublicUser: (record: typeof user) => ({
        id: record.id,
        email: record.email,
        displayName: record.displayName,
        role: record.role,
        emailVerifiedAt: record.emailVerifiedAt,
        createdAt: record.createdAt,
      }),
    } as never,
    {} as never,
    { verify: jest.fn().mockResolvedValue(true) } as never,
    { signAsync } as never,
    { configured: false } as never,
    {} as never,
    {
      getOrThrow: (key: string) => configValues[key],
    } as never,
  );

  return { service, signAsync, updateUser };
}

async function expectEmailNotVerified(
  promise: Promise<unknown>,
): Promise<void> {
  const error = (await promise.catch((caught: unknown) => caught)) as Error;
  expect(error).toBeInstanceOf(ForbiddenException);
  expect((error as ForbiddenException).getResponse()).toEqual(
    expect.objectContaining({ code: 'EMAIL_NOT_VERIFIED' }),
  );
}

describe('AuthService verified-email gate', () => {
  it('blocks login when REQUIRE_VERIFIED_EMAIL is on and the email is unverified', async () => {
    const { service, signAsync, updateUser } = makeService({
      requireVerifiedEmail: true,
      emailVerifiedAt: null,
    });

    await expectEmailNotVerified(
      service.login({ email: 'user@example.com', password: 'secret-password' }),
    );
    expect(signAsync).not.toHaveBeenCalled();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('allows login when REQUIRE_VERIFIED_EMAIL is on and the email is verified', async () => {
    const { service } = makeService({
      requireVerifiedEmail: true,
      emailVerifiedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    const session = await service.login({
      email: 'user@example.com',
      password: 'secret-password',
    });

    expect(session.accessToken).toBe('access-token');
  });

  it('allows login when REQUIRE_VERIFIED_EMAIL is off and the email is unverified', async () => {
    const { service } = makeService({
      requireVerifiedEmail: false,
      emailVerifiedAt: null,
    });

    const session = await service.login({
      email: 'user@example.com',
      password: 'secret-password',
    });

    expect(session.accessToken).toBe('access-token');
  });

  it('blocks refresh when REQUIRE_VERIFIED_EMAIL is on and the email is unverified', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const transactionalService = new AuthService(
      {
        $transaction: (callback: (tx: unknown) => unknown) =>
          Promise.resolve(
            callback({
              refreshToken: {
                findUnique: jest.fn().mockResolvedValue({
                  id: 'refresh-1',
                  userId: 'user-1',
                  sessionId: 'session-1',
                  userAgent: null,
                  revokedAt: null,
                  expiresAt: new Date(Date.now() + 60_000),
                  user: {
                    id: 'user-1',
                    email: 'user@example.com',
                    displayName: null,
                    role: 'USER',
                    emailVerifiedAt: null,
                    createdAt: new Date('2026-01-01T00:00:00.000Z'),
                    disabledAt: null,
                  },
                }),
                updateMany,
                create: jest.fn().mockResolvedValue({}),
              },
            }),
          ),
        user: { update: jest.fn().mockResolvedValue({}) },
        refreshToken: { create: jest.fn().mockResolvedValue({}) },
      } as never,
      {
        toPublicUser: (record: { id: string }) => record,
      } as never,
      {} as never,
      { verify: jest.fn().mockResolvedValue(true) } as never,
      { signAsync: jest.fn().mockResolvedValue('access-token') } as never,
      { configured: false } as never,
      {} as never,
      {
        getOrThrow: (key: string) =>
          key === 'REQUIRE_VERIFIED_EMAIL'
            ? true
            : key === 'REFRESH_TOKEN_TTL_DAYS'
              ? 30
              : 'https://example.test',
      } as never,
    );

    await expectEmailNotVerified(
      transactionalService.refresh('raw-refresh-token'),
    );
    expect(updateMany).not.toHaveBeenCalled();
  });
});
