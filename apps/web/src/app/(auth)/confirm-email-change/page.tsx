import type { Metadata } from "next";
import { ConfirmEmailChangeContent } from "@/components/auth/confirm-email-change-content";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.confirmEmailChangeTitle,
};

interface ConfirmEmailChangePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function ConfirmEmailChangePage({
  searchParams,
}: ConfirmEmailChangePageProps) {
  const params = await searchParams;
  const token = typeof params.token === "string" ? params.token : "";

  return (
    <section aria-labelledby="confirm-email-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="confirm-email-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {profileMessages.confirmEmailChangeTitle}
        </h1>
        <p className="text-sm leading-7 text-muted">
          {profileMessages.confirmEmailChangeSubtitle}
        </p>
      </div>

      <ConfirmEmailChangeContent token={token} />
    </section>
  );
}
