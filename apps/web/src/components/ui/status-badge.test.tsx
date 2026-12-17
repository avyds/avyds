import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type {
  AdminBlogPostStatus,
  AdminUserStatus,
} from "@/lib/admin-contracts";
import {
  getPaymentStatusLabel as getAdminPaymentStatusLabel,
  getSubscriptionStatusLabel as getAdminSubscriptionStatusLabel,
} from "@/lib/admin-messages";
import type {
  JobStatus,
  PaymentStatus,
  SubscriptionStatus,
} from "@/lib/contracts";
import { getJobStatusLabel } from "@/lib/messages";
import {
  getPaymentStatusLabel as getProfilePaymentStatusLabel,
  getSubscriptionStatusLabel as getProfileSubscriptionStatusLabel,
} from "@/lib/profile-messages";
import {
  STATUS_TONES,
  StatusBadge,
  statusBadgeClasses,
  statusTone,
  type StatusTone,
} from "./status-badge";

const jobStatuses: JobStatus[] = [
  "QUEUED",
  "RUNNING",
  "DONE",
  "FAILED",
  "EXPIRED",
];

const subscriptionStatuses: SubscriptionStatus[] = [
  "ACTIVE",
  "PENDING",
  "CANCELED",
  "EXPIRED",
];

const paymentStatuses: PaymentStatus[] = [
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELED",
  "REFUNDED",
];

const userStatuses: AdminUserStatus[] = [
  "ACTIVE",
  "DISABLED",
  "DELETION_REQUESTED",
];

const blogStatuses: AdminBlogPostStatus[] = [
  "DRAFT",
  "PUBLISHED",
  "ARCHIVED",
];

const allStatuses = [
  ...jobStatuses,
  ...subscriptionStatuses,
  ...paymentStatuses,
  ...userStatuses,
  ...blogStatuses,
  "REVOKED",
];

/**
 * The documented decision (design system doc, same table). Every word that
 * can appear in any area is listed once; the map has a single entry per word.
 */
const expectedTones: Array<[string, StatusTone]> = [
  ["ACTIVE", "success"],
  ["PAID", "success"],
  ["DONE", "success"],
  ["PUBLISHED", "success"],
  ["RUNNING", "info"],
  ["REFUNDED", "info"],
  ["PENDING", "warning"],
  ["FAILED", "error"],
  ["EXPIRED", "error"],
  ["DELETION_REQUESTED", "error"],
  ["QUEUED", "neutral"],
  ["CANCELED", "neutral"],
  ["DISABLED", "neutral"],
  ["REVOKED", "neutral"],
  ["DRAFT", "neutral"],
  ["ARCHIVED", "neutral"],
];

describe("status tone map", () => {
  it("covers every status of every area exactly once", () => {
    expect(new Set(allStatuses)).toEqual(
      new Set(expectedTones.map(([status]) => status)),
    );
  });

  it.each(expectedTones)("maps %s to %s", (status, tone) => {
    expect(STATUS_TONES[status as keyof typeof STATUS_TONES]).toBe(tone);
    expect(statusTone(status)).toBe(tone);
  });

  it("falls back to neutral for unknown runtime values", () => {
    expect(statusTone("UNKNOWN")).toBe("neutral");
    expect(statusBadgeClasses("UNKNOWN")).toBe(
      statusBadgeClasses("CANCELED"),
    );
  });
});

describe("StatusBadge", () => {
  it("renders one size with a decorative dot and the provided label", () => {
    render(<StatusBadge status="DONE" label="انجام شد" />);

    const badge = screen.getByText("انجام شد");

    expect(badge).toHaveAttribute("data-tone", "success");
    expect(badge).toHaveClass("text-caption", "px-2.5", "py-1");
    expect(badge.className).toBe(statusBadgeClasses("DONE"));
    expect(badge.querySelector("[aria-hidden='true']")).not.toBeNull();
  });

  it.each([
    [
      "PENDING",
      [
        getProfilePaymentStatusLabel("PENDING"),
        getAdminPaymentStatusLabel("PENDING"),
        getProfileSubscriptionStatusLabel("PENDING"),
        getAdminSubscriptionStatusLabel("PENDING"),
      ],
    ],
    [
      "EXPIRED",
      [
        getJobStatusLabel("EXPIRED"),
        getProfileSubscriptionStatusLabel("EXPIRED"),
        getAdminSubscriptionStatusLabel("EXPIRED"),
      ],
    ],
    [
      "REFUNDED",
      [
        getProfilePaymentStatusLabel("REFUNDED"),
        getAdminPaymentStatusLabel("REFUNDED"),
      ],
    ],
  ] as const)(
    "renders %s identically regardless of the area label",
    (status, labels) => {
      for (const label of labels) {
        const { container, unmount } = render(
          <StatusBadge status={status} label={label} />,
        );
        const badge = container.firstElementChild as HTMLElement;

        expect(badge).toHaveAttribute("data-tone", statusTone(status));
        expect(badge.className).toBe(statusBadgeClasses(status));
        unmount();
      }
    },
  );
});
