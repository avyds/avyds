"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { messages } from "@/lib/messages";
import { forgotPassword } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

const EMAIL_MAX_LENGTH = 320;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

  return undefined;
}

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);

  function handleEmailChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setEmail(value);
    setFieldError((current) => (current ? validateEmail(value) : current));
    setFormError(null);
    setAccepted(false);
  }

  function handleEmailBlur() {
    setFieldError(validateEmail(email));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    const value = email.trim();
    const emailError = validateEmail(value);

    if (emailError) {
      setFieldError(emailError);
      focusFirstError();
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
    <form
      ref={formRef}
      noValidate
      onSubmit={handleSubmit}
      className="space-y-5"
    >
      {accepted ? (
        <Alert tone="success" role="status">
          {profileMessages.forgotAccepted}
        </Alert>
      ) : null}

      {formError ? (
        <Alert>{formError}</Alert>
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
        onBlur={handleEmailBlur}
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
