"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { messages } from "@/lib/messages";
import { requestAccountDeletion } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import { useAuth } from "@/providers/auth-provider";

const CONFIRMATION_PHRASE = "DELETE";

export function DeleteAccountCard() {
  const router = useRouter();
  const { clearSession } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{
    password?: string;
    confirmation?: string;
  }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);

  function handlePasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setPassword(event.target.value);
    setFieldErrors((current) =>
      current.password ? { ...current, password: undefined } : current,
    );
    setFormError(null);
  }

  function handleConfirmationChange(event: ChangeEvent<HTMLInputElement>) {
    setConfirmation(event.target.value);
    setFieldErrors((current) =>
      current.confirmation ? { ...current, confirmation: undefined } : current,
    );
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);

    const nextErrors: typeof fieldErrors = {};

    if (!password) {
      nextErrors.password = messages.passwordRequired;
    }

    if (confirmation.trim() !== CONFIRMATION_PHRASE) {
      nextErrors.confirmation = profileMessages.deleteConfirmationError;
    }

    if (nextErrors.password || nextErrors.confirmation) {
      setFieldErrors(nextErrors);
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      await requestAccountDeletion({
        password,
        confirmation: CONFIRMATION_PHRASE,
      });
      clearSession();
      router.replace("/login");
    } catch (error) {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.code === "UNAUTHORIZED")
      ) {
        setFormError(profileMessages.deleteAccountWrongPassword);
      } else {
        setFormError(
          getRequestErrorMessage(error, profileMessages.deleteAccountError),
        );
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="delete-account-title"
      className="rounded-3xl border border-danger-200 bg-danger-50/40 p-6 shadow-card sm:p-7"
    >
      <h2
        id="delete-account-title"
        className="text-lg font-bold tracking-tight text-danger-800 sm:text-xl"
      >
        {profileMessages.deleteAccountTitle}
      </h2>
      <p className="mt-1.5 text-sm leading-7 text-danger-900/80">
        {profileMessages.deleteAccountLead}
      </p>

      <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
        {formError ? (
          <Alert>{formError}</Alert>
        ) : null}

        <FormField
          label={profileMessages.currentPassword}
          name="deletePassword"
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={password}
          onChange={handlePasswordChange}
          error={fieldErrors.password}
        />

        <FormField
          label={profileMessages.deleteConfirmationLabel}
          name="deleteConfirmation"
          type="text"
          dir="ltr"
          autoComplete="off"
          required
          value={confirmation}
          onChange={handleConfirmationChange}
          hint={profileMessages.deleteConfirmationHint}
          error={fieldErrors.confirmation}
        />

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="danger"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
          >
            {isSubmitting
              ? profileMessages.deleteAccountPending
              : profileMessages.deleteAccountSubmit}
          </Button>
        </div>
      </form>
    </section>
  );
}
