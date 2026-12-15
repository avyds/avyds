export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export interface InitiatePaymentInput {
  amountToman: number;
  description: string;
  callbackUrl: string;
  orderId: string;
  email?: string;
}

export interface InitiatePaymentResult {
  authority: string;
  redirectUrl: string;
}

export interface VerifyPaymentInput {
  authority: string;
  amountToman: number;
}

export interface VerifyPaymentResult {
  ok: boolean;
  code: number;
  refId: string | null;
  cardPan?: string;
}

export interface PaymentProvider {
  readonly name: string;
  readonly configured: boolean;
  initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  verify(input: VerifyPaymentInput): Promise<VerifyPaymentResult>;
}

/**
 * Provider failures carry only a safe code. Raw response bodies, merchant ids
 * and payment amounts are never logged or exposed through the API.
 */
export class PaymentProviderError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'PaymentProviderError';
  }
}
