# سیستم طراحی و توکن‌های وب (SaaS)

این سند منبع حقیقت توکن‌های ظاهری `apps/web` است. هویت بصری پروژه (mint/paper/ink و
تایپوگرافی Vazirmatn) حفظ شده است و هدف این سیستم «توکن‌سازی» است، نه rebrand.

## دو محل تعریف

1. **`apps/web/src/app/globals.css` در بلوک `@theme`** — منبع حقیقت توکن‌های CSS
   (رنگ‌های برند، مقیاس‌های معنایی، سطح‌ها، شعاع، اندازه متن و سایه).
2. **`apps/web/src/lib/chart-tokens.ts`** — تنها منبع حقیقت رنگ‌های «لیترال» برای جاهایی
   که CSS var قابل استفاده نیست: چارت‌های canvas (lightweight-charts)، SVGهای inline و
   متادیتای Next.js (`themeColor`). هر رنگ شش‌رقمی/هشت‌رقمی در TSX فقط باید از این مپ
   بیاید.

استثنای مستند: `apps/web/src/app/icon.svg` یک دارایی استاتیک favicon است و در بستر
بارگذاری مرورگر به CSS یا TS دسترسی ندارد؛ رنگ‌های برند در آن به‌صورت لیترال باقی
می‌مانند.

## مقیاس‌های معنایی (و معادل قبلی)

| توکن | معادل قبلی (Tailwind) |
|---|---|
| `success-*` | `mint-*` (برند) |
| `warning-*` | `amber-*` |
| `danger-*` | `red-*` |
| `info-*` | `sky-*` |
| `accent-*` | `indigo-*` |
| `surface-{success,warning,danger,info}` | رنگ‌های ۵۰ همان مقیاس |
| `surface-*-strong` | رنگ‌های ۱۰۰ همان مقیاس |

مقادیر hex دقیقاً برابر پالت قبلی‌اند؛ بنابراین توکن‌سازی ظاهر را تغییر نمی‌دهد. برای
تغییر تم آینده فقط همین مقیاس‌ها کافی است.

## مقیاس‌های اندازه

- **متن:** `text-nano` (۹px)، `text-2xs` (۱۰px)، `text-caption` (۱۱px)،
  `text-body` (۱۳px)، `text-subtitle` (۱۵px)، `text-hero` (2.75rem)،
  `text-watermark` (17rem).
- **شعاع:** `rounded-dialog` (1.5rem)، `rounded-card` (1.75rem)،
  `rounded-panel` (2rem).
- **سایه:** `shadow-raise`، `shadow-raise-sm`، `shadow-pop`، `shadow-deep`،
  `shadow-float-lg` (به‌همراه `shadow-card` و `shadow-float` قبلی).
- **فونت:** `font-sans` (Vazirmatn) و `font-mono` (مونو سیستمی با اولویت
  `ui-monospace` و JetBrains Mono در صورت نصب).

## قواعد

- در `apps/web/src` هیچ hex خامی به‌جز `globals.css`، `chart-tokens.ts` و
  `icon.svg` (استثنا) مجاز نیست.
- هیچ کلاس arbitrary برای متن/شعاع/سایه (`text-[Npx]`، `rounded-[...]`،
  `shadow-[...]`) مجاز نیست؛ از توکن‌های بالا استفاده کنید.
- برای وضعیت‌ها (خطا/هشدار/اطلاع/موفق) از مقیاس‌های معنایی استفاده کنید، نه پالت خام.
- در چارت و SVG، رنگ را از `chartTokens` بگیرید تا همه جا یک منبع داشته باشد.

## بررسی خودکار

```bash
grep -rnE '#[0-9a-fA-F]{6}' apps/web/src
grep -rnE '(text|rounded|shadow)-\[[^]]+\]' apps/web/src
grep -rnE '\b(bg|text|border|ring|fill|stroke)-(red|amber|sky|indigo)-' apps/web/src
npm --prefix apps/web run verify
```
