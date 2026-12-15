import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-client";
import type {
  ActivateSubscriptionResponse,
  PlanSummary,
  PublicUser,
  SubscriptionSummary,
  UsageSummary,
} from "@/lib/contracts";
import { messages } from "@/lib/messages";
import { PlansContent } from "./plans-content";

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
}));

vi.mock("@/lib/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/api-client")>();

  return {
    ...actual,
    apiFetch: mocks.apiFetch,
  };
});

const user: PublicUser = {
  id: "user-1",
  email: "user@example.com",
  displayName: null,
  role: "USER",
  emailVerifiedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2026-01-01T00:00:00.000Z",
};

const freePlan: PlanSummary = {
  id: "free",
  name: "Free",
  monthlyJobQuota: 20,
  dailyJobQuota: 5,
  maxCandles: 1000,
  maxConcurrentJobs: 2,
  allowedAnalyses: ["technical", "fundamental", "candle", "indicator"],
  allowedMethods: ["ml", "dl"],
  priceToman: 0,
  currency: "IRT",
};

const proPlan: PlanSummary = {
  id: "pro",
  name: "Pro",
  monthlyJobQuota: 500,
  dailyJobQuota: 50,
  maxCandles: 5000,
  maxConcurrentJobs: 5,
  allowedAnalyses: ["technical", "indicator"],
  allowedMethods: ["ml", "dl"],
  priceToman: 190000,
  currency: "IRT",
};

const freeSubscription: SubscriptionSummary = {
  id: "sub-free",
  status: "ACTIVE",
  currentPeriodStart: "2026-11-15T00:00:00.000Z",
  currentPeriodEnd: "2026-12-15T00:00:00.000Z",
  planName: "Free",
  plan: freePlan,
};

const proSubscription: SubscriptionSummary = {
  id: "sub-pro",
  status: "ACTIVE",
  currentPeriodStart: "2026-11-01T00:00:00.000Z",
  currentPeriodEnd: "2026-12-01T00:00:00.000Z",
  planName: "Pro",
  plan: proPlan,
};

const freeUsage: UsageSummary = {
  planId: "free",
  periodStart: freeSubscription.currentPeriodStart,
  periodEnd: freeSubscription.currentPeriodEnd,
  daily: { used: 0, limit: 5, resetsAt: "2026-11-16T00:00:00.000Z" },
  monthly: { used: 2, limit: 20 },
  concurrent: { used: 0, limit: 2 },
  maxCandles: 1000,
};

const proUsage: UsageSummary = {
  planId: "pro",
  periodStart: proSubscription.currentPeriodStart,
  periodEnd: proSubscription.currentPeriodEnd,
  daily: { used: 1, limit: 50, resetsAt: "2026-11-16T00:00:00.000Z" },
  monthly: { used: 10, limit: 500 },
  concurrent: { used: 1, limit: 5 },
  maxCandles: 5000,
};

interface MockLoadOptions {
  plans?: PlanSummary[];
  subscription?: SubscriptionSummary | null;
  usage?: UsageSummary;
}

function mockLoad(options: MockLoadOptions = {}): void {
  const {
    plans = [freePlan, proPlan],
    subscription = freeSubscription,
    usage = freeUsage,
  } = options;

  mocks.apiFetch.mockImplementation((path: string) => {
    if (path === "/plans") {
      return Promise.resolve({ plans });
    }

    if (path === "/me") {
      return Promise.resolve({ user, subscription });
    }

    if (path === "/me/usage") {
      return Promise.resolve(usage);
    }

    return Promise.reject(new Error(`unexpected path: ${path}`));
  });
}

function getCalls(path: string) {
  return mocks.apiFetch.mock.calls.filter(([callPath]) => callPath === path);
}

beforeEach(() => {
  mocks.apiFetch.mockReset();
});

