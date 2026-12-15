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