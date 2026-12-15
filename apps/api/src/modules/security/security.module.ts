import { Global, Module } from '@nestjs/common';
import { PasswordHasher } from '../auth/services/password-hasher.service';

/**
 * Small shared security primitives. Kept global so both auth flows and
 * profile/account services can verify passwords without importing AuthModule
 * (which would create a circular dependency).
 */
@Global()
@Module({
  providers: [PasswordHasher],
  exports: [PasswordHasher],
})
export class SecurityModule {}
