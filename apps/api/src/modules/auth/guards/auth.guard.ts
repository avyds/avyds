import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { ApiKeysService } from '../../api-keys/api-keys.service';
import { IS_JWT_ONLY_KEY, IS_PUBLIC_KEY } from '../auth.constants';
import { JwtAuthGuard } from './jwt-auth.guard';

/**
 * Global authentication entry point. A request may authenticate with either a
 * bearer access token or an X-API-Key, never both. Public handlers bypass all
 * authentication checks.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly jwtAuthGuard: JwtAuthGuard,
    private readonly apiKeysService: ApiKeysService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const apiKeyHeader = request.headers['x-api-key'];
    const hasApiKey = apiKeyHeader !== undefined;
    const hasAuthorization =
      typeof request.headers.authorization === 'string' &&
      request.headers.authorization.trim().length > 0;

    if (hasApiKey && hasAuthorization) {
      throw this.unauthorized();
    }

    const isJwtOnly = this.reflector.getAllAndOverride<boolean>(
      IS_JWT_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (hasApiKey && isJwtOnly) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'api key authentication is not allowed for this endpoint',
      });
    }

    if (hasApiKey) {
      if (typeof apiKeyHeader !== 'string' || apiKeyHeader.length === 0) {
        throw this.unauthorized();
      }

      const user = await this.apiKeysService.authenticate(apiKeyHeader);

      if (!user) {
        throw this.unauthorized();
      }

      request.user = {
        id: user.id,
        email: user.email,
      };

      return true;
    }

    return this.jwtAuthGuard.canActivate(context);
  }

  private unauthorized(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'UNAUTHORIZED',
      message: 'authentication required',
    });
  }
}
