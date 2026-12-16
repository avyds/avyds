import type { PaymentStatus, SubscriptionStatus } from "@/lib/contracts";
import { profileMessages } from "@/lib/profile-messages";

const paymentStatusLabels: Record<PaymentStatus, string> = {
  PENDING: profileMessages.paymentStatusPending,
  PAID: profileMessages.paymentStatusPaid,
  FAILED: profileMessages.paymentStatusFailed,
  CANCELED: profileMessages.paymentStatusCanceled,
  REFUNDED: profileMessages.paymentStatusRefunded,
};

const paymentStatusClasses: Record<PaymentStatus, string> = {
  PENDING: "bg-warning-100 text-warning-900",
  PAID: "bg-success-100 text-success-900",
  FAILED: "bg-danger-100 text-danger-800",
  CANCELED: "bg-canvas text-muted",
  REFUNDED: "bg-info-100 text-info-900",
};

const subscriptionStatusLabels: Record<SubscriptionStatus, string> = {
  ACTIVE: profileMessages.subscriptionStatusActive,
  PENDING: profileMessages.subscriptionStatusPending,
  CANCELED: profileMessages.subscriptionStatusCanceled,
  EXPIRED: profileMessages.subscriptionStatusExpired,
};

const subscriptionStatusClasses: Record<SubscriptionStatus, string> = {
  ACTIVE: "bg-success-100 text-success-900",
  PENDING: "bg-warning-100 text-warning-900",
  CANCELED: "bg-canvas text-muted",
  EXPIRED: "bg-danger-100 text-danger-800",
};

export function getPaymentStatusLabel(status: PaymentStatus): string {
  return paymentStatusLabels[status] ?? status;
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-bold ${paymentStatusClasses[status] ?? "bg-canvas text-muted"}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {getPaymentStatusLabel(status)}
    </span>
  );
}

export function SubscriptionStatusBadge({
  status,
}: {
  status: SubscriptionStatus;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-bold ${subscriptionStatusClasses[status] ?? "bg-canvas text-muted"}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {subscriptionStatusLabels[status] ?? status}
    </span>
  );
}

export function getCurrencyLabel(currency: string): string {
  if (currency === "IRT") {
    return "تومان";
  }

  if (currency === "IRR") {
    return "ریال";
  }

  return currency;
}
