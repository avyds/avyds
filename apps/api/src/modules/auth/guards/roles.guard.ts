import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { ROLES_KEY } from '../decorators/roles.decorator';

function forbidden(message: string): ForbiddenException {
  return new ForbiddenException({
    code: 'FORBIDDEN',
    message,
  });
}

/**
 * Role-based authorization for admin surfaces.
 *
 * The role is read from Postgres instead of the access token because tokens
 * are intentionally short-lived but role changes (especially demotions) must
 * not leave a stale admin window. The guard is a no-op unless `@Roles()` is
 * present, so ordinary user endpoints keep their current stateless path.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!required || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    const record = await this.prisma.user.findUnique({
      where: { id: user.id },
      select: { role: true, disabledAt: true },
    });

    if (!record) {
      throw new UnauthorizedException({
        code: 'UNAUTHORIZED',
        message: 'authentication required',
      });
    }

    if (record.disabledAt !== null) {
      throw forbidden('account is disabled');
    }

    if (!required.includes(record.role)) {
      throw forbidden('admin access required');
    }

    return true;
  }
}
