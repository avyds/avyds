import { PaymentProviderError, type PaymentProvider } from './payment-provider';
import { ZarinpalPaymentProvider } from './zarinpal-payment.provider';

const MERCHANT_ID = '11111111-1111-4111-8111-111111111111';

function jsonResponse(payload: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(payload),
  } as Response;
}

function createProvider(
  overrides: Partial<{ merchantId: string; sandbox: boolean }> = {},
): PaymentProvider {
  return new ZarinpalPaymentProvider({
    merchantId: MERCHANT_ID,
    sandbox: true,
    ...overrides,
  });
}

describe('ZarinpalPaymentProvider', () => {
  let fetchMock: jest.Mock;
  const originalFetch = global.fetch;

  beforeEach(() => {
    fetchMock = jest.fn();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('is not configured without a merchant id', async () => {
    const provider = createProvider({ merchantId: '   ' });

    expect(provider.configured).toBe(false);
    await expect(
      provider.initiate({
        amountToman: 190000,
        description: 'Pro',
        callbackUrl: 'https://example.com/callback',
        orderId: 'payment-1',
      }),
    ).rejects.toMatchObject({ code: 'not_configured' });
  });

  it('creates a sandbox payment request with IRT amount', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {
          code: 100,
          message: 'Success',
          authority: 'S00000000000000000000000000000000001',
        },
        errors: [],
      }),
    );

    const provider = createProvider();
    const result = await provider.initiate({
      amountToman: 190000,
      description: 'خرید پلن Pro',
      callbackUrl: 'https://example.com/api/payments/callback',
      orderId: 'payment-1',
      email: 'user@example.com',
    });

    expect(result).toEqual({
      authority: 'S00000000000000000000000000000000001',
      redirectUrl:
        'https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000000001',
    });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://sandbox.zarinpal.com/pg/v4/payment/request.json',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Accept: 'application/json',
          'Content-Type': 'application/json',
        }),
      }),
    );

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      merchant_id: MERCHANT_ID,
      amount: 190000,
      currency: 'IRT',
      description: 'خرید پلن Pro',
      callback_url: 'https://example.com/api/payments/callback',
      metadata: {
        order_id: 'payment-1',
        email: 'user@example.com',
      },
    });
  });

  it('uses the production host when sandbox is false', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { code: 100, authority: 'A00000000000000000000000000000000001' },
        errors: [],
      }),
    );

    await createProvider({ sandbox: false }).initiate({
      amountToman: 190000,
      description: 'Pro',
      callbackUrl: 'https://example.com/callback',
      orderId: 'payment-1',
    });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://payment.zarinpal.com/pg/v4/payment/request.json',
    );
  });

  it('rejects a provider error response without exposing its body', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {},
        errors: [{ code: -9, message: 'validation error' }],
      }),
    );

    await expect(
      createProvider().initiate({
        amountToman: 190000,
        description: 'Pro',
        callbackUrl: 'https://example.com/callback',
        orderId: 'payment-1',
      }),
    ).rejects.toMatchObject({ code: 'zarinpal_-9' });
  });

  it('verifies code 100 and 101 as success', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: { code: 100, ref_id: 201, card_pan: '502229******5995' },
          errors: [],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: { code: 101, ref_id: 201 },
          errors: [],
        }),
      );

    const provider = createProvider();

    await expect(
      provider.verify({
        authority: 'S00000000000000000000000000000000001',
        amountToman: 190000,
      }),
    ).resolves.toEqual({
      ok: true,
      code: 100,
      refId: '201',
      cardPan: '502229******5995',
    });

    await expect(
      provider.verify({
        authority: 'S00000000000000000000000000000000001',
        amountToman: 190000,
      }),
    ).resolves.toEqual({
      ok: true,
      code: 101,
      refId: '201',
      cardPan: undefined,
    });

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(init.body as string)).toEqual({
      merchant_id: MERCHANT_ID,
      amount: 190000,
      authority: 'S00000000000000000000000000000000001',
    });
  });

  it('returns ok=false for a rejected verification code', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: {},
        errors: { code: -51, message: 'session is not paid' },
      }),
    );

    await expect(
      createProvider().verify({
        authority: 'S00000000000000000000000000000000001',
        amountToman: 190000,
      }),
    ).resolves.toEqual({
      ok: false,
      code: -51,
      refId: null,
      cardPan: undefined,
    });
  });

  it('rejects an oversized reference id instead of failing in the database', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        data: { code: 100, ref_id: '9'.repeat(65) },
        errors: [],
      }),
    );

    await expect(
      createProvider().verify({
        authority: 'S00000000000000000000000000000000001',
        amountToman: 190000,
      }),
    ).rejects.toMatchObject({ code: 'invalid_ref_id' });
  });

  it('maps network failures to a safe provider error', async () => {
    fetchMock.mockRejectedValue(new Error('socket hang up merchant=secret'));

    await expect(
      createProvider().verify({
        authority: 'S00000000000000000000000000000000001',
        amountToman: 190000,
      }),
    ).rejects.toBeInstanceOf(PaymentProviderError);
  });
});
