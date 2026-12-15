import { SetMetadata } from '@nestjs/common';
import { IS_JWT_ONLY_KEY } from '../auth.constants';

/**
 * Restricts a handler or controller to bearer JWT authentication. API keys are
 * long-lived credentials intended for machine consumers, so key-management
 * endpoints must not be reachable with an API key: a leaked key must not be
 * able to mint replacement keys and outlive revocation.
 */
export const JwtOnly = () => SetMetadata(IS_JWT_ONLY_KEY, true);
