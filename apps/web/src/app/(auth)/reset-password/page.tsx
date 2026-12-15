import type { Metadata } from "next";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.resetTitle,
};

interface ResetPasswordPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <section aria-labelledby="reset-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="reset-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {profileMessages.resetTitle}
        </h1>
        <p className="text-sm leading-7 text-muted">
          {profileMessages.resetSubtitle}
        </p>
      </div>

      <ResetPasswordForm token={token} />
    </section>
  );
}
