import type { Metadata } from "next";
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
