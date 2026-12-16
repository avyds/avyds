"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loading } from "@/components/ui/loading";
import { adminMessages } from "@/lib/admin-messages";
import { useAuth } from "@/providers/auth-provider";

export function AdminAccessDenied() {
  return (
    <section
      role="alert"
      aria-labelledby="admin-access-denied-title"
      className="mx-auto max-w-xl rounded-3xl border border-danger-200 bg-danger-50/80 p-6 text-center shadow-card sm:p-8"
    >
      <span
        aria-hidden="true"
        className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-danger-700 text-lg font-black text-white"
      >
        !
      </span>
      <h1
        id="admin-access-denied-title"
        className="mt-4 text-xl font-black tracking-tight text-danger-900"
      >
        {adminMessages.accessDeniedTitle}
      </h1>
      <p className="mt-2 text-sm leading-7 text-danger-800">
        {adminMessages.accessDeniedBody}
      </p>
      <Link href="/dashboard" className="btn-primary mt-6">
        {adminMessages.goHome}
      </Link>
    </section>
  );
}

export function RequireAdmin({ children }: { children: ReactNode }) {
  const { user, status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login");
    }
  }, [router, status]);

  if (status === "loading") {
    return <Loading />;
  }

  if (status === "unauthenticated") {
    return null;
  }

  if (!user || user.role !== "ADMIN") {
    return <AdminAccessDenied />;
  }

  return <>{children}</>;
}
