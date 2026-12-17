import type { ReactNode } from "react";
import type { Metadata } from "next";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: "سیگنالو — پیش‌بینی بازار",
  description: "تحلیل تکنیکال، بنیادی و مدل‌های یادگیری ماشین در یک پلتفرم.",
};

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:start-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-xl focus:bg-ink focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-paper focus:shadow-lg"
      >
        {messages.skipToContent}
      </a>
      <SiteHeader />
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 lg:py-12">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
