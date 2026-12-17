import type { Metadata } from "next";
import { ForecastForm } from "@/components/forecast/forecast-form";
import { messages } from "@/lib/messages";

export const metadata: Metadata = {
  title: messages.newForecast,
};

export default function NewForecastPage() {
  return (
    <section aria-labelledby="new-forecast-title" className="space-y-8">
      <div className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8">
        {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 hidden w-1/3 sm:block"
        >
          <div className="absolute -left-10 top-1/2 h-44 w-44 -translate-y-1/2 rounded-full bg-mint-200/70" />
          <div className="absolute left-16 top-1/2 h-28 w-28 -translate-y-1/2 rounded-full border border-ink/10" />
          <div className="absolute left-8 top-6 h-14 w-px bg-mint-500/60" />
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-7xl font-black italic text-ink/10">
            S
          </span>
        </div>

        <div className="relative max-w-2xl space-y-3">
          <p className="eyebrow">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.forecastEyebrow}
          </p>
          <h1
            id="new-forecast-title"
            className="text-3xl font-black tracking-tight text-ink sm:text-4xl"
          >
            {messages.newForecast}
          </h1>
          <p className="text-sm leading-8 text-muted">
            {messages.forecastPageDescription}
          </p>
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas/60 px-3.5 py-1.5 text-xs font-medium text-ink-soft">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.forecastHeroNote}
          </p>
        </div>
      </div>

      <ForecastForm />
    </section>
  );
}
