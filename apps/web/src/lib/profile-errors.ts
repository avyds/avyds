import { ApiError } from "./api-client";
import { messages } from "./messages";
import { profileMessages } from "./profile-messages";

export function isNetworkError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.status === 0 ||
      error.code === "NETWORK_ERROR" ||
      error.code === "REQUEST_TIMEOUT")
  );
}

export function getEmailDeliveryMessage(error: unknown): string | null {
  if (!(error instanceof ApiError)) {
    return null;
  }

  if (error.code === "EMAIL_NOT_CONFIGURED") {
    return profileMessages.emailNotConfigured;
  }

  if (error.code === "EMAIL_DELIVERY_FAILED") {
    return profileMessages.emailDeliveryFailed;
  }

  return null;
}

/**
 * Maps transport and shared email-delivery failures, then falls back to the
 * caller-provided message so raw server text never reaches the UI.
 */
export function getRequestErrorMessage(
  error: unknown,
  fallback: string,
): string {
  if (isNetworkError(error)) {
    return messages.networkError;
  }

  return getEmailDeliveryMessage(error) ?? fallback;
}
