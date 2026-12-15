import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiSecurity } from '@nestjs/swagger';

/**
 * Documents a route that accepts either a Bearer JWT or an X-API-Key.
 * The two schemes are alternatives, so OpenAPI emits them as separate
 * security requirements (OR semantics).
 */
export function ApiAuth(): MethodDecorator & ClassDecorator {
  return applyDecorators(ApiBearerAuth('bearer'), ApiSecurity('api-key'));
}

/**
 * Documents a route that only accepts a Bearer JWT. Key-management endpoints
 * use this so the published contract matches the runtime `@JwtOnly()` guard.
 */
export function ApiJwtAuth(): MethodDecorator & ClassDecorator {
  return ApiBearerAuth('bearer');
}
