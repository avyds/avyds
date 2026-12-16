"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { FormField } from "@/components/auth/form-field";
import { ApiError } from "@/lib/api-client";
import { messages } from "@/lib/messages";
import { resetPassword } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

interface FieldErrors {
  newPassword?: string;
  confirmPassword?: string;
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [succeeded, setSucceeded] = useState(false);
  const submitting = useRef(false);

  if (!token) {
    return (
      <div className="space-y-4">
        <p
          role="alert"
          className="rounded-xl border border-warning-200 bg-warning-50 px-3.5 py-3 text-sm font-medium text-warning-900"
        >
          {profileMessages.resetMissingToken}
        </p>
        <Link href="/forgot-password" className="btn-primary w-full py-3">
          {profileMessages.requestNewLink}
        </Link>
      </div>
    );
  }

  if (succeeded) {
    return (
      <div className="space-y-4">
        <p
          role="status"
          className="rounded-xl border border-mint-200 bg-mint-50 px-3.5 py-3 text-sm font-medium text-mint-900"
        >
          {profileMessages.resetSuccess}
        </p>
        <Link href="/login" className="btn-primary w-full py-3">
          {profileMessages.loginLink}
        </Link>
      </div>
    );
  }

  function handlePasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setNewPassword(event.target.value);
    setErrors((current) =>
      current.newPassword ? { ...current, newPassword: undefined } : current,
    );
    setFormError(null);
  }

  function handleConfirmChange(event: ChangeEvent<HTMLInputElement>) {
    setConfirmPassword(event.target.value);
    setErrors((current) =>
      current.confirmPassword
        ? { ...current, confirmPassword: undefined }
        : current,
    );
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    const nextErrors: FieldErrors = {};

    if (newPassword.length < 8) {
      nextErrors.newPassword = messages.passwordTooShort;
    }

    if (newPassword.length > 128) {
      nextErrors.newPassword = messages.passwordTooLong;
    }

    if (newPassword !== confirmPassword) {
      nextErrors.confirmPassword = profileMessages.passwordMismatch;
    }

    if (nextErrors.newPassword || nextErrors.confirmPassword) {
      setErrors(nextErrors);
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
    <form noValidate onSubmit={handleSubmit} className="space-y-5">
      {formError ? (
        <p
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-danger-200 bg-danger-50 px-3.5 py-3 text-sm font-medium text-danger-800"
        >
          <span
            aria-hidden="true"
            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
          />
          {formError}
        </p>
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
