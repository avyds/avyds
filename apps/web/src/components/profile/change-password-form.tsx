"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { ApiError } from "@/lib/api-client";
import { revalidateField, setFieldError } from "@/lib/form-errors";
import { messages } from "@/lib/messages";
import { changePassword } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

interface FieldErrors {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

function validateCurrentPassword(value: string): string | undefined {
  return value ? undefined : messages.passwordRequired;
}

function validateNewPassword(value: string): string | undefined {
  if (!value) {
    return messages.passwordRequired;
  }

  if (value.length < PASSWORD_MIN_LENGTH) {
    return messages.passwordTooShort;
  }

  if (value.length > PASSWORD_MAX_LENGTH) {
    return messages.passwordTooLong;
  }

  return undefined;
}

function validateConfirmPassword(
  value: string,
  newPassword: string,
): string | undefined {
  if (!value) {
    return messages.passwordRequired;
  }

  if (value !== newPassword) {
    return profileMessages.passwordMismatch;
  }

  return undefined;
}

export function ChangePasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);

  function revalidate(
    field: keyof FieldErrors,
    validate: () => string | undefined,
  ) {
    setErrors((current) => revalidateField(current, field, validate));
    setFormError(null);
    setSuccessMessage(null);
  }

  function validate(field: keyof FieldErrors, error: string | undefined) {
    setErrors((current) => setFieldError(current, field, error));
    setFormError(null);
    setSuccessMessage(null);
  }

  function handleCurrentPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setCurrentPassword(value);
    revalidate("currentPassword", () => validateCurrentPassword(value));
  }

  function handleCurrentPasswordBlur() {
    validate(
      "currentPassword",
      validateCurrentPassword(currentPassword),
    );
  }

  function handleNewPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setNewPassword(value);
    revalidate("newPassword", () => validateNewPassword(value));
    revalidate("confirmPassword", () =>
      validateConfirmPassword(confirmPassword, value),
    );
  }

  function handleNewPasswordBlur() {
    validate("newPassword", validateNewPassword(newPassword));
  }

  function handleConfirmPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setConfirmPassword(value);
    revalidate("confirmPassword", () =>
      validateConfirmPassword(value, newPassword),
    );
  }

  function handleConfirmPasswordBlur() {
    validate(
      "confirmPassword",
      validateConfirmPassword(confirmPassword, newPassword),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const nextErrors: FieldErrors = {};
    const currentPasswordError = validateCurrentPassword(currentPassword);
    const newPasswordError = validateNewPassword(newPassword);
    const confirmPasswordError = validateConfirmPassword(
      confirmPassword,
      newPassword,
    );

    if (currentPasswordError) {
      nextErrors.currentPassword = currentPasswordError;
    }

    if (newPasswordError) {
      nextErrors.newPassword = newPasswordError;
    }

    if (confirmPasswordError) {
      nextErrors.confirmPassword = confirmPasswordError;
    }

    if (
      nextErrors.currentPassword ||
      nextErrors.newPassword ||
      nextErrors.confirmPassword
    ) {
      setErrors(nextErrors);
      focusFirstError();
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setErrors({});
      setSuccessMessage(profileMessages.passwordChanged);
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === "UNAUTHORIZED")
      ) {
        setFormError(profileMessages.passwordChangeWrongCurrent);
      } else {
        setFormError(
          getRequestErrorMessage(error, profileMessages.passwordChangeError),
        );
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="change-password-title"
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <h3 id="change-password-title" className="section-heading">
        {profileMessages.changePasswordTitle}
      </h3>
      <p className="mt-1.5 text-sm leading-7 text-muted">
        {profileMessages.changePasswordLead}
      </p>

      <form
        ref={formRef}
        noValidate
        onSubmit={handleSubmit}
        className="mt-5 space-y-4"
      >
        {formError ? (
          <Alert>{formError}</Alert>
        ) : null}

        {successMessage ? (
          <Alert tone="success" role="status">
            {successMessage}
          </Alert>
        ) : null}

        <FormField
          label={profileMessages.currentPassword}
          name="currentPassword"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={handleCurrentPasswordChange}
          onBlur={handleCurrentPasswordBlur}
          error={errors.currentPassword}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={profileMessages.newPassword}
            name="newPassword"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            required
            value={newPassword}
            onChange={handleNewPasswordChange}
            onBlur={handleNewPasswordBlur}
            hint={messages.passwordHint}
            error={errors.newPassword}
          />
          <FormField
            label={profileMessages.confirmPassword}
            name="confirmPassword"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={handleConfirmPasswordChange}
            onBlur={handleConfirmPasswordBlur}
            error={errors.confirmPassword}
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting
              ? profileMessages.passwordChanging
              : profileMessages.passwordChangeSubmit}
          </button>
        </div>
      </form>
    </section>
  );
}
