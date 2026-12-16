import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import type { SessionSummary } from "@/lib/profile-contracts";
import { SessionsCard } from "./sessions-card";

const mocks = vi.hoisted(() => ({
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  logoutAllSessions: vi.fn(),
  replace: vi.fn(),
  clearSession: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  listSessions: mocks.listSessions,
  revokeSession: mocks.revokeSession,
  logoutAllSessions: mocks.logoutAllSessions,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mocks.replace }),
}));

vi.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ clearSession: mocks.clearSession }),
}));

const session: SessionSummary = {
  id: "session-1",
  userAgent: "Firefox on Linux",
  createdAt: "2026-12-01T10:00:00.000Z",
  lastUsedAt: "2026-12-16T10:00:00.000Z",
  current: false,
};

beforeEach(() => {
  mocks.listSessions.mockReset();
  mocks.revokeSession.mockReset();
  mocks.logoutAllSessions.mockReset();
  mocks.replace.mockReset();
  mocks.clearSession.mockReset();
  mocks.listSessions.mockResolvedValue({ sessions: [session] });
  mocks.revokeSession.mockResolvedValue(undefined);
  mocks.logoutAllSessions.mockResolvedValue(undefined);
});

async function openRevokeDialog() {
  const user = userEvent.setup();

  render(<SessionsCard />);

  const trigger = await screen.findByRole("button", {
    name: profileMessages.revokeSession,
  });

  trigger.focus();
  await user.keyboard("{Enter}");

  const dialog = await screen.findByRole("dialog", {
    name: profileMessages.sessionRevokeTitle,
  });
  const confirm = within(dialog).getByRole("button", {
    name: profileMessages.revokeSessionConfirm,
  });

  await waitFor(() => expect(confirm).toHaveFocus());

  return { user, trigger, dialog, confirm };
}

describe("SessionsCard", () => {
  it("opens a dialog that announces the consequence and focuses the confirm control", async () => {
    const { dialog, confirm } = await openRevokeDialog();

    expect(dialog).toHaveAccessibleDescription(
      profileMessages.sessionRevokeDescription,
    );
    expect(confirm).toHaveFocus();
  });

  it("returns focus to the trigger when the revoke dialog is canceled", async () => {
    const { user, trigger } = await openRevokeDialog();

    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(mocks.revokeSession).not.toHaveBeenCalled();
  });

  it("revokes the session from the dialog and focuses the status message", async () => {
    const { user } = await openRevokeDialog();

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(mocks.revokeSession).toHaveBeenCalledWith(session.id);
    });

    const status = await screen.findByRole("status");

    expect(status).toHaveTextContent(profileMessages.sessionRevoked);
    await waitFor(() => expect(status).toHaveFocus());
  });
});
