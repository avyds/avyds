import {
  PaymentProvider,
  PaymentProviderError,
  type InitiatePaymentInput,
  type InitiatePaymentResult,
  type VerifyPaymentInput,
  type VerifyPaymentResult,
} from './payment-provider';

const SANDBOX_BASE_URL = 'https://sandbox.zarinpal.com';
const PRODUCTION_BASE_URL = 'https://payment.zarinpal.com';
const REQUEST_TIMEOUT_MS = 10_000;
const REQUEST_PATH = '/pg/v4/payment/request.json';
const VERIFY_PATH = '/pg/v4/payment/verify.json';
const START_PAY_PATH = '/pg/StartPay';

const SUCCESS_CODE = 100;
const ALREADY_VERIFIED_CODE = 101;

export interface ZarinpalConfig {
  merchantId: string;
  sandbox: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return Number(value);
  }

  return null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function providerErrorFromResponse(payload: unknown): PaymentProviderError {
  if (isRecord(payload)) {
    const errors = payload.errors;
    const first = Array.isArray(errors)
      ? errors[0]
      : isRecord(errors)
        ? errors
        : undefined;

    if (isRecord(first)) {
      const code = readNumber(first.code);
      return new PaymentProviderError(
        code === null ? 'zarinpal_error' : `zarinpal_${code}`,
      );
    }
  }

  return new PaymentProviderError('invalid_response');
}

function readProviderErrorCode(code: string): number | null {
  const match = /^zarinpal_(-?\d+)$/.exec(code);

  return match ? Number(match[1]) : null;
}

export class ZarinpalPaymentProvider implements PaymentProvider {
  readonly name = 'zarinpal';
  readonly configured: boolean;

  private readonly merchantId: string;
  private readonly baseUrl: string;

  constructor(config: ZarinpalConfig) {
    this.merchantId = config.merchantId.trim();
    this.configured = this.merchantId.length > 0;
    this.baseUrl = config.sandbox ? SANDBOX_BASE_URL : PRODUCTION_BASE_URL;
  }

  async initiate(input: InitiatePaymentInput): Promise<InitiatePaymentResult> {
    if (!this.configured) {
      throw new PaymentProviderError('not_configured');
    }

    const data = await this.post(REQUEST_PATH, {
      merchant_id: this.merchantId,
      amount: input.amountToman,
      currency: 'IRT',
      description: input.description,
      callback_url: input.callbackUrl,
      metadata: {
        order_id: input.orderId,
        ...(input.email ? { email: input.email } : {}),
      },
    });

    const code = readNumber(data.code);
    const authority = readString(data.authority);

    if (code !== SUCCESS_CODE) {
      throw new PaymentProviderError(
        code === null ? 'invalid_response' : `zarinpal_${code}`,
      );
    }

    if (authority === null) {
      throw new PaymentProviderError('invalid_response');
    }

    return {
      authority,
      redirectUrl: `${this.baseUrl}${START_PAY_PATH}/${encodeURIComponent(
        authority,
      )}`,
    };
  }

  async verify(input: VerifyPaymentInput): Promise<VerifyPaymentResult> {
    if (!this.configured) {
      throw new PaymentProviderError('not_configured');
    }

    let data: Record<string, unknown>;

    try {
      data = await this.post(VERIFY_PATH, {
        merchant_id: this.merchantId,
        amount: input.amountToman,
        authority: input.authority,
      });
    } catch (error) {
      if (error instanceof PaymentProviderError) {
        const providerCode = readProviderErrorCode(error.code);

        if (providerCode !== null) {
          return { ok: false, code: providerCode, refId: null };
        }
      }

      throw error;
    }

    const code = readNumber(data.code);

    if (code === null) {
      throw providerErrorFromResponse({ data });
    }

    const refNumber = readNumber(data.ref_id);
    const refId =
      readString(data.ref_id) ??
      (refNumber === null ? null : String(refNumber));

    if (refId !== null && refId.length > 64) {
      throw new PaymentProviderError('invalid_ref_id');
    }

    return {
      ok: code === SUCCESS_CODE || code === ALREADY_VERIFIED_CODE,
      code,
      refId,
      cardPan: readString(data.card_pan) ?? undefined,
    };
  }

  private async post(
    path: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    let response: Response;

    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new PaymentProviderError('network_error');
    }

    let payload: unknown;

    try {
      payload = (await response.json()) as unknown;
    } catch {
      throw new PaymentProviderError(`invalid_http_${response.status}`);
    }

    if (
      !isRecord(payload) ||
      !isRecord(payload.data) ||
      !('code' in payload.data)
    ) {
      throw providerErrorFromResponse(payload);
    }

    return payload.data;
  }
}
