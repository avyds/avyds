"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { FormField } from "@/components/auth/form-field";
import { Alert } from "@/components/ui/alert";
import { CheckIcon } from "@/components/ui/icons";
import { useFocusFirstError } from "@/hooks/use-focus-first-error";
import { formatDateTime } from "@/lib/format";
import { messages } from "@/lib/messages";
import { updateProfile } from "@/lib/profile-api";
import { getRequestErrorMessage } from "@/lib/profile-errors";
import { profileMessages } from "@/lib/profile-messages";
import { useAuth } from "@/providers/auth-provider";

const DISPLAY_NAME_MAX_LENGTH = 80;

export function ProfileForm() {
  const { user, updateUser } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const focusFirstError = useFocusFirstError(formRef);

  useEffect(() => {
    let active = true;

    void (async () => {
      if (active) {
        setDisplayName(user?.displayName ?? "");
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.displayName, user?.id]);

  if (!user) {
    return null;
  }

  function validateDisplayName(value: string): string | undefined {
    return value.trim().length > DISPLAY_NAME_MAX_LENGTH
      ? profileMessages.displayNameTooLong
      : undefined;
  }

  function handleDisplayNameChange(event: ChangeEvent<HTMLInputElement>) {
    const value = event.target.value;

    setDisplayName(value);
    setFieldError((current) => (current ? validateDisplayName(value) : current));
    setFormError(null);
    setSuccessMessage(null);
  }

  function handleDisplayNameBlur() {
    setFieldError(validateDisplayName(displayName));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const trimmed = displayName.trim();
    const displayNameError = validateDisplayName(displayName);

    if (displayNameError) {
      setFieldError(displayNameError);
      focusFirstError();
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      const response = await updateProfile({
        displayName: trimmed.length > 0 ? trimmed : null,
      });

      updateUser(response.user);
      setDisplayName(response.user.displayName ?? "");
      setSuccessMessage(profileMessages.profileSaved);
    } catch (error) {
      setFormError(
        getRequestErrorMessage(error, profileMessages.profileSaveError),
      );
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  const isVerified = user.emailVerifiedAt !== null;
  const titleId = "profile-details-title";

  return (
    <section
      aria-labelledby={titleId}
      className="rounded-3xl border border-line bg-paper p-6 shadow-card sm:p-7"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={titleId} className="section-heading">
            {profileMessages.profileDetailsTitle}
          </h2>
          <p className="mt-1.5 text-sm leading-7 text-muted">
            {profileMessages.profileDetailsLead}
          </p>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-bold ${
            isVerified
              ? "bg-mint-100 text-mint-900"
              : "bg-warning-100 text-warning-900"
          }`}
        >
          {isVerified ? (
            <CheckIcon className="h-3 w-3" />
          ) : (
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
          )}
          {isVerified
            ? profileMessages.emailVerifiedBadge
            : profileMessages.emailUnverifiedBadge}
        </span>
      </div>

      <form
        ref={formRef}
        noValidate
        onSubmit={handleSubmit}
        className="mt-6 space-y-5"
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
          label={profileMessages.displayName}
          name="displayName"
          type="text"
          autoComplete="name"
          value={displayName}
          onChange={handleDisplayNameChange}
          onBlur={handleDisplayNameBlur}
          hint={profileMessages.displayNameHint}
          error={fieldError}
        />

        <FormField
          label={messages.email}
          name="email"
          type="email"
          dir="ltr"
          value={user.email}
          readOnly
          hint={profileMessages.emailReadonlyNote}
          aria-readonly="true"
        />

        <dl className="flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-line pt-5 text-sm">
          <div>
            <dt className="text-xs font-semibold text-muted">
              {profileMessages.memberSince}
            </dt>
            <dd className="mt-1 font-medium text-ink-soft">
              <time dir="ltr" dateTime={user.createdAt}>
                {formatDateTime(user.createdAt)}
              </time>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-muted">
              {profileMessages.emailVerificationTitle}
            </dt>
            <dd className="mt-1">
              {isVerified ? (
                <span className="font-medium text-mint-800">
                  {profileMessages.emailVerifiedDescription}
                </span>
              ) : (
                <Link href="/profile/security" className="link-quiet">
                  {profileMessages.emailVerifyLink}
                </Link>
              )}
            </dd>
          </div>
        </dl>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            aria-busy={isSubmitting}
            className="btn-primary"
          >
            {isSubmitting
              ? profileMessages.profileSaving
              : profileMessages.profileSave}
          </button>
        </div>
      </form>
    </section>
  );
}
