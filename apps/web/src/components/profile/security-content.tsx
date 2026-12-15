import { ChangePasswordForm } from "@/components/profile/change-password-form";
import { DeleteAccountCard } from "@/components/profile/delete-account-card";
import { EmailChangeForm, EmailVerificationCard } from "@/components/profile/email-settings";
import { SessionsCard } from "@/components/profile/sessions-card";
import { profileMessages } from "@/lib/profile-messages";

export function SecurityContent() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="section-heading">{profileMessages.securityTitle}</h2>
        <p className="mt-1.5 text-sm leading-7 text-muted">
          {profileMessages.securityLead}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChangePasswordForm />
        <div className="space-y-6">
          <EmailVerificationCard />
          <EmailChangeForm />
        </div>
      </div>

      <SessionsCard />
      <DeleteAccountCard />
    </div>
  );
}
