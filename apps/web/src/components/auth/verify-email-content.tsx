"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Loading } from "@/components/ui/loading";
import { messages } from "@/lib/messages";
import { verifyEmail } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";
import { useAuth } from "@/providers/auth-provider";

type State = "loading" | "success" | "error";

export function VerifyEmailContent({ token }: { token: string }) {
  const { status } = useAuth();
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
      <Alert
        tone={state === "success" ? "success" : "warning"}
        role={state === "success" ? "status" : "alert"}
      >
        {state === "success"
          ? profileMessages.verifyEmailSuccess
          : message ?? profileMessages.verifyEmailError}
      </Alert>

      <div className="space-y-3">
        {status === "loading" ? (
          <p className="text-sm text-muted">{messages.loading}</p>
        ) : status === "authenticated" ? (
          <Link href="/profile/security" className="btn-primary px-4 py-2.5">
            {profileMessages.verifyEmailSecurityCta}
          </Link>
        ) : (
          <>
            <p className="text-sm leading-7 text-muted">
              {state === "success"
                ? profileMessages.verifyEmailLoginHint
                : profileMessages.verifyEmailLoginHintError}
            </p>
            <Link href="/login" className="btn-primary px-4 py-2.5">
              {profileMessages.loginLink}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
