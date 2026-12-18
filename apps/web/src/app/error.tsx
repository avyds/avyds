"use client";

import { useEffect } from "react";
import Link from "next/link";
import { messages } from "@/lib/messages";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main
      id="main-content"
      aria-labelledby="error-title"
      className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center px-6 py-16 text-center"
    >
      <p className="eyebrow">{messages.appTitle}</p>
      <h1
        id="error-title"
        className="mt-3 text-2xl font-black tracking-tight text-ink sm:text-3xl"
      >
        {messages.unexpectedError}
      </h1>
      <p role="alert" className="mt-3 text-sm leading-7 text-muted">
        {messages.errorDescription}
      </p>
      {error.digest ? (
        <p className="mt-2 text-xs leading-6 text-muted">
          {messages.forecastResultErrorCode}: {error.digest}
        </p>
      ) : null}
      <div className="mt-6 flex items-center gap-3">
        <button
          type="button"
          onClick={() => reset()}
          className="btn-primary"
        >
          {messages.retry}
        </button>
        <Link href="/" className="btn-secondary">
          بازگشت به خانه
        </Link>
      </div>
    </main>
  );
}
