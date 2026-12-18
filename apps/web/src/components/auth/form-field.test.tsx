import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { messages } from "@/lib/messages";
import { FormField } from "./form-field";

describe("FormField", () => {
  it("toggles password visibility and updates the accessible label", async () => {
    const user = userEvent.setup();

    render(
      <FormField
        label="Password"
        name="password"
        type="password"
        value=""
        onChange={() => {}}
      />,
    );

    const input = screen.getByLabelText("Password") as HTMLInputElement;
    expect(input.type).toBe("password");

    const showButton = screen.getByRole("button", {
      name: messages.showPassword,
    });

    await user.click(showButton);

    expect(input.type).toBe("text");
    expect(
      screen.getByRole("button", { name: messages.hidePassword }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(
      screen.getByRole("button", { name: messages.hidePassword }),
    );

    expect(input.type).toBe("password");
  });

  it("keeps one stable error slot wired through aria-describedby", () => {
    const { rerender } = render(
      <FormField
        label="Email"
        name="email"
        type="email"
        value=""
        hint="Use your work email"
        onChange={() => {}}
      />,
    );

    const input = screen.getByLabelText("Email");
    const hint = screen.getByText("Use your work email");
    const slot = screen.getByRole("alert");

    // One line on wide fields, two lines reserved while the field is narrow
    // enough for a message to wrap.
    expect(slot).toHaveClass("min-h-[2.5rem]");
    expect(slot).toHaveClass("@min-[32rem]:min-h-[1.25rem]");
    expect(slot).toHaveTextContent("");
    expect(document.getElementById(slot.id)).toBe(slot);
    expect(input).toHaveAttribute("aria-describedby", hint.id);
    expect(input).not.toHaveAttribute("aria-invalid");

    rerender(
      <FormField
        label="Email"
        name="email"
        type="email"
        value=""
        hint="Use your work email"
        error="Email is required"
        onChange={() => {}}
      />,
    );

    // The same node stays mounted and only its text changes, so showing the
    // error cannot reflow the fields below it.
    expect(screen.getByRole("alert")).toBe(slot);
    expect(slot).toHaveTextContent("Email is required");
    expect(input).toHaveAttribute("aria-describedby", `${hint.id} ${slot.id}`);
    expect(input).toHaveAttribute("aria-invalid", "true");

    rerender(
      <FormField
        label="Email"
        name="email"
        type="email"
        value=""
        hint="Use your work email"
        onChange={() => {}}
      />,
    );

    expect(screen.getByRole("alert")).toBe(slot);
    expect(slot).toHaveTextContent("");
    expect(input).toHaveAttribute("aria-describedby", hint.id);
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("disables the visibility toggle when the input is disabled", () => {
    render(
      <FormField
        label="Password"
        name="password"
        type="password"
        value=""
        disabled
        onChange={() => {}}
      />,
    );

    expect(
      screen.getByRole("button", { name: messages.showPassword }),
    ).toBeDisabled();
  });
});