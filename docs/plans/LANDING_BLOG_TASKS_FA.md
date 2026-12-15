# تسک‌های لندینگ و بلاگ سیگنالو (Landing & Blog)

> **Round 3 — remaining items done (2026-11-22):**
> - **Markdown + TOC:** `react-markdown` + `remark-gfm` render with theme classes; no raw HTML (`rehype-raw` absent → XSS-safe); `extractBlogToc` (AST-based, skips code fences) + positional heading IDs via `remarkBlogHeadingIds` (same traversal order → always aligned); `<BlogToc>` shown on post pages. Tests: `blog-toc.test.ts` (7) + `blog-markdown.test.tsx` (3, incl. script/img stripping).
> - **Tag management UI (admin):** `components/admin/blog-tags.tsx` (list with counts, create with slug validation, delete with confirm) + 5 tests; wired into `AdminBlogPage`; API helpers reused (`listBlogTags` public, `adminBlogApi.createTag/deleteTag`).
> - **Server-side API reachability (fix):** `serverBaseUrl()` now prefers `API_INTERNAL_URL`; `infra/compose.yml` sets `API_INTERNAL_URL=http://api:3001` on `web` (localhost is unreachable from inside the container; `API_PROXY_TARGET` stays the local-dev default). Without this, all server blog fetches in prod silently fell back to static data. RSS/sitemap absolute URLs prefer `WEB_PUBLIC_URL` with localhost fallback.
> - **Blog helpers moved server-safe:** `parsePage`/`buildBlogQuery`/`buildBlogHref` live in `src/lib/blog-query.ts` (importing them from a `"use client"` file crashed SSR: "cannot invoke a client function from the server").
> - **Fallback data aligned with DB seed:** `blog-data.ts` tags now mirror `seed.sql` slugs/names (`getting-started`, `market-analysis`).
> - **404 rendering — known upstream limitation:** page-level `notFound()` on Next 16.4.6 returns the correct HTTP 404 but serves an empty `<html id="__next_error__">` shell with the boundary only in the RSC payload (upstream vercel/next.js#95613/#98295/#100596/#99287; reproduced with a trivial static page, so unrelated to our code). Router-level 404s render fine. Consequence: E2E asserts 404 **status** (via `request.get`), not rendered copy.
> - **E2E:** `apps/web/e2e/marketing.spec.ts` (6 tests: home, all marketing pages, blog index+tag filter, post detail, 404 statuses, RSS+sitemap) — all green on `next start` (production standalone). `make test-e2e` (full Compose) is blocked in this sandbox by apt/network inside `docker build` (api image `apt-get` fails) — environment limitation, not code; rerun where registry access works.
> - **Rendering directives (verified empirically):** `generateStaticParams` + `searchParams` on one page breaks the production render (`DYNAMIC_SERVER_USAGE` 500) — found via E2E on standalone. Therefore: blog index and tag pages are `force-dynamic` (no static params; tags are admin-managed at runtime anyway); only `[slug]` (no `searchParams`) keeps `generateStaticParams` for the two fallback posts. `WEB_PUBLIC_URL` is now set on `web` in `compose.yml` and the e2e overlay (was missing → RSS/sitemap fell back to localhost:3000 in Compose).
> - **Postgres:** dev/test/e2e all pin `postgres:16`; single-migration multi-`ADD VALUE` is safe, no compat change needed.
>
> **وضعیت پیاده‌سازی (2026-11-22):** برش اولیهٔ فرانت (LND-01, LND-02, LND-05, بخشی از LND-03/04، scaffold بلاگ) پیاده‌سازی شد: `apps/web/src/components/site/*`, `apps/web/src/app/(marketing)/*`, `apps/web/src/lib/blog-data.ts`. هدر/فوتر عمومی، skip link، auth-aware CTAs، منوی موبایل، صفحات placeholder (home/features/pricing/about/blog/contact/faq/terms/privacy) و جزئیات پست بلاگ (استاتیک) آماده‌اند.
>
> **Implementation notes (2026-11-22, post-review fixes):**
> - Content renders as plain paragraphs (no markdown dependency, no dangerouslySetInnerHTML); full markdown rendering deferred.
> - No TOC in MVP (paragraph-structured content).
> - Publishing via PATCH /api/admin/blog/posts/:id {status:'PUBLISHED'}; no separate /publish endpoint (BLOG_POST_PUBLISHED audit recorded on that transition).
> - `tags` API input is an array of existing tag slugs; unknown/invalid slugs return 400 (never silently dropped). No tag-management UI in admin (API only).
> - Post slug is immutable (create-only); PATCH with slug returns 400.
> - Optional fields are cleared on update with explicit null.
> - Admin audit filter constants extended with BLOG_* actions and BLOG target.
>
> **به‌روزرسانی (2026-11-22، شب):**
> - **Backend بلاگ (BLG-01..04) کامل و سبز:** مدل‌های `BlogPost`/`BlogTag`/`BlogPostTag` + enum وضعیت + audit actions/target در schema؛ مایگریشن `20261121183625_add_blog` (روی dev و test DB اعمال شد)؛ `apps/api/src/modules/blog/` (dto/service/controller/admin-controller/module/errors) ثبت‌شده در `AppModule`؛ سید نمونه در `seed.sql`. تست‌ها: unit ‏(`blog.service.spec.ts`، ۷ تست) + ‏e2e ‏(`test/blog.e2e-spec.ts`، ۷ تست، ثبت در `jest-auth-e2e.json`) — همه سبز؛ `test-db-up`/`migrate-test`/`seed-test`/`verify-db` تأیید شد.
> - **Frontend بلاگ (BLG-05..08) کامل:** ‏`src/lib/blog-api.ts` (client + server fetch با fallback استاتیک)، `src/lib/blog-messages.ts`، ‏`src/components/blog/blog-list.tsx` (+ ۲۷ تست)، صفحات `blog/page.tsx` (جست‌وجو/تگ/صفحه‌بندی)، `blog/[slug]/page.tsx` (‏metadata + JSON-LD + مرتبط‌ها)، `blog/tag/[tag]/page.tsx`، ‏`blog/rss.xml/route.ts`، ‏`src/app/sitemap.ts`.
> - **Admin UI بلاگ (LND-08) کامل:** ‏`components/admin/pages/blog-page.tsx` (+ تست)، ‏`app/(admin)/admin/blog/page.tsx`، ورودی ناوبری `admin-shell`، افزودنی‌های `admin-api`/`admin-contracts`/`admin-messages`.

- **نسخه:** 1.0
- **تاریخ:** 2026-11-21
- **مبنای تصمیم:** `docs/plans/SAAS_LAYER_TASKS_FA.md` (فازهای ۰–۶ و ADM) + `saas-lauer.md`
- **وضعیت:** پیشنهادی — منتظر تأیید دامنه و اولویت
- **قاعده:** این سند تنها منبع حقیقت برای دامنه، ترتیب، اولویت و معیار پذیرش کارهای «لندینگ» و «بلاگ» است. هر تغییر دامنه باید اول در همین سند ثبت شود، بعد کد نوشته شود. زمان‌بندی (تاریخ/ساعت) در این سند نمی‌آید؛ فقط وابستگی و اولویت.

---

## ۱. هدف و دامنه

**هدف:** سیگنالو صفحات عمومی (لندینگ) با هدر/فوتر یکپارچه و یک بخش بلاگ (فهرست + جزئیات + مدیریت) داشته باشد تا:
- بازدیدکنندهٔ ناشناس بتواند محصول، قابلیت‌ها، قیمت و بلاگ را ببیند و به ثبت‌نام/ورود هدایت شود.
- محتوای بلاگ قابل مدیریت توسط ادمین باشد و برای SEO (metadata، OpenGraph، JSON-LD، RSS، sitemap) آماده باشد.
- هویت بصری (mint paper theme) و RTL فارسی در همه صفحات عمومی حفظ شود.

**خارج از محدوده (عمداً):**
- CMS خارجی (WordPress/Strapi/Sanity) — در MVP محتوا در DB و از پنل ادمین مدیریت می‌شود.
- کامنت/واکنش کاربران، خبرنامه ایمیلی، جست‌وجوی تمام‌متن پیشرفته، چندزبانه.
- A/B testing، personalization، visual regression.
- انتشار خودکار از Git (MDX در repo) در MVP — MDX فقط به‌عنوان seed/پشتیبان.

---

## ۲. تصمیمات دامنه (قبل از کد)

| موضوع | تصمیم پیشنهادی | دلیل |
|---|---|---|
| مسیر صفحهٔ اصلی | `/` همچنان redirect به `/login` برای ناشناس می‌ماند (رفتار فعلی E2E)؛ لندینگ در `/home` (یا `/welcome`) قرار می‌گیرد. | تغییر `/` شکنندهٔ `e2e/auth.spec.ts` و ذهنیت «auth-first» است. اگر محصول بخواهد marketing-first، تصمیم جداگانه و migration تست لازم دارد. |
| هدر/فوتر عمومی | یک `SiteHeader` و `SiteFooter` مشترک در `(marketing)` route group. | جلوگیری از تکرار؛ سازگار با `AppShell` داشبورد. |
| محتوای بلاگ | DB (Prisma) + پنل ادمین؛ seed ۲–۳ پست نمونه. | مدیریت بدون deploy؛ سازگار با admin موجود. |
| فرمت محتوا | متن ساده پاراگرافی (MVP؛ بدون Markdown — به فاز بعد موکول شد). | امن و بدون sanitizer اضافه. |
| اسلاگ | `a-z0-9-`، unique، تولید خودکار از عنوان (transliterate فارسی → لاتین) یا ورود دستی. | SEO و URL پایدار. |
| وضعیت پست | `DRAFT` / `PUBLISHED` / `ARCHIVED`. | جریان انتشار ساده. |
| تگ | مدل `BlogTag` جدا + رابطهٔ many-to-many. | فیلتر و صفحات تگ. |
| نویسنده | `User` با role ADMIN (یا فیلد `authorName` اختیاری). | استفاده از auth موجود. |
| تصویر کاور | URL (آپلود خارج از MVP؛ در P2 آپلود به object storage). | بدون infra جدید. |
| RSS/sitemap | Route handlers Next.js (`/blog/rss.xml`, `/sitemap.xml`). | بدون سرویس جدا. |

---

## ۳. فهرست لندینگ‌های لازم (Landing Inventory)

| # | صفحه | مسیر | اولویت | هدر | فوتر | یادداشت |
|---|---|---|---|---|---|---|
| L1 | Home / Marketing landing | `/home` (یا `/`) | P0 | ✅ | ✅ | Hero، value props، CTA، social proof، بخش بلاگ اخیر |
| L2 | Features | `/features` | P0 | ✅ | ✅ | قابلیت‌ها، چارت، استراتژی‌ها |
| L3 | Pricing | `/pricing` | P0 | ✅ | ✅ | مقایسه پلن‌ها (لینک به `/plans` برای خرید) |
| L4 | About | `/about` | P1 | ✅ | ✅ | مأموریت، تیم، تماس |
| L5 | Blog index | `/blog` | P0 | ✅ | ✅ | فهرست پست‌ها، تگ، صفحه‌بندی |
| L6 | Blog post | `/blog/[slug]` | P0 | ✅ | ✅ | محتوا (پاراگراف ساده، بدون TOC در MVP)، پست‌های مرتبط |
| L7 | Tag page | `/blog/tag/[tag]` | P1 | ✅ | ✅ | فیلتر بر اساس تگ |
| L8 | FAQ | `/faq` | P1 | ✅ | ✅ | سؤالات متداول |
| L9 | Contact | `/contact` | P2 | ✅ | ✅ | فرم تماس (بدون ارسال ایمیل در MVP) |
| L10 | Terms | `/terms` | P1 | ✅ | ✅ | متن حقوقی (placeholder) |
| L11 | Privacy | `/privacy` | P1 | ✅ | ✅ | متن حقوقی (placeholder) |
| L12 | 404 (not-found) | `not-found.tsx` | P0 | ✅ | ✅ | به‌روزرسانی با SiteHeader/Footer |
| L13 | Error | `error.tsx` / `global-error.tsx` | P1 | ✅ | ✅ | به‌روزرسانی |

**«هدر/فوتر لازم»** = هر صفحهٔ عمومی (L1–L13) باید `SiteHeader` و `SiteFooter` را در `(marketing)/layout.tsx` داشته باشد؛ صفحات `(dashboard)` و `(admin)` و `(auth)` هدر/فوتر خود را حفظ می‌کنند اما باید با هویت بصری هماهنگ باشند.

---

## ۴. قابلیت‌های بلاگ (Blog Capabilities)

### ۴.۱ Backend (NestJS + Prisma)
- مدل‌ها: `BlogPost`, `BlogTag`, `BlogPostTag` (join).
- Enum `BlogPostStatus { DRAFT, PUBLISHED, ARCHIVED }`.
- فیلدهای `BlogPost`: `id`, `slug` (unique), `title`, `excerpt`, `content` (text), `coverImageUrl`, `authorId` (FK User nullable), `authorName` (fallback), `status`, `publishedAt`, `seoTitle`, `seoDescription`, `createdAt`, `updatedAt`.
- Public endpoints:
  - `GET /api/blog/posts` — فهرست منتشرشده، صفحه‌بندی (`page`, `limit`), فیلتر `tag`, جست‌وجوی `q` (title/excerpt).
  - `GET /api/blog/posts/:slug` — جزئیات منتشرشده.
  - `GET /api/blog/tags` — فهرست تگ‌ها با تعداد.
- Admin endpoints (role ADMIN، behind `/api/admin/blog`):
  - `GET /api/admin/blog/posts` (شامل draft/archived)
  - `POST /api/admin/blog/posts`
  - `PATCH /api/admin/blog/posts/:id`
  - `DELETE /api/admin/blog/posts/:id`
  - انتشار از طریق `PATCH /api/admin/blog/posts/:id` با `{status:'PUBLISHED'}` (endpoint جداگانهٔ publish ساخته نشد)
  - `POST /api/admin/blog/tags`, `DELETE /api/admin/blog/tags/:id`
- Audit: افزودن `BLOG_POST_CREATED/UPDATED/PUBLISHED/DELETED` به `AdminAuditAction` (یا استفاده از generic) + `BLOG` به `AdminAuditTarget`.

### ۴.۲ Frontend (Next.js)
- صفحات: `/blog`, `/blog/[slug]`, `/blog/tag/[tag]`.
- کامپوننت‌ها: `BlogCard`, `BlogList`, `BlogPostContent`, `BlogTagPill`, `BlogPagination`, `BlogSearch`.
- رندر پاراگراف ساده (بدون `dangerouslySetInnerHTML`؛ رندر Markdown کامل به فاز بعد موکول شد).
- metadata پویا (title template، OG image، canonical).
- JSON-LD `Article` / `BlogPosting`.
- RSS: `/blog/rss.xml` (Route Handler).
- Sitemap: `/sitemap.xml` (Route Handler) شامل لندینگ‌ها + پست‌ها.

### ۴.۳ محتوا و seed
- ۲–۳ پست نمونهٔ فارسی در `prisma/seed.sql` یا اسکریپت seed جدا.
- تصاویر کاور: placeholder در `/public/blog/`.

---

## ۵. تسک‌ها

### فاز A — زیرساخت عمومی (P0)

#### LND-01 — SiteHeader و SiteFooter مشترک
- **محدوده:** `apps/web/src/components/site/site-header.tsx`, `site-footer.tsx`, `site-nav.ts`.
- **پذیرش:** کامپوننت‌های pure، تست unit (render + nav links)، a11y (skip link، aria-label)، RTL.
- **وابستگی:** هیچ.

#### LND-02 — Route group `(marketing)` + layout
- **محدوده:** `apps/web/src/app/(marketing)/layout.tsx`.
- **پذیرش:** layout با `SiteHeader`/`SiteFooter`، metadata پایه، بدون auth.
- **وابستگی:** LND-01.

#### LND-03 — صفحهٔ Home لندینگ
- **محدوده:** `apps/web/src/app/(marketing)/home/page.tsx` (یا `/` بعد از تصمیم).
- **پذیرش:** Hero، value props، CTA به `/register` و `/login`، بخش «آخرین بلاگ» (mock/empty state).
- **وابستگی:** LND-02.

#### LND-04 — صفحات Features و Pricing
- **محدوده:** `apps/web/src/app/(marketing)/features/page.tsx`, `pricing/page.tsx`.
- **پذیرش:** محتوای استاتیک + لینک به `/plans`.
- **وابستگی:** LND-02.

#### LND-05 — به‌روزرسانی not-found و error
- **محدوده:** `apps/web/src/app/not-found.tsx`, `error.tsx`, `global-error.tsx`.
- **پذیرش:** استفاده از SiteHeader/Footer یا fallback ساده؛ تست.
- **وابستگی:** LND-01.

### فاز B — بلاگ Backend (P0)

#### BLG-01 — Prisma model + migration
- **محدوده:** `apps/api/prisma/schema.prisma`, migration جدید.
- **پذیرش:** `prisma migrate dev` سبز، seed نمونه.
- **وابستگی:** هیچ.

#### BLG-02 — Blog module (service + controller) public
- **محدوده:** `apps/api/src/modules/blog/*`.
- **پذیرش:** endpoints public + unit/e2e tests، validation (slug، pagination limits).
- **وابستگی:** BLG-01.

#### BLG-03 — Admin blog endpoints + audit
- **محدوده:** `apps/api/src/modules/admin/controllers/admin-blog.controller.ts` + service.
- **پذیرش:** CRUD (+ انتشار از طریق PATCH status) + audit log؛ تست‌های auth/role.
- **وابستگی:** BLG-02.

#### BLG-04 — Seed پست‌های نمونه
- **محدوده:** `apps/api/prisma/seed.sql` یا اسکریپت.
- **پذیرش:** `make seed-test` سبز، پست‌ها در `/blog` دیده می‌شوند.
- **وابستگی:** BLG-01.

### فاز C — بلاگ Frontend (P0)

#### BLG-05 — API client + contracts برای بلاگ
- **محدوده:** `apps/web/src/lib/blog-api.ts`, `blog-contracts.ts`, `blog-messages.ts`.
- **پذیرش:** تست unit برای mapping/validation.
- **وابستگی:** BLG-02.

#### BLG-06 — صفحهٔ Blog index + Tag page
- **محدوده:** `apps/web/src/app/(marketing)/blog/page.tsx`, `blog/tag/[tag]/page.tsx`.
- **پذیرش:** فهرست، صفحه‌بندی، فیلتر تگ، empty state.
- **وابستگی:** BLG-05.

#### BLG-07 — صفحهٔ Blog post detail
- **محدوده:** `apps/web/src/app/(marketing)/blog/[slug]/page.tsx`.
- **پذیرش:** رندر پاراگراف، metadata پویا + JSON-LD، پست‌های مرتبط، not-found.
- **وابستگی:** BLG-06.

#### BLG-08 — RSS + Sitemap
- **محدوده:** `apps/web/src/app/blog/rss.xml/route.ts`, `sitemap.xml/route.ts`.
- **پذیرش:** XML معتبر، تست.
- **وابستگی:** BLG-02.

### فاز D — SEO و Polish (P1)

#### LND-06 — Metadata/OG/JSON-LD برای همهٔ لندینگ‌ها
#### LND-07 — صفحات About/FAQ/Terms/Privacy/Contact
#### LND-08 — Admin UI برای بلاگ (پنل)
#### LND-09 — Header/Footer consistency pass روی auth/dashboard/admin

### فاز E — تست و کیفیت (P0/P1)

#### TST-01 — Unit tests (web) برای site components + blog components
#### TST-02 — API tests (unit/e2e) برای blog
#### TST-03 — Playwright E2E: navigation لندینگ، blog flow
#### TST-04 — a11y smoke (keyboard nav، focus) برای header/footer

---

## ۶. ترتیب اجرا و وابستگی‌ها

```text
LND-01 → LND-02 → (LND-03, LND-04, LND-05) [موازی]
BLG-01 → BLG-02 → BLG-03, BLG-04 [موازی]
BLG-02 → BLG-05 → (BLG-06, BLG-07, BLG-08) [BLG-06 قبل BLG-07]
LND-02 + BLG-06 → LND-03 (بخش آخرین بلاگ)
D پس از A/B/C سبز
E همراه هر تسک (TDD)
```

مسیر بحرانی: `LND-01 → LND-02 → LND-03` و `BLG-01 → BLG-02 → BLG-05 → BLG-06 → BLG-07`.

---

## ۷. ساب‌ایجنت لوپ‌ها (Implementation/Test/Review)

برای هر تسک، لوپ زیر تکرار شود تا سبز شود:

1. **implementer** (implementation-engineer): کمترین diff لازم را در پوشه‌های همان تسک می‌نویسد؛ تست‌های رفتاری را قبل از کد (TDD برای منطق/قرارداد).
2. **test-engineer**: تست‌های unit/contract/integration/e2e مربوط را می‌نویسد/اجرا می‌کند؛ مسیر خطا، boundary، concurrency.
3. **code-reviewer**: بررسی correctness، regression، security (XSS در markdown، SQL injection via Prisma params، authz)، missing edge cases، scope creep.
4. اگر یافتهٔ severity ≥ medium: بازگشت به مرحله ۱ با فهرست یافته‌ها.
5. **documentation-engineer**: docs/contracts/messages را به‌روز می‌کند یا صراحتاً «نیازی به داک جدید نیست» می‌نویسد.
6. Gateها: `npm run verify` (web) و `npm run test`/`test:e2e` (api) و `make test-all`/`make test-e2e` در صورت نیاز.

**并行:** تسک‌های مستقل (مثلاً LND-04 و BLG-04) می‌توانند در worktree/branch جدا به صورت موازی اجرا شوند (safe-agent-orchestration).

---

## ۸. دستورهای تست (مرجع)

```bash
# Web
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run test
npm --prefix apps/web run build
npm --prefix apps/web run test:e2e

# API
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build

# Full
make test-all
make test-api-auth
make test-e2e
```

---

## ۹. ریسک‌ها و تله‌ها

1. تغییر `/` به marketing-first شکنندهٔ E2E و ذهنیت auth-first؛ تصمیم جداگانه لازم دارد.
2. XSS از markdown بلاگ — باید sanitize شود (DOMPurify یا allow-list).
3. SEO در Next.js 16 (App Router) — metadata پویا باید در Server Component باشد.
4. slug فارسی در URL — encode/decode و unique constraint.
5. تصاویر کاور بدون object storage — URL خارجی یا placeholder.
6. همگام‌سازی هدر داشبورد/ادمین با SiteHeader — ریسک تکرار؛ فقط consistency pass.
7. RSS/sitemap باید فقط پست‌های PUBLISHED را شامل شود.
8. Rate limit برای public blog endpoints (جلوگیری از scraping) — P1.

---

## ۱۰. معیار پذیرش کلی (Definition of Done)

- [ ] همهٔ صفحات L1–L13 دارای SiteHeader و SiteFooter هستند.
- [ ] بلاگ: فهرست، جزئیات، تگ، RSS، sitemap کار می‌کنند.
- [ ] ادمین می‌تواند پست بسازد/ویرایش/انتشار/حذف کند و audit ثبت می‌شود.
- [ ] تست‌های unit/contract/integration/e2e برای همهٔ مسیرهای جدید سبزند.
- [ ] `make test-all` و (در صورت نیاز) `make test-e2e` سبز.
- [ ] docs/contracts/messages به‌روز شده یا صراحتاً «نیازی نیست» ثبت شده.
- [ ] هیچ `.skip`/`TODO` بدون issue باقی نمانده.

---

## ۱۱. ناشناخته‌ها (Unknowns)

- تصمیم نهایی marketing-first vs auth-first برای `/`.
- انتخاب کتابخانهٔ markdown render (react-markdown vs marked) و sanitization.
- آیا بلاگ نیاز به preview (draft preview URL) دارد؟
- آیا نویسندهٔ پست می‌تواند غیر از ادمین باشد؟
- سیاست تصویر کاور (آپلود vs URL).
- نیاز به صفحهٔ تگ جداگانه یا فیلتر در index کافی است؟

این موارد باید قبل از شروع فاز B/C تأیید شوند.
</content>
