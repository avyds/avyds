"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { ApiError } from "@/lib/api-client";
import { revalidateField, setFieldError } from "@/lib/form-errors";
import { messages } from "@/lib/messages";
import { resetPassword } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

interface FieldErrors {
  newPassword?: string;
  confirmPassword?: string;
}

function validateNewPassword(value: string): string | undefined {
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
  return value === newPassword ? undefined : profileMessages.passwordMismatch;
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);

  if (!token) {
    return (
      <div className="space-y-4">
        <Alert tone="warning">{profileMessages.resetMissingToken}</Alert>
        <Link href="/forgot-password" className="btn-primary w-full py-3">
          {profileMessages.requestNewLink}
        </Link>
      </div>
    );
  }

  if (succeeded) {
    return (
      <div className="space-y-4">
        <Alert tone="success" role="status">
          {profileMessages.resetSuccess}
        </Alert>
        <Link href="/login" className="btn-primary w-full py-3">
          {profileMessages.loginLink}
        </Link>
      </div>
    );
  }

  function handlePasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setNewPassword(value);
    setErrors((current) =>
      revalidateField(current, "newPassword", () =>
        validateNewPassword(value),
      ),
    );
    setErrors((current) =>
      revalidateField(current, "confirmPassword", () =>
        validateConfirmPassword(confirmPassword, value),
      ),
    );
    setFormError(null);
  }

  function handlePasswordBlur() {
    setErrors((current) =>
      setFieldError(current, "newPassword", validateNewPassword(newPassword)),
    );
  }

  function handleConfirmChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setConfirmPassword(value);
    setErrors((current) =>
      revalidateField(current, "confirmPassword", () =>
        validateConfirmPassword(value, newPassword),
      ),
    );
    setFormError(null);
  }

  function handleConfirmBlur() {
    setErrors((current) =>
      setFieldError(
        current,
        "confirmPassword",
        validateConfirmPassword(confirmPassword, newPassword),
      ),
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    const nextErrors: FieldErrors = {};
    const newPasswordError = validateNewPassword(newPassword);
    const confirmPasswordError = validateConfirmPassword(
      confirmPassword,
      newPassword,
    );

    if (newPasswordError) {
      nextErrors.newPassword = newPasswordError;
    }

    if (confirmPasswordError) {
      nextErrors.confirmPassword = confirmPasswordError;
    }

    if (nextErrors.newPassword || nextErrors.confirmPassword) {
      setErrors(nextErrors);
      focusFirstError();
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    setFormError(null);

    try {
      await resetPassword({ token, newPassword });
      setSucceeded(true);
    } catch (error) {
      setFormError(
        error instanceof ApiError &&
          (error.code === "INVALID_TOKEN" || error.status === 400)
          ? profileMessages.resetInvalidToken
          : profileMessages.resetError,
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      {formError ? (
        <Alert>{formError}</Alert>
      ) : null}

      <FormField
        label={profileMessages.newPassword}
        name="newPassword"
        type="password"
        dir="ltr"
        autoComplete="new-password"
        required
        value={newPassword}
        onChange={handlePasswordChange}
        onBlur={handlePasswordBlur}
        error={errors.newPassword}
        hint={messages.passwordHint}
      />

      <FormField
        label={profileMessages.confirmPassword}
        name="confirmPassword"
        type="password"
        dir="ltr"
        autoComplete="new-password"
        required
        value={confirmPassword}
        onChange={handleConfirmChange}
        onBlur={handleConfirmBlur}
        error={errors.confirmPassword}
      />

      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="btn-primary w-full py-3"
      >
        {isSubmitting
          ? profileMessages.resetSaving
          : profileMessages.resetSubmit}
      </button>
    </form>
  );
}
