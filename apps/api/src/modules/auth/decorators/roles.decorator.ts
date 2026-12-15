import { SetMetadata } from '@nestjs/common';
import type { UserRole } from '@prisma/client';

export const ROLES_KEY = 'roles';

/**
 * Restricts a handler or controller to the given platform roles. The global
 * RolesGuard reads the role from Postgres for every matched request, so a role
 * change takes effect immediately without waiting for an access token to
 * expire.
 */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
