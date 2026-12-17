"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { ApiError } from "@/lib/api-client";
import { revalidateField, setFieldError } from "@/lib/form-errors";
import { messages } from "@/lib/messages";
import { requestEmailChange, resendVerificationEmail } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import { useAuth } from "@/providers/auth-provider";

const EMAIL_MAX_LENGTH = 320;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EmailVerificationCard() {
  const { user } = useAuth();
  const [isSending, setIsSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  if (!user) {
    return null;
  }

  const isVerified = user.emailVerifiedAt !== null;

  async function handleResend() {
    if (sending.current || isVerified) {
      return;
    }

    sending.current = true;
    setIsSending(true);
    setStatus(null);
    setError(null);

    try {
      await resendVerificationEmail();
      setStatus(profileMessages.verificationSent);
    } catch (caught) {
      setError(
        getRequestErrorMessage(caught, profileMessages.resendVerificationError),
      );
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  }

  return (
    <section
      aria-labelledby="email-verification-title"
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <h2 id="email-verification-title" className="section-heading">
        {profileMessages.emailVerificationTitle}
      </h2>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span
          dir="ltr"
          className="rounded-full border border-line bg-canvas/70 px-3 py-1 text-xs font-semibold text-ink-soft"
        >
          {user.email}
        </span>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-caption font-bold ${
            isVerified
              ? "bg-mint-100 text-mint-900"
              : "bg-warning-100 text-warning-900"
          }`}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-current"
          />
          {isVerified
            ? profileMessages.emailVerifiedBadge
            : profileMessages.emailUnverifiedBadge}
        </span>
      </div>

      <p className="mt-3 text-sm leading-7 text-muted">
        {isVerified
          ? profileMessages.emailVerifiedDescription
          : profileMessages.emailUnverifiedDescription}
      </p>

      {!isVerified ? (
        <button
          type="button"
          onClick={() => {
            void handleResend();
          }}
          disabled={isSending}
          aria-busy={isSending}
          className="btn-secondary mt-4 px-3.5 py-2 text-xs"
        >
          {isSending
            ? profileMessages.resendingVerification
            : profileMessages.resendVerification}
        </button>
      ) : null}

      {status ? (
        <Alert tone="success" role="status" className="mt-3">
          {status}
        </Alert>
      ) : null}

      {error ? (
        <Alert className="mt-3">{error}</Alert>
      ) : null}
    </section>
  );
}

export function EmailChangeForm() {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    currentPassword?: string;
    newEmail?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);

  if (!user) {
    return null;
  }

  const currentEmail = user.email;

  function validateEmail(value: string): string | undefined {
    const email = value.trim();

    if (!email) {
      return messages.emailRequired;
    }

    if (email.length > EMAIL_MAX_LENGTH) {
      return messages.emailTooLong;
    }

    if (!EMAIL_PATTERN.test(email)) {
      return messages.emailInvalid;
    }

    if (email.toLowerCase() === currentEmail.toLowerCase()) {
      return profileMessages.emailSameError;
    }

    return undefined;
  }

  function revalidate(
    field: keyof typeof fieldErrors,
    validate: () => string | undefined,
  ) {
    setFieldErrors((current) => revalidateField(current, field, validate));
    setFormError(null);
    setSuccessMessage(null);
  }

  function validate(
    field: keyof typeof fieldErrors,
    error: string | undefined,
  ) {
    setFieldErrors((current) => setFieldError(current, field, error));
    setFormError(null);
    setSuccessMessage(null);
  }

  function handleCurrentPasswordChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setCurrentPassword(value);
    revalidate(
      "currentPassword",
      () => (value ? undefined : messages.passwordRequired),
    );
  }

  function handleCurrentPasswordBlur() {
    validate(
      "currentPassword",
      currentPassword ? undefined : messages.passwordRequired,
    );
  }

  function handleNewEmailChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setNewEmail(value);
    revalidate("newEmail", () => validateEmail(value));
  }

  function handleNewEmailBlur() {
    validate("newEmail", validateEmail(newEmail));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const nextErrors: typeof fieldErrors = {};
    const emailError = validateEmail(newEmail);

    if (!currentPassword) {
      nextErrors.currentPassword = messages.passwordRequired;
    }

    if (emailError) {
      nextErrors.newEmail = emailError;
    }

    if (nextErrors.currentPassword || nextErrors.newEmail) {
      setFieldErrors(nextErrors);
      focusFirstError();
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      await requestEmailChange({
        currentPassword,
        newEmail: newEmail.trim(),
      });
      setCurrentPassword("");
      setNewEmail("");
      setFieldErrors({});
      setSuccessMessage(profileMessages.emailChangeSent);
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFormError(profileMessages.emailChangeConflict);
      } else if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === "UNAUTHORIZED")
      ) {
        setFormError(profileMessages.emailChangeWrongPassword);
      } else {
        setFormError(
          getRequestErrorMessage(error, profileMessages.emailChangeError),
        );
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="email-change-title"
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <h2 id="email-change-title" className="section-heading">
        {profileMessages.emailChangeTitle}
      </h2>
      <p className="mt-1.5 text-sm leading-7 text-muted">
        {profileMessages.emailChangeLead}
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
          name="emailChangePassword"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={handleCurrentPasswordChange}
          onBlur={handleCurrentPasswordBlur}
          error={fieldErrors.currentPassword}
        />

        <FormField
          label={profileMessages.newEmail}
          name="newEmail"
          type="email"
          dir="ltr"
          autoComplete="email"
          required
          value={newEmail}
          onChange={handleNewEmailChange}
          onBlur={handleNewEmailBlur}
          error={fieldErrors.newEmail}
        />

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting
              ? profileMessages.emailChangePending
              : profileMessages.emailChangeSubmit}
          </button>
        </div>
      </form>
    </section>
  );
}
