import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminApi } from "@/lib/admin-api";
import type { AdminAuditEntry } from "@/lib/admin-contracts";
import { adminMessages } from "@/lib/admin-messages";
import { AdminAuditPage } from "./audit-page";

vi.mock("@/lib/admin-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/admin-api")>();

  return {
    ...actual,
    adminApi: {
      ...actual.adminApi,
      listAudit: vi.fn(),
    },
  };
});

const listAuditMock = vi.mocked(adminApi.listAudit);

const entry: AdminAuditEntry = {
  id: "audit-1",
  actorUserId: "admin-1",
  actorEmail: "admin@example.com",
  action: "USER_ROLE_CHANGED",
  targetType: "USER",
  targetId: "user-1",
  metadata: { role: "ADMIN" },
  requestId: "request-1",
  createdAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  listAuditMock.mockReset();
  listAuditMock.mockResolvedValue({ items: [entry], nextCursor: null });
});

describe("AdminAuditPage metadata", () => {
  it("exposes the metadata JSON as a named keyboard-scrollable region", async () => {
    const user = userEvent.setup();

    render(<AdminAuditPage />);

    await user.click(
      await screen.findByRole("button", {
        name: adminMessages.auditViewMetadata,
      }),
    );

    const region = await screen.findByRole("region", {
      name: adminMessages.auditMetadataTitle,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveClass("overflow-x-auto");
  });
});
