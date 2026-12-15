import type { ReactNode } from "react";
import { AuthArt } from "@/components/brand/auth-art";
import { BrandLink } from "@/components/brand/brand-mark";
import { messages } from "@/lib/messages";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden px-4 py-8 sm:px-6 lg:py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -start-24 -top-32 h-96 w-96 rounded-full bg-mint-200/50 blur-3xl" />
        <div className="absolute -bottom-40 end-0 h-[28rem] w-[28rem] rounded-full bg-mint-100/60 blur-3xl" />
        <div className="absolute end-[18%] top-16 h-32 w-px bg-mint-500/30" />
      </div>

      <div className="animate-rise relative w-full max-w-5xl overflow-hidden rounded-[2rem] border border-line bg-paper shadow-float">
        <div className="grid lg:grid-cols-[1.02fr_1fr]">
          <div className="order-1 flex flex-col justify-center p-6 sm:p-10 lg:p-12">
            <div className="mb-8">
              <BrandLink size="lg" />
            </div>

            <div className="w-full">{children}</div>

            <p className="mt-10 flex items-center gap-2 text-xs text-muted">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-mint-500"
              />
              {messages.appDescription}
            </p>
          </div>

          <div className="order-2 hidden lg:block">
            <AuthArt />
          </div>
        </div>
      </div>
    </main>
  );
}
