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
- **حداقل هدف لمسی ۴۴px:** هر عنصر تعاملی (دکمه، لینک، تب، چیپ، آیتم منو، اکشن
  جدول) باید حداقل ارتفاع `min-h-11` (۴۴px) داشته باشد. اندازه بصری می‌تواند کوچک
  بماند (مثلاً آیکن `h-4 w-4` داخل دکمه)، اما ناحیه قابل کلیک نباید کوچک‌تر از
  ۴۴px باشد؛ برای دکمه‌های فقط-آیکن `h-11 w-11` استفاده کنید. لینک‌های متنی
  درون پاراگراف یا متن روان (inline) از این قاعده مستثنا هستند (استثنای inline
  در WCAG 2.5.8 Target Size).
- برای وضعیت‌ها (خطا/هشدار/اطلاع/موفق) از مقیاس‌های معنایی استفاده کنید، نه پالت خام.
- در چارت و SVG، رنگ را از `chartTokens` بگیرید تا همه جا یک منبع داشته باشد.

## کامپوننت‌های پایه (`apps/web/src/components/ui`)

ظاهر مشترک دکمه‌ها، هشدارها و دیالوگ‌ها فقط از این primitives می‌آید تا variantها
دوباره در صفحه‌ها کپی نشوند:

### `Button` (`button.tsx`)

- **variantها:** `primary` (مشکی برند، hover mint)، `secondary` (کاغذی با حاشیه)،
  `danger` (قرمز `danger-700`)، `ghost` (شفاف).
- **اندازه‌ها:** `sm`، `md`، `lg`. همه اندازه‌ها `min-h-11` (۴۴px) دارند تا
  هدف لمسی زیر حداقل پروژه نرود؛ تفاوت اندازه فقط در padding و اندازه متن است.
- حالت‌های `disabled` (کم‌رنگ + cursor ممنوع)، `focus-visible` (outline) و
  `aria-busy` پشتیبانی می‌شوند. `type` پیش‌فرض `button` است؛ برای فرم
  `type="submit"` صریح بدهید.

### `Alert` (`alert.tsx`)

- **toneها:** `error`، `warning`، `info`، `success` (نگاشت به مقیاس‌های معنایی).
- **اندازه‌ها:** `xs`، `sm`، `md` برای متن‌های ریز جدول تا پاراگراف کامل.
- `role` پیش‌فرض `alert` است؛ برای پیام‌های غیرخطا `role="status"` بدهید.
- برای دکمه «تلاش دوباره» یا لینک کنار پیام از prop `action` استفاده کنید
  (در موبایل زیر متن و از `sm` به بعد کنار آن می‌نشیند).
- نقطه ابتدای هشدار تزئینی است (`aria-hidden`)؛ متن پیام باید خودش گویا باشد.

### `StatusBadge` (`status-badge.tsx`)

- **یک نقشه، یک اندازه (issue #47):** همه وضعیت‌ها (Job، Subscription،
  Payment، کاربر ادمین، بلاگ و کلید API) فقط از `STATUS_TONES` در
  `apps/web/src/components/ui/status-badge.tsx` رنگ می‌گیرند. هیچ‌جا روی
  وضعیت به‌صورت محلی branch نکنید و هیچ Badge محلی نسازید.
- اندازه واحد: `rounded-full border px-2.5 py-1 text-caption font-semibold`
  با نقطه تزئینی `aria-hidden` و `data-tone` برای تست/بازرسی.
- برچسب فارسی همچنان از `messages` / `*-messages.ts` هر ناحیه می‌آید
  (primitive متن ثابت ندارد).

**قاعده:** یک کلمه وضعیت = یک tone در همه ناحیه‌ها (داشبورد، پروفایل، ادمین).

| وضعیت | tone | مقیاس رنگی | معنی |
|---|---|---|---|
| `ACTIVE`، `PAID`، `DONE`، `PUBLISHED` | `success` | mint | موفق / فعال / منتشرشده |
| `RUNNING`، `REFUNDED` | `info` | sky | در جریان / بازپرداخت‌شده |
| `PENDING` | `warning` | amber | در انتظار اقدام |
| `FAILED`، `EXPIRED`، `DELETION_REQUESTED` | `error` | red | خطا / پایان ناموفق / حذف |
| `QUEUED`، `CANCELED`، `DISABLED`، `REVOKED`، `DRAFT`، `ARCHIVED` | `neutral` | خاکستری (line/canvas/muted) | غیرفعال / در صف / بایگانی |

