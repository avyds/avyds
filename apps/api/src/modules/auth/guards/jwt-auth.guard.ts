import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { ACCESS_TOKEN_TYPE, IS_PUBLIC_KEY } from '../auth.constants';
import type { AccessTokenPayload } from '../auth.types';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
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
    const token = this.extractBearerToken(request.headers.authorization);

    if (!token) {
      throw this.unauthorized();
    }

    let payload: AccessTokenPayload;

    try {
      payload = await this.jwtService.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw this.unauthorized();
    }

    if (
      payload.type !== ACCESS_TOKEN_TYPE ||
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      typeof payload.email !== 'string' ||
      payload.email.length === 0
    ) {
      throw this.unauthorized();
    }

    const account = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { disabledAt: true, deletionRequestedAt: true },
    });

    if (!account) {
      throw this.unauthorized();
    }

    if (account.disabledAt !== null || account.deletionRequestedAt !== null) {
      throw new ForbiddenException({
        code: 'ACCOUNT_DISABLED',
        message: 'account is disabled',
      });
    }

    request.user = {
      id: payload.sub,
      email: payload.email,
    };

    return true;
  }

  private extractBearerToken(header: string | undefined): string | undefined {
    if (typeof header !== 'string') {
      return undefined;
    }

    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    return match?.[1];
  }

  private unauthorized(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'UNAUTHORIZED',
      message: 'authentication required',
    });
  }
}
