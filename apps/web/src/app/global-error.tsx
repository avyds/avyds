"use client";

import { useEffect } from "react";
import Link from "next/link";
import { messages } from "@/lib/messages";
import "./globals.css";

export default function GlobalError({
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
    <html lang="fa" dir="rtl">
      <body>
        <main
          id="main-content"
          aria-labelledby="global-error-title"
          style={{
            margin: "0 auto",
            minHeight: "60vh",
            width: "100%",
            maxWidth: "36rem",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "4rem 1.5rem",
            textAlign: "center",
          }}
        >
          <p>{messages.appTitle}</p>
          <h1 id="global-error-title">{messages.unexpectedError}</h1>
          <p role="alert">{messages.errorDescription}</p>
          {error.digest ? (
            <p>
              {messages.forecastResultErrorCode}: {error.digest}
            </p>
          ) : null}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              marginTop: "1.5rem",
            }}
          >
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
      </body>
    </html>
  );
}
