import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: messages.register,
};

export default function RegisterPage() {
  return (
    <section aria-labelledby="register-title" className="space-y-6">
      <div className="space-y-2">
        <h1
          id="register-title"
          className="text-2xl font-black tracking-tight text-ink sm:text-3xl"
        >
          {messages.register}
        </h1>
        <p className="text-sm leading-7 text-muted">
          {messages.registerSubtitle}
        </p>
      </div>

      <RegisterForm />

      <p className="text-sm text-muted">
        {messages.haveAccount}{" "}
        <Link href="/login" className="link-quiet">
          {messages.login}
        </Link>
      </p>
    </section>
  );
}