describe("PlansContent", () => {
  it("shows the initial loading state", () => {
    mocks.apiFetch.mockReturnValue(new Promise(() => {}));

    render(<PlansContent />);

    expect(
      screen.getByRole("heading", { name: messages.plans }),
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(messages.loading);
  });

  it("loads plans, the current subscription, and usage in parallel", async () => {
    mockLoad({ subscription: freeSubscription });

    render(<PlansContent />);

    expect(
      await screen.findByRole("heading", { name: messages.planFree }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.planPro }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.plansListTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: messages.plansUsageTitle }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.plansCurrentBadge, { selector: "span" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("article", { name: messages.planFree }),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.getByText(messages.plansCurrentPeriod)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: messages.plansCurrentButton }),
    ).toBeDisabled();
    expect(getCalls("/plans")).toHaveLength(1);
    expect(getCalls("/me")).toHaveLength(1);
    expect(getCalls("/me/usage")).toHaveLength(1);
    expect(mocks.apiFetch).toHaveBeenCalledWith("/plans", {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.apiFetch).toHaveBeenCalledWith("/me", {
      signal: expect.any(AbortSignal),
    });
    expect(mocks.apiFetch).toHaveBeenCalledWith("/me/usage", {
      signal: expect.any(AbortSignal),
    });
  });

  it("offers a 30-day renewal for the current paid plan", async () => {
    mockLoad({ subscription: proSubscription });

    render(<PlansContent />);

    expect(
      await screen.findByRole("button", { name: messages.plansRenewPaid }),
    ).toBeEnabled();
  });

  it("activates the free plan, refreshes usage, and updates the current plan", async () => {
    const userEventInstance = userEvent.setup();
    let usageCalls = 0;

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({ plans: [freePlan, proPlan] });
      }

      if (path === "/me") {
        return Promise.resolve({ user, subscription: proSubscription });
      }

      if (path === "/me/usage") {
        usageCalls += 1;
        return Promise.resolve(usageCalls === 1 ? proUsage : freeUsage);
      }

      if (path === "/subscriptions") {
        return Promise.resolve({ subscription: freeSubscription });
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<PlansContent />);

    await userEventInstance.click(
      await screen.findByRole("button", { name: messages.plansActivateFree }),
    );

    expect(
      await screen.findByText(messages.plansActivationSuccess),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: messages.plansCurrentButton }),
    ).toBeDisabled();
    expect(usageCalls).toBe(2);

    const activationCalls = getCalls("/subscriptions");

    expect(activationCalls).toHaveLength(1);
    expect(activationCalls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ planId: "free" }),
    });
  });

  it("prevents double activation and shows the busy free button", async () => {
    let resolveActivation:
      | ((value: ActivateSubscriptionResponse) => void)
      | undefined;
    const pendingActivation = new Promise<ActivateSubscriptionResponse>(
      (resolve) => {
        resolveActivation = resolve;
      },
    );

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({ plans: [freePlan, proPlan] });
      }

      if (path === "/me") {
        return Promise.resolve({ user, subscription: proSubscription });
      }

      if (path === "/me/usage") {
        return Promise.resolve(proUsage);
      }

      if (path === "/subscriptions") {
        return pendingActivation;
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<PlansContent />);

    const freeButton = await screen.findByRole("button", {
      name: messages.plansActivateFree,
    });

    await act(async () => {
      fireEvent.click(freeButton);
      fireEvent.click(freeButton);
      await Promise.resolve();
      await Promise.resolve();
    });

    const busyButton = screen.getByRole("button", {
      name: messages.plansActivating,
    });

    expect(busyButton).toBeDisabled();
    expect(busyButton).toHaveAttribute("aria-busy", "true");
    expect(getCalls("/subscriptions")).toHaveLength(1);

    await act(async () => {
      resolveActivation?.({ subscription: freeSubscription });
      await Promise.resolve();
    });
  });

  it("creates a Zarinpal checkout for a paid plan and redirects", async () => {
    const userEventInstance = userEvent.setup();
    const navigate = vi.fn();

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({ plans: [freePlan, proPlan] });
      }

      if (path === "/me") {
        return Promise.resolve({ user, subscription: freeSubscription });
      }

      if (path === "/me/usage") {
        return Promise.resolve(freeUsage);
      }

      if (path === "/payments/checkout") {
        return Promise.resolve({
          payment: {
            id: "payment-1",
            status: "PENDING",
            amountToman: 190000,
            currency: "IRT",
            redirectUrl:
              "https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000000001",
          },
        });
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<PlansContent navigate={navigate} />);

    await userEventInstance.click(
      await screen.findByRole("button", { name: messages.plansBuyPaid }),
    );

    expect(getCalls("/subscriptions")).toHaveLength(0);

    const checkoutCalls = getCalls("/payments/checkout");

    expect(checkoutCalls).toHaveLength(1);
    expect(checkoutCalls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ planId: "pro" }),
    });
    expect(navigate).toHaveBeenCalledWith(
      "https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000000001",
    );
  });

  it("shows a safe message when Zarinpal checkout fails", async () => {
    const userEventInstance = userEvent.setup();
    const navigate = vi.fn();

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({ plans: [freePlan, proPlan] });
      }

      if (path === "/me") {
        return Promise.resolve({ user, subscription: freeSubscription });
      }

      if (path === "/me/usage") {
        return Promise.resolve(freeUsage);
      }

      if (path === "/payments/checkout") {
        return Promise.reject(
          new ApiError(502, "PAYMENT_PROVIDER_ERROR", "raw gateway message"),
        );
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<PlansContent navigate={navigate} />);

    await userEventInstance.click(
      await screen.findByRole("button", { name: messages.plansBuyPaid }),
    );

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(
      messages.plansActivationPaymentProviderError,
    );
    expect(alert).not.toHaveTextContent("raw gateway message");
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each([
    {
      query: "?payment=success",
      expected: messages.plansPaymentSuccess,
    },
    {
      query: "?payment=success&ref=201",
      expected: messages.plansPaymentSuccessWithRef("201"),
    },
    {
      query: "?payment=canceled",
      expected: messages.plansPaymentCanceled,
    },
    {
      query: "?payment=failed",
      expected: messages.plansPaymentFailed,
    },
  ])(
    "shows the payment callback message for $query",
    async ({ query, expected }) => {
      mockLoad({ subscription: freeSubscription });

      render(<PlansContent initialSearch={query} />);

      expect(await screen.findByText(expected)).toBeInTheDocument();
    },
  );

  it("shows a Persian load error and retries all three endpoints", async () => {
    const userEventInstance = userEvent.setup();

    mocks.apiFetch.mockRejectedValue(new Error("server exploded"));

    render(<PlansContent />);

    const alert = await screen.findByRole("alert");

    expect(alert).toHaveTextContent(messages.plansLoadError);
    expect(alert).not.toHaveTextContent("server exploded");

    mockLoad({ subscription: freeSubscription });

    await userEventInstance.click(
      screen.getByRole("button", { name: messages.retry }),
    );

    expect(
      await screen.findByRole("heading", { name: messages.planFree }),
    ).toBeInTheDocument();
    expect(getCalls("/plans")).toHaveLength(2);
    expect(getCalls("/me")).toHaveLength(2);
    expect(getCalls("/me/usage")).toHaveLength(2);
  });

  const activationErrorCases = [
    {
      name: "payment unavailable",
      error: new ApiError(
        501,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
        "raw server message",
      ),
      expected: messages.plansActivationPaymentUnavailable,
    },
    {
      name: "plan not found",
      error: new ApiError(404, "NOT_FOUND", "raw server message"),
      expected: messages.plansActivationPlanNotFound,
    },
    {
      name: "conflict",
      error: new ApiError(409, "CONFLICT", "raw server message"),
      expected: messages.plansActivationConflict,
    },
    {
      name: "unauthorized",
      error: new ApiError(401, "UNAUTHORIZED", "raw server message"),
      expected: messages.plansActivationUnauthorized,
    },
    {
      name: "network",
      error: new ApiError(0, "NETWORK_ERROR", "raw server message"),
      expected: messages.plansActivationNetworkError,
    },
  ];

  it.each(activationErrorCases)(
    "maps $name activation errors without exposing the server message",
    async ({ error, expected }) => {
      const userEventInstance = userEvent.setup();

      mocks.apiFetch.mockImplementation((path: string) => {
        if (path === "/plans") {
          return Promise.resolve({ plans: [freePlan, proPlan] });
        }

        if (path === "/me") {
          return Promise.resolve({ user, subscription: proSubscription });
        }

        if (path === "/me/usage") {
          return Promise.resolve(proUsage);
        }

        if (path === "/subscriptions") {
          return Promise.reject(error);
        }

        return Promise.reject(new Error(`unexpected path: ${path}`));
      });

      render(<PlansContent />);

      await userEventInstance.click(
        await screen.findByRole("button", {
          name: messages.plansActivateFree,
        }),
      );

      const alert = await screen.findByRole("alert");

      expect(alert).toHaveTextContent(expected);
      expect(alert).not.toHaveTextContent("raw server message");
      expect(
        screen.queryByText(messages.plansActivationSuccess),
      ).not.toBeInTheDocument();
    },
  );

  it("shows an empty state when no plans are returned", async () => {
    mockLoad({ plans: [], subscription: null, usage: freeUsage });

    render(<PlansContent />);

    expect(await screen.findByText(messages.plansEmpty)).toBeInTheDocument();
    expect(screen.queryByText(messages.plansCurrentBadge)).not.toBeInTheDocument();
  });

  it("keeps the success message when the usage refresh fails", async () => {
    const userEventInstance = userEvent.setup();
    let usageCalls = 0;

    mocks.apiFetch.mockImplementation((path: string) => {
      if (path === "/plans") {
        return Promise.resolve({ plans: [freePlan, proPlan] });
      }

      if (path === "/me") {
        return Promise.resolve({ user, subscription: proSubscription });
      }

      if (path === "/me/usage") {
        usageCalls += 1;

        if (usageCalls === 1) {
          return Promise.resolve(proUsage);
        }

        return Promise.reject(
          new ApiError(0, "NETWORK_ERROR", "raw usage message"),
        );
      }

      if (path === "/subscriptions") {
        return Promise.resolve({ subscription: freeSubscription });
      }

      return Promise.reject(new Error(`unexpected path: ${path}`));
    });

    render(<PlansContent />);

    await userEventInstance.click(
      await screen.findByRole("button", { name: messages.plansActivateFree }),
    );

    expect(
      await screen.findByText(messages.plansActivationSuccess),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(messages.plansUsageRefreshError),
    ).toBeInTheDocument();
    expect(
      screen.getByText(messages.plansActivationSuccess),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(messages.plansActivationError),
    ).not.toBeInTheDocument();
    expect(usageCalls).toBe(2);
  });
});
