import { afterEach, describe, expect, it } from "vitest";
import {
  focusFirstInvalidControl,
  revalidateField,
  setFieldError,
} from "./form-errors";

afterEach(() => {
  document.body.innerHTML = "";
});

function renderForm(markup: string): HTMLFormElement {
  const form = document.createElement("form");

  form.innerHTML = markup;
  document.body.append(form);

  return form;
}

describe("focusFirstInvalidControl", () => {
  it("focuses the first invalid control in document order", () => {
    const form = renderForm(`
      <input name="first" />
      <input name="second" aria-invalid="true" />
      <input name="third" aria-invalid="true" />
    `);
    const second = form.querySelector<HTMLInputElement>('[name="second"]');

    expect(focusFirstInvalidControl(form)).toBe(second);
    expect(second).toHaveFocus();
  });

  it("skips disabled controls and falls through to the next invalid one", () => {
    const form = renderForm(`
      <input name="disabled" aria-invalid="true" disabled />
      <select name="enabled" aria-invalid="true"></select>
    `);
    const enabled = form.querySelector<HTMLSelectElement>('[name="enabled"]');

    expect(focusFirstInvalidControl(form)).toBe(enabled);
    expect(enabled).toHaveFocus();
  });

  it("focuses the first control inside an invalid fieldset", () => {
    const form = renderForm(`
      <fieldset aria-invalid="true">
        <input name="option-a" type="checkbox" />
        <input name="option-b" type="checkbox" />
      </fieldset>
    `);
    const first = form.querySelector<HTMLInputElement>('[name="option-a"]');

    expect(focusFirstInvalidControl(form)).toBe(first);
    expect(first).toHaveFocus();
  });

  it("returns null when nothing is invalid or the form is missing", () => {
    const form = renderForm(`<input name="plain" />`);

    expect(focusFirstInvalidControl(form)).toBeNull();
    expect(focusFirstInvalidControl(null)).toBeNull();
  });
});

describe("field error helpers", () => {
  it("keeps the same object when the error does not change", () => {
    const current = { email: "invalid" };

    expect(setFieldError(current, "email", "invalid")).toBe(current);
    expect(setFieldError(current, "email", "required")).toEqual({
      email: "required",
    });
  });

  it("only revalidates a field that already shows an error", () => {
    const validate = () => "still-invalid";
    const empty: { email?: string } = {};

    expect(revalidateField(empty, "email", validate)).toEqual({});
    expect(revalidateField({ email: "required" }, "email", validate)).toEqual({
      email: "still-invalid",
    });
    expect(
      revalidateField({ email: "required" }, "email", () => undefined),
    ).toEqual({ email: undefined });
  });
});
