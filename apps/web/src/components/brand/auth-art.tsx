import { CheckIcon, ShieldCheckIcon } from "@/components/ui/icons";
import { chartTokens } from "@/lib/chart-tokens";
import { messages } from "@/lib/messages";

const features = [
  messages.authFeatureAnalysis,
  messages.authFeatureModels,
  messages.authFeatureRisk,
];

export function AuthArt() {
  return (
    <div className="relative flex h-full min-h-[36rem] flex-col justify-between overflow-hidden bg-ink p-10 text-paper">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -end-24 -top-24 h-72 w-72 rounded-full bg-mint-400/20 blur-3xl" />
        <div className="absolute -start-16 top-24 h-56 w-56 rounded-full border border-mint-300/15" />
        <div className="absolute start-10 top-0 h-40 w-px bg-gradient-to-b from-transparent via-mint-300/70 to-transparent" />
        <div className="absolute -bottom-32 -start-20 h-80 w-80 rounded-full bg-mint-300/90" />
        <div className="absolute -bottom-24 -start-10 h-56 w-56 rounded-full border border-ink/20" />
        <span className="absolute -bottom-20 -end-8 select-none text-watermark font-black italic leading-none text-mint-200/10">
          S
        </span>
      </div>

      <div className="relative">
        <p
          dir="ltr"
          className="inline-flex items-center gap-2 text-caption font-bold uppercase tracking-[0.24em] text-mint-200/80"
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-mint-400"
          />
          {messages.authArtEyebrow}
        </p>

        <h2 className="mt-6 max-w-sm text-3xl font-black leading-[1.4] tracking-tight text-paper sm:text-4xl">
          {messages.authArtTitle}
        </h2>

        <p className="mt-5 max-w-sm text-sm leading-8 text-paper/70">
          {messages.authArtBody}
        </p>

        <ul className="mt-8 space-y-3 text-sm text-paper/85">
          {features.map((feature) => (
            <li key={feature} className="flex items-center gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-mint-400/15 text-mint-300">
                <CheckIcon className="h-3.5 w-3.5" />
              </span>
              {feature}
            </li>
          ))}
        </ul>
      </div>

      <div className="relative mt-10">
        <div
          aria-hidden="true"
          className="rounded-3xl border border-white/10 bg-white/[0.045] p-4 backdrop-blur-sm"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="grid h-7 w-7 place-items-center rounded-lg bg-mint-400/15"
              >
                <span className="h-2 w-2 rounded-full bg-mint-300" />
              </span>
              <span
                dir="ltr"
                className="text-2xs font-bold uppercase tracking-[0.28em] text-paper/50"
              >
                Signal View
              </span>
            </div>
            <span
              dir="ltr"
              className="rounded-full bg-mint-400/15 px-2.5 py-1 text-2xs font-bold tracking-widest text-mint-300"
            >
              +12.4%
            </span>
          </div>

          <svg
            aria-hidden="true"
            viewBox="0 0 320 120"
            fill="none"
            className="mt-4 h-28 w-full"
          >
            <path
              d="M0 96H320M0 64H320M0 32H320"
              stroke="white"
              strokeOpacity="0.06"
            />
            <path
              d="M18 94v-18M34 90v-14M50 88v-22M66 84v-16M82 78v-22M98 74v-18M114 76v-20M130 66v-24M146 62v-18M162 58v-22M178 50v-18M194 56v-16M210 46v-22M226 40v-18M242 44v-16M258 34v-20M274 28v-16M290 34v-18M306 22v-16"
              stroke="url(#candle-gradient)"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <path
              d="M8 88c22-4 34-20 54-18 24 3 28 16 52 4 22-11 34-30 58-26 22 4 30 18 52 12 26-7 38-26 88-38"
              stroke={chartTokens.brand.mint300}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <circle cx="312" cy="22" r="4" fill={chartTokens.brand.mint300} />
            <circle cx="312" cy="22" r="8" stroke={chartTokens.brand.mint300} strokeOpacity="0.3" />
            <defs>
              <linearGradient
                id="candle-gradient"
                x1="18"
                y1="80"
                x2="306"
                y2="30"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor={chartTokens.brand.mint400} stopOpacity="0.25" />
                <stop offset="1" stopColor={chartTokens.brand.mint300} stopOpacity="0.9" />
              </linearGradient>
            </defs>
          </svg>
        </div>

        <p className="relative mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-ink/80 px-3 py-1.5 text-caption text-paper/60 backdrop-blur-sm">
          <ShieldCheckIcon className="h-4 w-4 text-mint-300" />
          {messages.authArtFooter}
        </p>
      </div>
    </div>
  );
}
