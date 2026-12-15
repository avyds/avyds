import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { IS_JWT_ONLY_KEY, IS_PUBLIC_KEY } from '../auth.constants';
import { AuthGuard } from './auth.guard';
import { JwtAuthGuard } from './jwt-auth.guard';

interface JwtGuardMock {
  canActivate: jest.Mock;
}

interface ApiKeysMock {
  authenticate: jest.Mock;
}

interface ReflectorMock {
  getAllAndOverride: jest.Mock;
}

function createRequest(
  headers: Record<string, string | string[] | undefined> = {},
): Request {
  return { headers } as unknown as Request;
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
  guard: AuthGuard;
  jwtGuard: JwtGuardMock;
  apiKeys: ApiKeysMock;
  reflector: ReflectorMock;
} {
  const jwtGuard: JwtGuardMock = { canActivate: jest.fn() };
  const apiKeys: ApiKeysMock = { authenticate: jest.fn() };
  const reflector: ReflectorMock = { getAllAndOverride: jest.fn() };
  const guard = new AuthGuard(
    jwtGuard as unknown as JwtAuthGuard,
    apiKeys as unknown as ApiKeysService,
    reflector as unknown as Reflector,
  );

  return { guard, jwtGuard, apiKeys, reflector };
}

async function captureUnauthorized(promise: Promise<boolean>): Promise<{
  status: number;
  response: Record<string, unknown>;
}> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(UnauthorizedException);
    const exception = error as UnauthorizedException;

    return {
      status: exception.getStatus(),
      response: exception.getResponse() as Record<string, unknown>,
    };
  }

  throw new Error('expected an UnauthorizedException');
}

describe('AuthGuard', () => {
  it('bypasses public handlers even with API key headers present', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(true);
    const request = createRequest({ 'x-api-key': 'invalid' });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
      expect.any(Function),
      expect.any(Function),
    ]);
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
    expect(jwtGuard.canActivate).not.toHaveBeenCalled();
  });

  it('delegates bearer-only requests to JwtAuthGuard', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    jwtGuard.canActivate.mockResolvedValue(true);
    const context = createContext(
      createRequest({ authorization: 'Bearer access-token' }),
    );

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(jwtGuard.canActivate).toHaveBeenCalledWith(context);
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
  });

  it('delegates requests without credentials to JwtAuthGuard', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    jwtGuard.canActivate.mockRejectedValue(
      new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      }),
    );
    const context = createContext(createRequest());

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(jwtGuard.canActivate).toHaveBeenCalledWith(context);
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
  });

  it('authenticates a valid API key and attaches the user', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    apiKeys.authenticate.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
    });
    const request = createRequest({
      'x-api-key': 'sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb',
    });

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(apiKeys.authenticate).toHaveBeenCalledWith(
      'sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb',
    );
    expect(request.user).toEqual({
      id: 'user-1',
      email: 'user@example.com',
    });
    expect(jwtGuard.canActivate).not.toHaveBeenCalled();
  });

  it('rejects an invalid API key with the standard envelope', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    apiKeys.authenticate.mockResolvedValue(null);
    const rawKey = 'sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb';
    const request = createRequest({ 'x-api-key': rawKey });

    const { status, response } = await captureUnauthorized(
      guard.canActivate(createContext(request)),
    );

    expect(status).toBe(401);
    expect(response).toEqual({
      code: 'UNAUTHORIZED',
      message: 'authentication required',
    });
    expect(JSON.stringify(response)).not.toContain(rawKey);
    expect(jwtGuard.canActivate).not.toHaveBeenCalled();
  });

  it('rejects requests that send both Authorization and X-API-Key', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    apiKeys.authenticate.mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
    });
    const request = createRequest({
      authorization: 'Bearer access-token',
      'x-api-key': 'sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb',
    });

    const { status, response } = await captureUnauthorized(
      guard.canActivate(createContext(request)),
    );

    expect(status).toBe(401);
    expect(response).toEqual({
      code: 'UNAUTHORIZED',
      message: 'authentication required',
    });
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
    expect(jwtGuard.canActivate).not.toHaveBeenCalled();
  });

  it('rejects API key authentication on JWT-only handlers', async () => {
    const { guard, jwtGuard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockImplementation((key: string) =>
      key === IS_JWT_ONLY_KEY ? true : false,
    );
    const rawKey = 'sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb';
    const request = createRequest({ 'x-api-key': rawKey });

    let caught: unknown;

    try {
      await guard.canActivate(createContext(request));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ForbiddenException);
    const exception = caught as ForbiddenException;
    expect(exception.getStatus()).toBe(403);
    expect(exception.getResponse()).toEqual({
      code: 'FORBIDDEN',
      message: 'api key authentication is not allowed for this endpoint',
    });
    expect(JSON.stringify(exception.getResponse())).not.toContain(rawKey);
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
    expect(jwtGuard.canActivate).not.toHaveBeenCalled();
  });

  it('rejects an array-valued X-API-Key header', async () => {
    const { guard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    const request = createRequest({
      'x-api-key': ['sgk_aaaaaaaaaaaaaaaa_bbbbbbbbbbbbbbbb'],
    });

    await captureUnauthorized(guard.canActivate(createContext(request)));
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
  });

  it('rejects an empty X-API-Key header', async () => {
    const { guard, apiKeys, reflector } = createGuard();
    reflector.getAllAndOverride.mockReturnValue(false);
    const request = createRequest({ 'x-api-key': '' });

    await captureUnauthorized(guard.canActivate(createContext(request)));
    expect(apiKeys.authenticate).not.toHaveBeenCalled();
  });
});
