import {
  PaymentProvider,
  PaymentProviderError,
  type InitiatePaymentResult,
  type VerifyPaymentResult,
} from './payment-provider';

/**
 * Placeholder used when `BILLING_MODE` is not `zarinpal`. Checkout endpoints
 * return 501 before touching this provider, but the explicit failures keep the
 * interface safe if it is ever called by mistake.
 */
export class UnavailablePaymentProvider implements PaymentProvider {
  readonly name = 'unavailable';
  readonly configured = false;

  initiate(): Promise<InitiatePaymentResult> {
    return Promise.reject(new PaymentProviderError('not_configured'));
  }

  verify(): Promise<VerifyPaymentResult> {
    return Promise.reject(new PaymentProviderError('not_configured'));
  }
}
