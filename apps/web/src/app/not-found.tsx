import Link from "next/link";
import { messages } from "@/lib/messages";

export default function NotFound() {
  return (
    <main
      id="main-content"
      aria-labelledby="not-found-title"
      className="mx-auto flex min-h-[60vh] w-full max-w-xl flex-col items-center justify-center px-6 py-16 text-center"
    >
      <p className="eyebrow">{messages.appTitle}</p>
      <h1
        id="not-found-title"
        className="mt-3 text-2xl font-black tracking-tight text-ink sm:text-3xl"
      >
        {messages.pageNotFound}
      </h1>
      <p role="alert" className="mt-3 text-sm leading-7 text-muted">
        {messages.pageNotFoundDescription}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <Link href="/" className="btn-primary">
          بازگشت به خانه
        </Link>
        <Link href="/dashboard" className="btn-secondary">
          {messages.dashboard}
        </Link>
      </div>
    </main>
  );
}
