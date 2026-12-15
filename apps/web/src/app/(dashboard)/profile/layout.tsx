import type { ReactNode } from "react";
import { ProfileTabs } from "@/components/profile/profile-tabs";
import { profileMessages } from "@/lib/profile-messages";

export default function ProfileLayout({ children }: { children: ReactNode }) {
  return (
    <section aria-labelledby="profile-title" className="space-y-6">
      <header className="relative overflow-hidden rounded-[2rem] border border-line bg-paper p-6 shadow-card sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -end-12 -top-16 h-44 w-44 rounded-full bg-mint-100/80"
        />
        <div className="relative max-w-2xl space-y-2">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {profileMessages.profileEyebrow}
          </p>
          <h1
            id="profile-title"
            className="text-3xl font-black tracking-tight text-ink sm:text-4xl"
          >
            {profileMessages.profileTitle}
          </h1>
          <p className="text-sm leading-8 text-muted">
            {profileMessages.profileLead}
          </p>
        </div>
      </header>

      <ProfileTabs />

      {children}
    </section>
  );
}
