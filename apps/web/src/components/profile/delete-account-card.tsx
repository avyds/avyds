"use client";

import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/auth/form-field";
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
          <p
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-danger-300 bg-danger-50 px-3.5 py-3 text-sm font-medium text-danger-800"
          >
            <span
              aria-hidden="true"
              className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger-500"
            />
            {formError}
          </p>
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
          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="rounded-xl bg-danger-700 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-danger-800 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? profileMessages.deleteAccountPending
              : profileMessages.deleteAccountSubmit}
          </button>
        </div>
      </form>
    </section>
  );
}
