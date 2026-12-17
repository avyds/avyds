import type { Metadata } from "next";
import Link from "next/link";
import { DashboardContent } from "@/components/dashboard/dashboard-content";
import {
  ArrowLeftIcon,
  ChartIcon,
  ShieldCheckIcon,
} from "@/components/ui/icons";
import { chartTokens } from "@/lib/chart-tokens";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: messages.dashboard,
};

export default function DashboardPage() {
  return (
    <section aria-labelledby="dashboard-title" className="space-y-8">
      <div className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8 lg:p-10">
        {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/2 sm:block"
        >
          <div className="absolute left-8 top-1/2 h-60 w-60 -translate-y-1/2 rounded-full bg-mint-200/80" />
          <div className="absolute left-24 top-1/2 h-44 w-44 -translate-y-1/2 rounded-full border border-ink/10" />
          <div className="absolute left-0 top-10 h-24 w-24 rounded-full border border-ink/10" />
          <div className="absolute bottom-8 left-10 h-20 w-px bg-mint-500/70" />
          <svg
            viewBox="0 0 320 170"
            fill="none"
            className="absolute left-12 top-1/2 h-44 w-80 -translate-y-1/2"
          >
            <path
              d="M8 20v132M8 152h300"
              stroke={chartTokens.brand.ink}
              strokeOpacity="0.12"
            />
            <path
              d="M64 20v132M128 20v132M192 20v132M256 20v132"
              stroke={chartTokens.brand.ink}
              strokeOpacity="0.06"
            />
            <path
              d="M40 124v-22M58 116v-30M76 120v-18M94 100v-28M112 108v-24M130 88v-24M148 96v-20M166 76v-26M184 84v-18M202 62v-26M220 70v-20M238 48v-26M256 56v-18M274 34v-24"
              stroke={chartTokens.brand.ink}
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M52 112v-14M70 104v-16M88 108v-12M106 88v-14M124 96v-12M142 76v-14M160 84v-12M178 64v-14M196 72v-12M214 50v-14M232 58v-12M250 36v-14M268 44v-12"
              stroke={chartTokens.brand.mint400}
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M18 128c30 4 46-14 74-10 26 4 38 20 66 8 30-13 42-40 76-36 24 3 38 16 68 4"
              stroke={chartTokens.brand.mint500}
              strokeWidth="2.5"
              strokeLinecap="round"
            />
            <circle cx="302" cy="94" r="4" fill={chartTokens.brand.mint500} />
          </svg>
        </div>

        <div className="relative max-w-2xl">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.dashboardEyebrow}
          </p>

          <h1
            id="dashboard-title"
            className="mt-3 text-3xl font-black tracking-tight text-ink sm:text-4xl"
          >
            {messages.dashboard}
          </h1>

          <p className="mt-3 max-w-xl text-sm leading-8 text-muted">
            {messages.dashboardLead}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link href="/forecast/new" className="btn-primary">
              {messages.newForecast}
              <ArrowLeftIcon className="h-4 w-4" />
            </Link>
            <span className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas/60 px-3.5 py-2 text-xs font-semibold text-ink-soft">
              <ShieldCheckIcon className="h-4 w-4 text-mint-700" />
              {messages.dashboardFeatureAnalysis}
            </span>
            <span className="hidden items-center gap-2 rounded-full border border-line bg-canvas/60 px-3.5 py-2 text-xs font-semibold text-ink-soft md:inline-flex">
              <ChartIcon className="h-4 w-4 text-mint-700" />
              {messages.dashboardFeatureModels}
            </span>
          </div>
        </div>
      </div>

      <DashboardContent />
    </section>
  );
}
