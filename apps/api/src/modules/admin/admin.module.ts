import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JobsModule } from '../jobs/jobs.module';
import { MeteringModule } from '../metering/metering.module';
import { PaymentsModule } from '../payments/payments.module';
import { PlansModule } from '../plans/plans.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { UsersModule } from '../users/users.module';
import { AdminAuditModule } from './audit/admin-audit.module';
import { AdminAuditController } from './controllers/admin-audit.controller';
import { AdminJobsController } from './controllers/admin-jobs.controller';
import { AdminOverviewController } from './controllers/admin-overview.controller';
import { AdminPaymentsController } from './controllers/admin-payments.controller';
import { AdminPlansController } from './controllers/admin-plans.controller';
import { AdminSubscriptionsController } from './controllers/admin-subscriptions.controller';
import { AdminUsersController } from './controllers/admin-users.controller';
import { AdminAuditQueryService } from './services/admin-audit-query.service';
import { AdminJobsService } from './services/admin-jobs.service';
import { AdminOverviewService } from './services/admin-overview.service';
import { AdminPaymentsService } from './services/admin-payments.service';
import { AdminPlansService } from './services/admin-plans.service';
import { AdminSubscriptionsService } from './services/admin-subscriptions.service';
import { AdminUsersService } from './services/admin-users.service';

@Module({
  imports: [
    AdminAuditModule,
    AuthModule,
    UsersModule,
    SubscriptionsModule,
    PaymentsModule,
    PlansModule,
    JobsModule,
    MeteringModule,
  ],
  controllers: [
    AdminOverviewController,
    AdminUsersController,
    AdminSubscriptionsController,
    AdminPaymentsController,
    AdminPlansController,
    AdminJobsController,
    AdminAuditController,
  ],
  providers: [
    AdminOverviewService,
    AdminUsersService,
    AdminSubscriptionsService,
    AdminPaymentsService,
    AdminPlansService,
    AdminJobsService,
    AdminAuditQueryService,
  ],
})
export class AdminModule {}
