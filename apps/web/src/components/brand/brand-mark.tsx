import Link from "next/link";
import { messages } from "@/lib/messages";

interface BrandMarkProps {
  size?: "md" | "lg";
}

export function BrandMark({ size = "md" }: BrandMarkProps) {
  const isLarge = size === "lg";
  const markClasses = isLarge ? "h-12 w-12 rounded-2xl" : "h-10 w-10 rounded-xl";
  const markTextClasses = isLarge ? "text-2xl" : "text-xl";
  const nameClasses = isLarge ? "text-xl" : "text-lg";

  return (
    <span className="inline-flex items-center gap-3">
      <span
        aria-hidden="true"
        className={`relative grid shrink-0 place-items-center overflow-hidden bg-ink shadow-[0_10px_24px_-12px_rgba(20,24,21,0.65)] ${markClasses}`}
      >
        <span className="absolute -bottom-2 -start-2 h-7 w-7 rounded-full bg-mint-400/40" />
        <span className="absolute -end-1 -top-1 h-4 w-4 rounded-full border border-mint-300/30" />
        <span
          className={`relative font-black italic leading-none tracking-tighter text-mint-300 ${markTextClasses}`}
        >
          S
        </span>
        <span className="absolute end-1.5 top-1.5 h-1 w-1 rounded-full bg-mint-400" />
      </span>

      <span className="flex flex-col">
        <span
          className={`font-extrabold leading-none tracking-tight text-ink ${nameClasses}`}
        >
          {messages.appTitle}
        </span>
        <span
          aria-hidden="true"
          dir="ltr"
          className="mt-1.5 text-[9px] font-bold uppercase tracking-[0.34em] text-muted"
        >
          Signalo
        </span>
      </span>
    </span>
  );
}

interface BrandLinkProps extends BrandMarkProps {
  href?: string;
}

export function BrandLink({ size = "md", href = "/" }: BrandLinkProps) {
  return (
    <Link
      href={href}
      className="inline-flex rounded-xl transition-opacity hover:opacity-80"
    >
      <BrandMark size={size} />
    </Link>
  );
}
