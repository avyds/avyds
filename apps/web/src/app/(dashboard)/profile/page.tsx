import type { Metadata } from "next";
import { ProfileForm } from "@/components/profile/profile-form";
import { ProfilePlanSummary } from "@/components/profile/profile-plan-summary";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: profileMessages.tabProfile,
};

export default function ProfilePage() {
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.45fr_1fr]">
      <ProfileForm />
      <ProfilePlanSummary />
    </div>
  );
}
