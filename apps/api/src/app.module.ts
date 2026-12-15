import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { PrismaModule } from './infra/prisma/prisma.module';
import { RedisModule } from './infra/redis/redis.module';
import { AuthModule } from './modules/auth/auth.module';
import { ApiKeysModule } from './modules/api-keys/api-keys.module';
import { HealthModule } from './modules/health/health.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { MeteringModule } from './modules/metering/metering.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PlansModule } from './modules/plans/plans.module';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module';
import { SecurityModule } from './modules/security/security.module';
import { StrategiesModule } from './modules/strategies/strategies.module';
import { SubscriptionsModule } from './modules/subscriptions/subscriptions.module';
import { UsersModule } from './modules/users/users.module';
import { AdminModule } from './modules/admin/admin.module';
import { BlogModule } from './modules/blog/blog.module';
import { validateEnv } from './config/env.validation';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      validate: validateEnv,
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    RedisModule,
    SecurityModule,
    PlansModule,
    SubscriptionsModule,
    PaymentsModule,
    MeteringModule,
    JobsModule,
    StrategiesModule,
    AuthModule,
    AdminModule,
    BlogModule,
    // Global guards run in module import order: AuthModule registers AuthGuard
    // first so `request.user` is populated before the rate-limit tracker runs.
    RateLimitModule,
    ApiKeysModule,
    UsersModule,
    HealthModule,
  ],
})
export class AppModule {}
