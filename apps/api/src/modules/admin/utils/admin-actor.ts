import { UnauthorizedException } from '@nestjs/common';
import type { AuditActor } from '../audit/admin-audit.service';
import type { AuthenticatedUser } from '../../auth/auth.types';

export function requireAdminActor(
  user: AuthenticatedUser | undefined,
): AuditActor {
  if (!user) {
    throw new UnauthorizedException({
      code: 'UNAUTHORIZED',
      message: 'authentication required',
    });
  }

  return { id: user.id, email: user.email };
}
