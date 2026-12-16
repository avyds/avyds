import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { adminMessages } from "@/lib/admin-messages";
import { ConfirmDialog } from "./confirm-dialog";

describe("ConfirmDialog", () => {
  it("requires a reason before confirming and forwards it", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    render(
      <ConfirmDialog
        open
        title={adminMessages.paymentRefundTitle}
        description={adminMessages.paymentRefundDescription}
        confirmLabel={adminMessages.paymentRefund}
        requireReason
        reasonLabel={adminMessages.paymentRefundReason}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    expect(
      screen.getByRole("dialog", {
        name: adminMessages.paymentRefundTitle,
      }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByLabelText(adminMessages.paymentRefundReason),
      ).toHaveFocus();
    });

    await user.click(
      screen.getByRole("button", { name: adminMessages.paymentRefund }),
    );

    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      adminMessages.reasonRequired,
    );

    await user.type(
      screen.getByLabelText(adminMessages.paymentRefundReason),
      "توافق با مشتری",
    );
    await user.click(
      screen.getByRole("button", { name: adminMessages.paymentRefund }),
    );

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm).toHaveBeenCalledWith("توافق با مشتری");
  });

  it("confirms without a reason when one is not required", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(
      <ConfirmDialog
        open
        title={adminMessages.userDetailEnableTitle}
        confirmLabel={adminMessages.userDetailEnable}
        onClose={vi.fn()}
        onConfirm={onConfirm}
      />,
    );

    await user.click(
      screen.getByRole("button", {
        name: adminMessages.userDetailEnable,
      }),
    );

    expect(onConfirm).toHaveBeenCalledWith("");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("renders the shared danger button styling for destructive confirms", () => {
    render(
      <ConfirmDialog
        open
        title="حذف"
        confirmLabel="حذف نهایی"
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    const confirm = screen.getByRole("button", { name: "حذف نهایی" });

    expect(confirm).toHaveClass(
      "min-h-11",
      "rounded-xl",
      "bg-danger-700",
      "disabled:cursor-not-allowed",
      "disabled:opacity-60",
    );
  });

  it("focuses the confirm control and restores focus to the trigger on close", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const trigger = <button type="button">trigger</button>;
    const { rerender } = render(trigger);

    screen.getByRole("button", { name: "trigger" }).focus();

    rerender(
      <>
        {trigger}
        <ConfirmDialog
          open
          title="t"
          confirmLabel="ok"
          onClose={onClose}
          onConfirm={vi.fn()}
        />
      </>,
    );

    const confirm = screen.getByRole("button", { name: "ok" });

    await waitFor(() => expect(confirm).toHaveFocus());

    await user.keyboard("{Escape}");

    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(trigger);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "trigger" })).toHaveFocus();
    });
  });
});
