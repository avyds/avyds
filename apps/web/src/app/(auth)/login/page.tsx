import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { messages } from "@/lib/messages";
import { profileMessages } from "@/lib/profile-messages";

export const metadata: Metadata = {
  title: messages.login,
};

export default function LoginPage() {
  return (
    <section aria-labelledby="login-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="login-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {messages.login}
        </h1>
        <p className="text-sm leading-7 text-muted">{messages.loginSubtitle}</p>
      </div>

      <LoginForm />

      <div className="space-y-2 text-sm text-muted">
        <p>
          <Link href="/forgot-password" className="link-quiet">
            {profileMessages.forgotTitle}
          </Link>
        </p>
        <p>
          {messages.noAccount}{" "}
          <Link href="/register" className="link-quiet">
            {messages.register}
          </Link>
        </p>
      </div>
    </section>
  );
}
