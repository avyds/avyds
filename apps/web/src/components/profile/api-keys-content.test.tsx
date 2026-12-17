import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { profileMessages } from "@/lib/profile-messages";
import type { ApiKeyRecord } from "@/lib/profile-contracts";
import { ApiKeysContent } from "./api-keys-content";

const mocks = vi.hoisted(() => ({
  listApiKeys: vi.fn(),
  createApiKey: vi.fn(),
  revokeApiKey: vi.fn(),
}));

vi.mock("@/lib/profile-api", () => ({
  listApiKeys: mocks.listApiKeys,
  createApiKey: mocks.createApiKey,
  revokeApiKey: mocks.revokeApiKey,
}));

const apiKey: ApiKeyRecord = {
  id: "key-1",
  name: "CLI",
  prefix: "abcd1234",
  lastUsedAt: null,
  revokedAt: null,
  createdAt: "2026-12-01T10:00:00.000Z",
};

beforeEach(() => {
  mocks.listApiKeys.mockReset();
  mocks.createApiKey.mockReset();
  mocks.revokeApiKey.mockReset();
  mocks.listApiKeys.mockResolvedValue({ apiKeys: [apiKey], nextCursor: null });
  mocks.revokeApiKey.mockResolvedValue(undefined);
});

async function openRevokeDialog() {
  const user = userEvent.setup();

  render(<ApiKeysContent />);

  const trigger = await screen.findByRole("button", {
    name: profileMessages.apiKeyRevoke,
  });

  trigger.focus();
  await user.keyboard("{Enter}");

  const dialog = await screen.findByRole("dialog", {
    name: profileMessages.apiKeyRevokeTitle,
  });
  const confirm = within(dialog).getByRole("button", {
    name: profileMessages.apiKeyRevokeConfirm,
  });

  await waitFor(() => expect(confirm).toHaveFocus());

  return { user, trigger, dialog, confirm };
}

describe("ApiKeysContent", () => {
  it("exposes the API keys table as a named keyboard-scrollable region", async () => {
    render(<ApiKeysContent />);

    const region = await screen.findByRole("region", {
      name: profileMessages.apiKeysTableLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBeInTheDocument();
  });

  it("exposes the newly created key as a named keyboard-scrollable region", async () => {
    const user = userEvent.setup();

    mocks.createApiKey.mockResolvedValue({
      apiKey: {
        id: "key-new",
        name: "CLI",
        prefix: "abcd1234",
        key: "sgk_test_key_value",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
    });

    render(<ApiKeysContent />);

    await user.type(
      await screen.findByLabelText(profileMessages.apiKeyName),
      "CLI",
    );
    await user.click(
      screen.getByRole("button", { name: profileMessages.apiKeyCreate }),
    );

    const region = await screen.findByRole("region", {
      name: profileMessages.apiKeyCreatedCodeLabel,
    });

    expect(region).toHaveAttribute("tabindex", "0");
    expect(region).toHaveTextContent("sgk_test_key_value");
  });

  it("opens a dialog that announces the consequence and focuses the confirm control", async () => {
    const { dialog, confirm } = await openRevokeDialog();

    expect(dialog).toHaveAccessibleDescription(
      profileMessages.apiKeyRevokeDescription,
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
    expect(mocks.revokeApiKey).not.toHaveBeenCalled();
  });

  it("revokes the API key from the dialog and focuses the status message", async () => {
    const { user } = await openRevokeDialog();

    await user.keyboard("{Enter}");

    await waitFor(() => {
      expect(mocks.revokeApiKey).toHaveBeenCalledWith(apiKey.id);
    });

    const status = await screen.findByRole("status");

    expect(status).toHaveTextContent(profileMessages.apiKeyRevokedMessage);
    await waitFor(() => expect(status).toHaveFocus());
  });

  it("focuses the name field when creating a key without a name", async () => {
    const user = userEvent.setup();

    render(<ApiKeysContent />);

    const nameInput = await screen.findByLabelText(profileMessages.apiKeyName);

    await user.click(
      screen.getByRole("button", { name: profileMessages.apiKeyCreate }),
    );

    expect(nameInput).toHaveFocus();
    expect(
      screen.getByText(profileMessages.apiKeyNameRequired),
    ).toBeInTheDocument();
    expect(mocks.createApiKey).not.toHaveBeenCalled();
  });

  it("keeps the name error while the value is still invalid", async () => {
    const user = userEvent.setup();

    render(<ApiKeysContent />);

    const nameInput = await screen.findByLabelText(profileMessages.apiKeyName);

    await user.click(
      screen.getByRole("button", { name: profileMessages.apiKeyCreate }),
    );
    await user.type(nameInput, " ");

    expect(
      screen.getByText(profileMessages.apiKeyNameRequired),
    ).toBeInTheDocument();
    expect(nameInput).toHaveAttribute("aria-invalid", "true");
  });

  it("appends the next page when loading more", async () => {
    const user = userEvent.setup();
    const secondKey: ApiKeyRecord = {
      ...apiKey,
      id: "key-2",
      name: "CI",
    };

    mocks.listApiKeys
      .mockResolvedValueOnce({ apiKeys: [apiKey], nextCursor: "cursor-1" })
      .mockResolvedValueOnce({ apiKeys: [secondKey], nextCursor: null });

    render(<ApiKeysContent />);

    await user.click(
      await screen.findByRole("button", {
        name: profileMessages.apiKeysLoadMore,
      }),
    );

    await waitFor(() => {
      expect(mocks.listApiKeys).toHaveBeenCalledTimes(2);
    });
    expect(mocks.listApiKeys).toHaveBeenLastCalledWith({
      cursor: "cursor-1",
    });
    expect(await screen.findByText(secondKey.name)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", {
        name: profileMessages.apiKeysLoadMore,
      }),
    ).not.toBeInTheDocument();
  });
});
