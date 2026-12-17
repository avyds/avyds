import type { MailMessage } from '../src/modules/mail/mail.types';

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_INTERVAL_MS = 25;

interface WaitForMailOptions {
  timeoutMs?: number;
  intervalMs?: number;
  description?: string;
}

/**
 * Password-reset mail is delivered detached from the HTTP response (issue
 * #70: the 202 must not depend on whether the account exists). The e2e mail
 * transport is an in-memory outbox, so poll it until the expected message
 * arrives instead of asserting synchronously right after the response.
 */
export async function waitForMail(
  sent: readonly MailMessage[],
  predicate: (message: MailMessage) => boolean,
  options: WaitForMailOptions = {},
): Promise<MailMessage> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const description = options.description ?? 'expected mail';
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    for (let index = sent.length - 1; index >= 0; index -= 1) {
      const message = sent[index];

      if (message !== undefined && predicate(message)) {
        return message;
      }
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `${description} was not sent within ${timeoutMs}ms (outbox has ${sent.length} messages)`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
