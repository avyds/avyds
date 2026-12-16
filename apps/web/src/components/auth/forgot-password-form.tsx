"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { FormField } from "@/components/auth/form-field";
import { messages } from "@/lib/messages";
import { forgotPassword } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

const EMAIL_MAX_LENGTH = 320;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  function handleEmailChange(event: ChangeEvent<HTMLInputElement>) {
    setEmail(event.target.value);
    setFieldError(undefined);
    setFormError(null);
    setAccepted(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    const value = email.trim();

    if (!value) {
      setFieldError(messages.emailRequired);
      return;
    }

    if (value.length > EMAIL_MAX_LENGTH) {
      setFieldError(messages.emailTooLong);
      return;
    }

    if (!EMAIL_PATTERN.test(value)) {
      setFieldError(messages.emailInvalid);
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    setFormError(null);

    try {
      await forgotPassword({ email: value });
      setAccepted(true);
    } catch {
      setFormError(profileMessages.forgotError);
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="space-y-5">
      {accepted ? (
        <p
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-mint-200 bg-mint-50 px-3.5 py-3 text-sm font-medium text-mint-900"
        >
          <span
            aria-hidden="true"
            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-500"
          />
          {profileMessages.forgotAccepted}
        </p>
      ) : null}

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
        label={messages.email}
        name="email"
        type="email"
        dir="ltr"
        autoComplete="email"
        required
        value={email}
        onChange={handleEmailChange}
        error={fieldError}
      />

      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="btn-primary w-full py-3"
      >
        {isSubmitting
          ? profileMessages.forgotSending
          : profileMessages.forgotSubmit}
      </button>

      <p className="text-sm text-muted">
        <Link href="/login" className="link-quiet">
          {profileMessages.backToLogin}
        </Link>
      </p>
    </form>
  );
}
