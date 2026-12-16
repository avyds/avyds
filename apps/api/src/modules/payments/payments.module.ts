import { Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PlansModule } from '../plans/plans.module';
import { SubscriptionsModule } from '../subscriptions/subscriptions.module';
import { PAYMENT_PROVIDER } from './payment-provider';
import { PaymentsController } from './payments.controller';
import { PaymentsReconciliationSweeper } from './payments-reconciliation.sweeper';
import { PaymentsService } from './payments.service';
import { UnavailablePaymentProvider } from './unavailable-payment.provider';
import { ZarinpalPaymentProvider } from './zarinpal-payment.provider';

@Module({
  imports: [PlansModule, SubscriptionsModule],
  controllers: [PaymentsController],
  providers: [
    PaymentsService,
    PaymentsReconciliationSweeper,
    {
      provide: Logger,
      useFactory: () => new Logger('PaymentsModule'),
    },
    {
      provide: PAYMENT_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        if (config.getOrThrow<string>('BILLING_MODE') !== 'zarinpal') {
          return new UnavailablePaymentProvider();
        }

        return new ZarinpalPaymentProvider({
          merchantId: config.getOrThrow<string>('ZARINPAL_MERCHANT_ID'),
          sandbox: config.getOrThrow<boolean>('ZARINPAL_SANDBOX'),
        });
      },
    },
  ],
})
export class PaymentsModule {}
