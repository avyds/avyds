"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loading } from "@/components/ui/loading";
import { verifyEmail } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

type State = "loading" | "success" | "error";

export function VerifyEmailContent({ token }: { token: string }) {
  const [state, setState] = useState<State>(token ? "loading" : "error");
  const [message, setMessage] = useState<string | null>(
    token ? null : profileMessages.verifyEmailMissingToken,
  );

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;

    void (async () => {
      try {
        await verifyEmail({ token });

        if (active) {
          setState("success");
        }
      } catch {
        if (active) {
          setState("error");
          setMessage(profileMessages.verifyEmailInvalid);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [token]);

  if (state === "loading") {
    return <Loading />;
  }

  return (
    <div className="space-y-5">
      <p
        role={state === "success" ? "status" : "alert"}
        className={
          state === "success"
            ? "rounded-xl border border-mint-200 bg-mint-50 px-3.5 py-3 text-sm font-medium text-mint-900"
            : "rounded-xl border border-warning-200 bg-warning-50 px-3.5 py-3 text-sm font-medium text-warning-900"
        }
      >
        {state === "success"
          ? profileMessages.verifyEmailSuccess
          : message ?? profileMessages.verifyEmailError}
      </p>

      <div className="flex flex-wrap gap-3">
        <Link href="/profile/security" className="btn-primary px-4 py-2.5">
          {profileMessages.goToProfile}
        </Link>
        <Link href="/login" className="btn-secondary px-4 py-2.5">
          {profileMessages.loginLink}
        </Link>
      </div>
    </div>
  );
}
