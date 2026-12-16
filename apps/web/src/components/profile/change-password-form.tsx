"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { ApiError } from "@/lib/api-client";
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

export function ChangePasswordForm() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  function clearError(field: keyof FieldErrors) {
    setErrors((current) =>
      current[field] ? { ...current, [field]: undefined } : current,
    );
    setFormError(null);
    setSuccessMessage(null);
  }

  function handleCurrentPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setCurrentPassword(event.target.value);
    clearError("currentPassword");
  }

  function handleNewPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setNewPassword(event.target.value);
    clearError("newPassword");
  }

  function handleConfirmPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setConfirmPassword(event.target.value);
    clearError("confirmPassword");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const nextErrors: FieldErrors = {};

    if (!currentPassword) {
      nextErrors.currentPassword = messages.passwordRequired;
    }

    if (!newPassword) {
      nextErrors.newPassword = messages.passwordRequired;
    } else if (newPassword.length < PASSWORD_MIN_LENGTH) {
      nextErrors.newPassword = messages.passwordTooShort;
    } else if (newPassword.length > PASSWORD_MAX_LENGTH) {
      nextErrors.newPassword = messages.passwordTooLong;
    }

    if (!confirmPassword) {
      nextErrors.confirmPassword = messages.passwordRequired;
    } else if (confirmPassword !== newPassword) {
      nextErrors.confirmPassword = profileMessages.passwordMismatch;
    }

    if (
      nextErrors.currentPassword ||
      nextErrors.newPassword ||
      nextErrors.confirmPassword
    ) {
      setErrors(nextErrors);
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
      <h2 id="change-password-title" className="section-heading">
        {profileMessages.changePasswordTitle}
      </h2>
      <p className="mt-1.5 text-sm leading-7 text-muted">
        {profileMessages.changePasswordLead}
      </p>

      <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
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
