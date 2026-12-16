import type { Request, Response } from 'express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { REFRESH_TOKEN_COOKIE } from './auth.constants';
import { RegisterDto } from './dto/register.dto';

const USER = {
  id: 'user-1',
  email: 'user@example.com',
  displayName: null,
  role: 'USER' as const,
  emailVerifiedAt: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

function makeController(registerResult: unknown) {
  const register = jest.fn().mockResolvedValue(registerResult);
  const controller = new AuthController(
    { register } as unknown as AuthService,
    {
      getOrThrow: (key: string) =>
        key === 'REFRESH_TOKEN_TTL_DAYS' ? 30 : undefined,
      get: () => 'test',
    } as never,
  );

  return { controller, register };
}

const dto: RegisterDto = {
  email: 'user@example.com',
  password: 'password123',
};

describe('AuthController register', () => {
  it('sets no refresh cookie when verification is required', async () => {
    const { controller } = makeController({
      user: USER,
      requiresEmailVerification: true,
    });
    const cookie = jest.fn();
    const response = { cookie } as unknown as Response;

    const result = await controller.register(
      dto,
      { headers: {} } as Request,
      response,
    );

    expect(result).toEqual({
      user: USER,
      requiresEmailVerification: true,
    });
    expect(result).not.toHaveProperty('accessToken');
    expect(cookie).not.toHaveBeenCalled();
  });

  it('sets the refresh cookie and returns the access token for a session', async () => {
    const { controller } = makeController({
      user: USER,
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
    });
    const cookie = jest.fn();
    const response = { cookie } as unknown as Response;

    const result = await controller.register(
      dto,
      { headers: {} } as Request,
      response,
    );

    expect(result).toEqual({ user: USER, accessToken: 'access-token' });
    expect(cookie).toHaveBeenCalledWith(
      REFRESH_TOKEN_COOKIE,
      'refresh-token',
      expect.objectContaining({ httpOnly: true, sameSite: 'strict' }),
    );
  });
});
