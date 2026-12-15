import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from '../auth.constants';
import type { AccessTokenPayload } from '../auth.types';
import { JwtAuthGuard } from './jwt-auth.guard';

interface JwtServiceMock {
  verifyAsync: jest.Mock;
}

interface ReflectorMock {
  getAllAndOverride: jest.Mock;
}

interface PrismaMock {
  user: { findUnique: jest.Mock };
}

function createRequest(authorization?: string): Request {
  return {
    headers: authorization === undefined ? {} : { authorization },
  } as unknown as Request;
}

function createContext(request: Request): ExecutionContext {
  return {
    getHandler: () => function handler() {},
    getClass: () => class TestController {},
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => ({}),
    }),
  } as unknown as ExecutionContext;
}

function createGuard(): {
  guard: JwtAuthGuard;
  jwtService: JwtServiceMock;
  reflector: ReflectorMock;
  prisma: PrismaMock;
} {
  const jwtService: JwtServiceMock = { verifyAsync: jest.fn() };
  const reflector: ReflectorMock = { getAllAndOverride: jest.fn() };
  const prisma: PrismaMock = {
    user: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ disabledAt: null, deletionRequestedAt: null }),
    },
  };
  const guard = new JwtAuthGuard(
    jwtService as unknown as JwtService,
    reflector as unknown as Reflector,
    prisma as never,
  );

  return { guard, jwtService, reflector, prisma };
}

function expectUnauthorized(promise: Promise<boolean>): Promise<void> {
  return expect(promise).rejects.toBeInstanceOf(UnauthorizedException);
}

describe('JwtAuthGuard', () => {
  it('allows public handlers without a token', async () => {
    const { guard, jwtService, reflector } = createGuard();
    reflector.getAllAndOverride.mockImplementation(
      (_key: string, targets: unknown[]) => targets.length > 0,
    );

    await expect(
      guard.canActivate(createContext(createRequest())),
    ).resolves.toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
      expect.any(Function),
      expect.any(Function),
    ]);
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects a missing bearer token', async () => {
    const { guard, jwtService } = createGuard();

    await expectUnauthorized(guard.canActivate(createContext(createRequest())));
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects a non-bearer authorization header', async () => {
    const { guard } = createGuard();
    const request = createRequest('Basic abc123');

    await expectUnauthorized(guard.canActivate(createContext(request)));
  });

  it('accepts a valid access token and attaches the user', async () => {
    const { guard, jwtService } = createGuard();
    const request = createRequest('Bearer valid-token');
    const payload: AccessTokenPayload = {
      sub: 'user-1',
      email: 'user@example.com',
      type: 'access',
    };
    jwtService.verifyAsync.mockResolvedValue(payload);

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(request.user).toEqual({
      id: 'user-1',
      email: 'user@example.com',
    });
  });

  it('rejects a token for a disabled or deletion-requested account', async () => {
    for (const account of [
      { disabledAt: new Date(), deletionRequestedAt: null },
      { disabledAt: null, deletionRequestedAt: new Date() },
    ]) {
      const { guard, jwtService, prisma } = createGuard();
      jwtService.verifyAsync.mockResolvedValue({
        sub: 'user-1',
        email: 'user@example.com',
        type: 'access',
      });
      prisma.user.findUnique.mockResolvedValue(account);

      await expect(
        guard.canActivate(createContext(createRequest('Bearer valid-token'))),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('rejects a token whose user no longer exists', async () => {
    const { guard, jwtService, prisma } = createGuard();
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'user@example.com',
      type: 'access',
    });
    prisma.user.findUnique.mockResolvedValue(null);

    await expectUnauthorized(
      guard.canActivate(createContext(createRequest('Bearer valid-token'))),
    );
  });

  it('rejects an expired or invalid token', async () => {
    const { guard, jwtService } = createGuard();
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));

    await expectUnauthorized(
      guard.canActivate(createContext(createRequest('Bearer expired-token'))),
    );
  });

  it('rejects a token whose type is not access', async () => {
    const { guard, jwtService } = createGuard();
    jwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'user@example.com',
      type: 'refresh',
    });

    await expectUnauthorized(
      guard.canActivate(createContext(createRequest('Bearer refresh-token'))),
    );
  });

  it('rejects an access token without a valid subject', async () => {
    const { guard, jwtService } = createGuard();
    jwtService.verifyAsync.mockResolvedValue({
      sub: '',
      email: 'user@example.com',
      type: 'access',
    });

    await expectUnauthorized(
      guard.canActivate(createContext(createRequest('Bearer bad-token'))),
    );
  });
});
