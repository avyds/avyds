"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Loading } from "@/components/ui/loading";
import { confirmEmailChange } from "@/lib/profile-api";
import { profileMessages } from "@/lib/profile-messages";

type State = "loading" | "success" | "error";

export function ConfirmEmailChangeContent({ token }: { token: string }) {
  const [state, setState] = useState<State>(token ? "loading" : "error");
  const [message, setMessage] = useState<string | null>(
    token ? null : profileMessages.confirmEmailChangeMissingToken,
  );

  useEffect(() => {
    if (!token) {
      return;
    }

    let active = true;

    void (async () => {
      try {
        await confirmEmailChange({ token });

        if (active) {
          setState("success");
        }
      } catch {
        if (active) {
          setState("error");
          setMessage(profileMessages.confirmEmailChangeInvalid);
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
          ? profileMessages.confirmEmailChangeSuccess
          : message ?? profileMessages.confirmEmailChangeError}
      </Alert>

      <div className="flex flex-wrap gap-3">
        <Link href="/login" className="btn-primary px-4 py-2.5">
          {profileMessages.loginLink}
        </Link>
        <Link href="/profile/security" className="btn-secondary px-4 py-2.5">
          {profileMessages.goToProfile}
        </Link>
      </div>
    </div>
  );
}
