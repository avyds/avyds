import Link from "next/link";
import { BrandLink } from "@/components/brand/brand-mark";
import { messages } from "@/lib/messages";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-paper">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <BrandLink href="/" />
            <p className="mt-3 text-sm leading-7 text-muted">
              {messages.appDescription}
            </p>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink">
              محصول
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li>
                <Link href="/features" className="hover:text-ink">
                  قابلیت‌ها
                </Link>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-ink">
                  قیمت‌گذاری
                </Link>
              </li>
              <li>
                <Link href="/blog" className="hover:text-ink">
                  بلاگ
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink">
              شرکت
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li>
                <Link href="/about" className="hover:text-ink">
                  درباره ما
                </Link>
              </li>
              <li>
                <Link href="/contact" className="hover:text-ink">
                  تماس
                </Link>
              </li>
              <li>
                <Link href="/faq" className="hover:text-ink">
                  سؤالات متداول
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-ink">
              حقوقی
            </p>
            <ul className="mt-3 space-y-2 text-sm text-muted">
              <li>
                <Link href="/terms" className="hover:text-ink">
                  شرایط استفاده
                </Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-ink">
                  حریم خصوصی
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-8 flex flex-col gap-2 border-t border-line pt-5 text-xs text-muted sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-mint-500"
            />
            {messages.appDescription}
          </p>
          <p
            dir="ltr"
            className="text-[10px] font-bold uppercase tracking-[0.32em] text-muted"
          >
            Signalo
          </p>
        </div>
      </div>
    </footer>
  );
}
