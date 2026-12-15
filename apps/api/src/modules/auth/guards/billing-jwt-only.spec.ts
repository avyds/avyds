import { Reflector } from '@nestjs/core';
import { JobsController } from '../../jobs/jobs.controller';
import { PaymentsController } from '../../payments/payments.controller';
import { SubscriptionsController } from '../../subscriptions/subscriptions.controller';
import { IS_JWT_ONLY_KEY } from '../auth.constants';

type Handler = (...args: never[]) => unknown;

describe('billing JWT-only wiring', () => {
  const reflector = new Reflector();

  function handler(prototype: object, name: string): Handler {
    return (prototype as Record<string, unknown>)[name] as Handler;
  }

  function isJwtOnly(target: Handler): boolean {
    return reflector.get<boolean>(IS_JWT_ONLY_KEY, target) === true;
  }

  it('restricts subscription activation to JWT sessions', () => {
    expect(
      isJwtOnly(handler(SubscriptionsController.prototype, 'create')),
    ).toBe(true);
  });

  it('keeps subscription history readable with an API key', () => {
    expect(
      isJwtOnly(handler(SubscriptionsController.prototype, 'history')),
    ).toBe(false);
  });

  it('restricts payment checkout to JWT sessions', () => {
    expect(isJwtOnly(handler(PaymentsController.prototype, 'checkout'))).toBe(
      true,
    );
  });

  it('keeps payment reads and the provider callback off JWT-only', () => {
    expect(
      isJwtOnly(handler(PaymentsController.prototype, 'listPayments')),
    ).toBe(false);
    expect(isJwtOnly(handler(PaymentsController.prototype, 'getPayment'))).toBe(
      false,
    );
    expect(isJwtOnly(handler(PaymentsController.prototype, 'callback'))).toBe(
      false,
    );
  });

  it('keeps forecast creation available to API keys', () => {
    expect(isJwtOnly(handler(JobsController.prototype, 'createForecast'))).toBe(
      false,
    );
  });
});
