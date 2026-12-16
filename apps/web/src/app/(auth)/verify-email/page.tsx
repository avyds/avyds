import type { Metadata } from "next";
import Link from "next/link";
import { VerifyEmailContent } from "@/components/auth/verify-email-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.verifyEmailTitle,
};

interface VerifyEmailPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function VerifyEmailPage({
  searchParams,
}: VerifyEmailPageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";
  const sent = !token && params.sent === "1";
  const email = typeof params.email === "string" ? params.email : "";

  if (sent) {
    return (
      <section aria-labelledby="verify-email-sent-title" className="space-y-6">
        <div className="space-y-2">
          <h1
            id="verify-email-sent-title"
            className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
          >
            {profileMessages.verifyEmailSentTitle}
          </h1>
          <p className="text-sm leading-7 text-muted">
            {profileMessages.verifyEmailSentSubtitle}
          </p>
        </div>

        <div className="space-y-5">
          <p
            role="status"
            className="rounded-xl border border-mint-200 bg-mint-50 px-3.5 py-3 text-sm font-medium text-mint-900"
          >
            {profileMessages.verifyEmailSentBody}
          </p>

          {email ? (
            <p className="text-sm text-muted">
              {profileMessages.verifyEmailSentEmailLabel}{" "}
              <span dir="ltr" className="font-medium text-ink">
                {email}
              </span>
            </p>
          ) : null}

          <div className="flex flex-wrap gap-3">
            <Link href="/login" className="btn-primary px-4 py-2.5">
              {profileMessages.loginLink}
            </Link>
            <Link href="/register" className="btn-secondary px-4 py-2.5">
              {profileMessages.verifyEmailSentBackToRegister}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="verify-email-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="verify-email-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {profileMessages.verifyEmailTitle}
        </h1>
        <p className="text-sm leading-7 text-muted">
          {profileMessages.verifyEmailSubtitle}
        </p>
      </div>

      <VerifyEmailContent token={token} />
    </section>
  );
}
