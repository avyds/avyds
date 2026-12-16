"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter } from "next/navigation";
import { FormField } from "@/components/auth/form-field";
import { Loading } from "@/components/ui/loading";
import { ApiError } from "@/lib/api-client";
import { messages } from "@/lib/messages";
import { useAuth } from "@/providers/auth-provider";

const EMAIL_MAX_LENGTH = 320;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface FieldErrors {
  email?: string;
  password?: string;
}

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

function validatePassword(value: string): string | undefined {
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

function getRegisterErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (
      error.status === 0 ||
      error.code === "NETWORK_ERROR" ||
      error.code === "REQUEST_TIMEOUT"
    ) {
      return messages.networkError;
    }

    if (error.status === 409 || error.code === "CONFLICT") {
      return messages.duplicateEmailError;
    }

    if (error.status === 400 || error.code === "INVALID_REQUEST") {
      return messages.invalidRequestError;
    }
  }

  return messages.unexpectedError;
}

export function RegisterForm() {
  const { status, register } = useAuth();
  const router = useRouter();
  const redirected = useRef(false);
  const submitting = useRef(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (status === "authenticated" && !redirected.current) {
      redirected.current = true;
      router.replace("/dashboard");
    }
  }, [router, status]);

  function handleEmailChange(event: ChangeEvent<HTMLInputElement>) {
    setEmail(event.target.value);
    setErrors((current) =>
      current.email ? { ...current, email: undefined } : current,
    );
    setFormError(null);
  }

  function handlePasswordChange(event: ChangeEvent<HTMLInputElement>) {
    setPassword(event.target.value);
    setErrors((current) =>
      current.password ? { ...current, password: undefined } : current,
    );
    setFormError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (submitting.current) {
      return;
    }

    setFormError(null);

    const nextErrors: FieldErrors = {};
    const emailError = validateEmail(email);
    const passwordError = validatePassword(password);

    if (emailError) {
      nextErrors.email = emailError;
    }

    if (passwordError) {
      nextErrors.password = passwordError;
    }

    if (nextErrors.email || nextErrors.password) {
      setErrors(nextErrors);
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);

    try {
      const outcome = await register(email.trim(), password);

      if (!redirected.current) {
        redirected.current = true;

        if (outcome.requiresEmailVerification) {
          router.replace(
            `/verify-email?sent=1&email=${encodeURIComponent(email.trim())}`,
          );
        } else {
          router.replace("/dashboard");
        }
      }
    } catch (error) {
      setFormError(getRegisterErrorMessage(error));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  if (status === "loading") {
    return <Loading />;
  }

  if (status === "authenticated") {
    return null;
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
        label={messages.email}
        name="email"
        type="email"
        dir="ltr"
        autoComplete="email"
        required
        value={email}
        onChange={handleEmailChange}
        error={errors.email}
      />

      <FormField
        label={messages.password}
        name="password"
        type="password"
        dir="ltr"
        autoComplete="new-password"
        required
        value={password}
        onChange={handlePasswordChange}
        hint={messages.passwordHint}
        error={errors.password}
      />

      <button
        type="submit"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="btn-primary w-full py-3"
      >
        {isSubmitting ? messages.registering : messages.register}
      </button>
    </form>
  );
}