نکته‌ها: `EXPIRED` برای Job و Subscription هر دو قرمز است؛ `PENDING` برای
Payment و Subscription هر دو amber؛ `REFUNDED` (به‌جای indigo) sky است؛
`CANCELED` خنثی است. وضعیت ناشناخته در زمان اجرا به `neutral` برمی‌گردد.

### `Dialog` (`modal.tsx` و `confirm-dialog.tsx`)

- `Modal` پوسته دیالوگ مشترک است (focus trap، Escape، قفل اسکرول، بازگرداندن focus).
- `ConfirmDialog` برای تأیید عملیات مخرب: `tone="danger"` (پیش‌فرض)،
  `requireReason` برای دریافت دلیل، و `error`/`busy` برای وضعیت درخواست.
- عملیات مخرب پروفایل (لغو کلید API، بستن نشست، لغو اشتراک و حذف حساب) باید از
  همین دیالوگ تأیید عبور کنند، نه تأیید مرورگر.

### فرم‌ها و اعتبارسنجی

- **مدل واحد (issue #45):** هر فیلد در `blur` و کل فرم در `submit` اعتبارسنجی
  می‌شود. پس از نمایش خطا، هر تغییر همان فیلد دوباره اعتبارسنجی می‌شود: تا وقتی
  مقدار نامعتبر است خطا می‌ماند (یا پیام دقیق‌تر می‌شود) و فقط با معتبر شدن مقدار
  پاک می‌شود؛ اولین keystroke خطا را پاک نمی‌کند.
- `select` و گروه‌های `checkbox` هم دقیقاً همین چرخه را دارند (blur اعتبارسنجی،
  change فقط وقتی خطا نمایش داده شده دوباره اعتبارسنجی می‌کند).
- در submit ناموفق، focus به اولین کنترل دارای `aria-invalid="true"` به ترتیب DOM
  می‌رود، نه دکمه submit؛ برای `fieldset` نامعتبر (گروه checkbox) اولین checkbox
  داخل آن focus می‌گیرد. helper مشترک: `src/hooks/use-focus-first-error.ts` و
  `src/lib/form-errors.ts`.

### قواعد استفاده

- رشته‌های دستی دکمه خطرناک (`bg-danger-700 px-...`) فقط در تعریف primitive
  مجاز است؛ در call site از `<Button variant="danger">` استفاده کنید.
- جعبه‌های خطا/هشدار دستی را با `<Alert>` جایگزین کنید؛ کلاس‌های دستی
  `border-danger-200 bg-danger-50 ...` در call site مجاز نیستند.
- متن فارسی از `messages` / `*-messages.ts` می‌آید؛ primitiveها هیچ متن ثابتی
  ندارند جز پیش‌فرض‌های ConfirmDialog که از `messages` می‌خوانند.

## کنتراست و دسترس‌پذیری (WCAG AA)

حداقل کنتراست برای متن معمولی **۴.۵:۱** و برای متن بزرگ/عناصر گرافیکی **۳:۱** است.
نسبت‌ها با فرمول luminance نسبی WCAG 2.x محاسبه شده‌اند و تست
`apps/web/src/lib/token-contrast.test.ts` آن‌ها را از خود `globals.css` می‌خواند
(بدون تکرار hex در تست).

| جفت توکن | نسبت | حد |
|---|---:|---:|
| `muted` روی `canvas` | ۵.۲۰ | ۴.۵ |
| `muted` روی `paper` | ۵.۵۸ | ۴.۵ |
| `muted` روی سفید (پس‌زمینه ورودی) | ۵.۷۸ | ۴.۵ |
| placeholder (`text-muted` کامل) روی سفید | ۵.۷۸ | ۴.۵ |
| `ink` روی `canvas` / `paper` | ۱۶.۱۳ / ۱۷.۳۲ | ۴.۵ |
| `ink-soft` روی `canvas` / `paper` | ۱۰.۲۱ / ۱۰.۹۶ | ۴.۵ |
| `mint-800` روی `canvas` / `paper` | ۶.۷۶ / ۷.۲۶ | ۴.۵ |
| `mint-700` روی `paper` (حلقه focus) | ۵.۰۶ | ۳ |
| `mint-600` روی `canvas` (آیکون) | ۳.۱۸ | ۳ |
| `paper` روی `ink` (دکمه primary) | ۱۷.۳۲ | ۴.۵ |
| `mint-200` روی `ink` (selection) | ۱۳.۳۵ | ۴.۵ |
| `success-700` روی `success-50` | ۴.۹۱ | ۴.۵ |
| `warning-700` روی `warning-50` | ۴.۸۴ | ۴.۵ |
| `danger-700` روی `danger-50` | ۵.۹۱ | ۴.۵ |
| `info-700` روی `info-50` | ۵.۵۷ | ۴.۵ |

- **تغییر issue #73:** `muted` از `#69726a` (۴.۴۸ روی canvas، ۴.۸۱ روی paper) به
  `#5f6860` تیره شد؛ نام و هویت mint/paper/ink حفظ می‌شود.
- placeholder قبلاً `text-muted/60` بود (۲.۳۶ روی سفید)؛ اکنون با `muted` کامل
  رندر می‌شود. این قاعده در `.input-surface` (globals.css) و جست‌وجوی بلاگ اعمال
  شده است.
- حتی روی تیره‌ترین پس‌زمینه ممکن (canvas با گرادیان `mint-200` ۳۰٪ ≈ `#dff1e3`)
  نسبت `muted` برابر ۴.۹۰ است.
- هر استفاده از `text-muted/NN` روی متن محتوا باید ≥۴.۵:۱ باشد. تنها استثنای
  تزئینی، جداکننده `aria-hidden` با `text-muted/50` در usage-meter است که در
  تست allowlist شده و متن محتوا نیست.
- `chart-tokens.ts` آینه‌ی همین پالت است و مقدار `muted` آن همگام شده است.

### اسکرول افقی و دسترس‌پذیری کیبورد

- هر ناحیه‌ی اسکرول افقی (`overflow-x-auto`) باید با کیبورد قابل اسکرول باشد و نام دسترس‌پذیر داشته باشد.
- برای جدول‌های داده و بلوک‌های کد/JSON: `tabIndex={0}` + `role="region"` + `aria-label` فارسی از
  `messages` یا `*-messages.ts` (مثلاً «جدول پرداخت‌ها»). برچسب باید محتوای همان ناحیه را توصیف کند.
- نوارهای ناوبری (`<nav>`) و tablistها نقش و نام دسترس‌پذیر خود را دارند؛ فقط `tabIndex={0}` اضافه
  می‌شود و `role` آن‌ها بازنویسی نمی‌شود.
- اگر الگوی کارت موبایل وجود دارد (مثل recent-jobs)، جدول دسکتاپ هم ناحیه‌ی نام‌دار و قابل فوکوس
  می‌ماند و در عرض‌های کوچک کارت‌ها نمایش داده می‌شوند.
- استایل فوکوس: `focus-visible:outline-2 focus-visible:outline-offset-2`.
- تست: `npm --prefix apps/web run test` وجود `role=region` + نام + `tabindex=0` را برای هر ناحیه بررسی می‌کند.

## بررسی خودکار

```bash
grep -rnE '#[0-9a-fA-F]{6}' apps/web/src
grep -rnE '(text|rounded|shadow)-\[[^]]+\]' apps/web/src
grep -rnE '\b(bg|text|border|ring|fill|stroke)-(red|amber|sky|indigo)-' apps/web/src
grep -rn "bg-danger-700" apps/web/src --include=*.tsx   # فقط Button (و آیکون تزئینی)
grep -rnE "function .*StatusBadge|const .*StatusBadge" apps/web/src  # فقط ui/status-badge.tsx
npm --prefix apps/web run test -- src/lib/token-contrast.test.ts
npm --prefix apps/web run verify
```
