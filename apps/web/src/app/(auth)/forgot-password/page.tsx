import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.forgotTitle,
};

export default function ForgotPasswordPage() {
  return (
    <section aria-labelledby="forgot-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="forgot-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {profileMessages.forgotTitle}
        </h1>
        <p className="text-sm leading-7 text-muted">
          {profileMessages.forgotSubtitle}
        </p>
      </div>

      <ForgotPasswordForm />
    </section>
  );
}
