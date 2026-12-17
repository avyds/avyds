const FOCUSABLE_CONTROL_SELECTOR =
  'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled])';

/**
 * Resolves the control that should receive focus for an element marked as
 * invalid. Fieldsets (checkbox/radio groups) are not focusable themselves, so
 * the first focusable control inside them is used instead.
 */
export function resolveInvalidControl(element: HTMLElement): HTMLElement | null {
  if (element.matches(FOCUSABLE_CONTROL_SELECTOR)) {
    return element;
  }

  return element.querySelector<HTMLElement>(FOCUSABLE_CONTROL_SELECTOR);
}

/**
 * Moves focus to the first control rendered with `aria-invalid="true"` in
 * document order. Returns the focused element, or null when nothing is
 * focusable. The submit button is never a target.
 */
export function focusFirstInvalidControl(
  form: HTMLFormElement | null,
): HTMLElement | null {
  if (!form) {
    return null;
  }

  const invalidElements = form.querySelectorAll<HTMLElement>(
    '[aria-invalid="true"]',
  );

  for (const element of invalidElements) {
    const control = resolveInvalidControl(element);

    if (control) {
      control.focus();
      return control;
    }
  }

  return null;
}

/**
 * Records an error for one field. Keeps the previous map when the error did
 * not change so consumers do not re-render for nothing.
 */
export function setFieldError<T extends object, K extends keyof T & string>(
  current: T,
  field: K,
  error: string | undefined,
): T {
  if ((current[field] as string | undefined) === error) {
    return current;
  }

  return { ...current, [field]: error } as T;
}

/**
 * Re-runs a field's validator while editing, but only when that field already
 * shows an error: an invalid value keeps (or updates) the error instead of
 * clearing it on the first keystroke, and a valid value clears it.
 */
export function revalidateField<T extends object, K extends keyof T & string>(
  current: T,
  field: K,
  validate: () => string | undefined,
): T {
  if (!current[field]) {
    return current;
  }

  return setFieldError(current, field, validate());
}
