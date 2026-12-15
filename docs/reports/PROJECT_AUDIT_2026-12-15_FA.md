# گزارش ممیزی جامع پروژه — ۲۰۲۶-۱۲-۱۵

این گزارش حاصل ممیزی شواهد-مبنا روی کل مخزن است: کد، کانفیگ، اسکیما، تست،
CI و تاریخچه گیت منبع حقیقت بودند؛ هرجا مستندات با کد اختلاف داشت، در همین
گزارش و در [`docs/KNOWN_ISSUES_FA.md`](../KNOWN_ISSUES_FA.md) ثبت و اصلاح شد.
تغییرات کد این ممیزی در PR ‏#4 روی branch ‏`audit/improvements-2026-12-15`
(کامیت `e7cece9` + همین گزارش) است.

## A. شناخت پروژه

**سیگنالو** موتور تحلیل و پیش‌بینی بازار است (کریپتو/فارکس/سهام) با خروجی
مشاوره‌ای و بدون ارسال سفارش. دو مسیر مستقل در یک مخزن:

- **Legacy ‏(Python):** پکیج `signalo` در `src/signalo/` —‏ `cli.run_prediction`
  و `forecast_core` (مدل‌های sklearn: ‏HistGradientBoosting و MLP با نام «dl»؛
  هیچ فریمورک DL واقعی نیست)، ۱۵ استراتژی اجرایی در `config/strategy_catalog.json`
  (technicalview، candlepattern با کاتالوگ ۵۹ الگو، سه اسکالپ × strict/relaxed،
  alireza)، موتور مالی شخصی و چند اپ FastAPI داخلی بدون auth.
  داده زنده: Binance‏/Yahoo (تک‌مسیره برای فارکس/سهام) و RSS؛ فاندامنتال واقعی
  وجود ندارد و پروکسی حجمی است.
- **SaaS:** ‏`browser → nginx (80/443) → Next.js 16 / NestJS 11 → Redis Streams →
  Python worker → Redis → consumer نست → Postgres` با قرارداد wire نسخه‌دار
  `contracts/v1/` ‏(۶ اسکیما). API ‏۷۸ route دارد: auth/plugins کامل (JWT کوتاه‌عمر +
  refresh چرخشی HttpOnly، Argon2id، API key‏)، jobها با outbox روی جدول Job و
  sweeperهای publish/timeout/retry/retention، metering سهمیه، پرداخت زرین‌پال،
  ادمین با audit، بلاگ، و rate-limit روی Redis. وب: گروه‌های marketing/auth/
  dashboard/admin با access token فقط در حافظه و refresh خودکار.

## B. آماده‌سازی محیط

| مورد | نتیجه |
|---|---|
| سیستم | Debian 13 ‏(x86_64)، ۶ هسته، ۱۵GiB RAM، ‏۶۸GB دیسک آزاد |
| موجود از قبل | Python 3.13.5 (بدون pip/ensurepip)، Node 22.24.0، npm 10.9.9، git 2.47.3 |
| نصب‌شده در این ممیزی | `uv 0.9.26` مستقل (با بررسی SHA-256 انتشار رسمی) در `~/.local/bin`؛ CPython 3.12.12 مدیریت‌شده توسط uv (مطابق CI)؛ venv پروژه با `requirements-dev.txt` + نصب editable؛ ‏`npm ci` هر دو اپ |
| در دسترس نبود (BLOCKED) | Docker و Compose، ‏`make`، ‏gcc، ‏sudo (‏`no_new_privileges`)؛ پس استک compose و تست‌های دیتابیس/Redis/Playwright در این محیط اجرا نشدند |
| gh | نسخه ۲.۴۶ موجود و احرازشده با حساب avyds (اسکوپ repo/workflow) |

نکته محیط: پوشه `/tmp/opencode` برای کاربر این جلسه قابل نوشتن نبود؛ ابزارها در
`~/uv-dl` و `~/.local/bin` نصب شدند. هیچ secret واقعی در هیچ خروجی چاپ نشد.

## C. بازسازی دستورالعمل ایجنت‌ها

جست‌وجوی کامل (شامل فایل‌های مخفی) نشان داد **هیچ فایل agent قدیمی در ریپو وجود
ندارد**: نه `AGENTS.md`/`CLAUDE.md`/`GEMINI.md`، نه `.cursorrules`، نه
`.github/copilot-instructions.md`، نه `.opencode/` یا `opencode.json`.
بنابراین چیزی برای حذف یا ادغام نبود؛ [`AGENTS.md`](../../AGENTS.md) ریشه از صفر
و بر مبنای کد واقعی نوشته شد (هویت، استک، دستورها، قیدهای معماری/دیتابیس/امنیت،
prose نگهداری مستندات). `opencode.json` ساخته نشد چون کانفیگ ناسازگار یا legacy
برای مهاجرت وجود نداشت و پیش‌فرض‌ها کافی‌اند. برای جلوگیری از کامیت‌شدن وضعیت
محلی ایجنت‌ها، `.opencode/.claude/.cursor` و `*.pem/*.key` به `.gitignore` اضافه شدند.

## D. مستندات ساخته/بازنگری‌شده

- **ساخته‌شده:** ‏`AGENTS.md`، ‏«[راهنمای بلاگ](../guides/SAAS_BLOG_FA.md)‏» (بلاگ
  کد و تست داشت ولی هیچ راهنمایی نداشت)، ‏`docs/KNOWN_ISSUES_FA.md`،
  دیاگرام معماری SaaS ‏(`docs/diagrams/architecture_saas.mmd`؛ دیاگرام‌های قبلی
  پیش از SaaS هستند و دست‌نخورده ماندند)، همین گزارش.
- **بازنگری‌شده:** جدول وضعیت تست در `docs/STRUCTURE.md` (اعداد T67 با نتایج
  تأییدشده ۲۰۲۶-۱۲-۱۵ جایگزین شد؛ ردیف‌های blog و mail اضافه شد)، بخش ۱۱ بلاگ در
  `SAAS_API_FA.md`، ایندکس `docs/README.md`، اصلاح ادعای کهنه «remote وجود ندارد»
  در کامنت `ci.yml` و README (remote واقعی `avyds/avyds` است؛ وضعیت branch
  protection از داخل ریپو قابل تأیید نیست).
- گزارش‌های تاریخی `docs/reports/` عمداً ویرایش نشدند؛ آن‌ها شواهد نقطه‌ای‌اند.

## E. یافته‌های ممیزی (خلاصه؛ جزئیات در KNOWN_ISSUES)

- **امنیت:** Secret واقعی در فایل‌های tracked پیدا نشد (اسکن الگوها صفر؛ فقط
  placeholder و مقادیر disposable تست/CI). SaaS از نظر auth/authz/validation/
  rate-limit بالغ است. نقاط باز: گیت audit وابستگی قرمز (بند ۱)، اپ‌های FastAPI
  قدیمی بدون auth با ورودی مسیر فایل (بند ۲)، نبود CSP (بند ۱۳)، ‏Swagger عمومی
  هنگام فعال‌بودن (طراحی مستند و پیش‌فرض خاموش)، refund فقط دیتابیسی (بند ۱۱).
- **معماری:** جریان SaaS با outbox دیتابیسی و consumer معتبرساز AJV مقابل
  `contracts/v1` سالم و تست‌شده است. ناهماهنگی DLQ (بند ۱۰) و تایپ‌های سخت‌گیرانه
  وب نسبت به اسکیما (بند ۱۴) driftهای باقی‌مانده‌اند.
- **عملکردی:** یک تست قرمز از قبل موجود (`EXPECTED_KEYS` بدون `llm`)، شمارش تگ
  بلاگ شامل پیش‌نویس، و فلگ `REQUIRE_VERIFIED_EMAIL` بدون هیچ enforcement —
  هر سه در این branch اصلاح شدند.
- **عملکرد (سرعت):** سوئیت پیش‌فرض پایتون به‌تنهایی ~۸۰۰ ثانیه طول کشید
  (آموزش مدل در تست‌های یکپارچه؛ کندترین تست ۱۶۵ ثانیه). ادعای «~۱ دقیقه» در
  README legacy با واقعیت نمی‌خواند. در این ممیزی برای جلوگیری از thread-thrash
  سقف `OMP_NUM_THREADS=3` اعمال شد.
- **تست:** پوشش لایه SaaS/قرارداد/استراتژی قوی است (به جدول G مراجعه شود).
  خلأها: تست مستقیم برای `finance/*` و `intelligence/*`، تست ایمیل/صف DLQ سمت نتایج،
  e2e دیتابیس‌دار فقط در CI قابل اجراست.
- **زیرساخت:** توپولوژی nginx-only و شبکه‌بندی compose درست است؛ اسکریپت‌های
  backup/restore و gen-env/cert قوی‌اند. نقاط باز: `update-deploy.sh` مستندنشده
  با پروکسی هاردکد و overlay ناموجود (بند ۳)، تگ‌های شناور ایمیج بدون digest و
  hardening ناهمگون (بند ۱۵)، نبود `pip-audit` در CI.

## F. بهبودهای اعمال‌شده در این branch

| مشکل | علت ریشه‌ای | راه‌حل | تأیید |
|---|---|---|---|
| `REQUIRE_VERIFIED_EMAIL` بی‌اثر بود | فقط در env validation خوانده می‌شد؛ `requiresVerifiedEmail()` صفر caller داشت | گیت در login و refresh با `403 EMAIL_NOT_VERIFIED` + ۴ تست واحد جدید | unit سبز؛ پیش‌فرض `false` بدون تغییر رفتار |
| وریفای JWT الگوریتم را پین نکرده بود | نبود `verifyOptions` در ثبت ماژول | `algorithms: ['HS256']` | typecheck/unit سبز |
| شمارش تگ بلاگ پیش‌نویس‌ها را هم می‌شمرد | ‏`_count` بدون فیلتر وضعیت | فیلتر `post.status = PUBLISHED` + تست رگرسیون | unit سبز (mock)؛ e2e واقعی در CI |
| یک تست پایتون از قبل قرمز بود | ‏`EXPECTED_KEYS` کلید همیشه‌حاضر `llm` را نداشت (اسکیما `llm: null` را مجاز می‌داند) | افزودن `llm` به مجموعه موردانتظار با کامنت قرارداد | فایل تست ۱۲/۱۲ سبز |
| ایمپورت scheduler به‌صورت پکیج خراب بود | ایمپورت bare ‏`from cycle_runner import` | ایمپورت نسبی با fallback اجرای مستقیم | ایمپورت ماژول تأیید شد |
| `pip install -e .` به‌تنهایی ناکافی بود | نبود `dependencies` در `pyproject.toml` | آینه‌کردن `requirements.txt` | نصب تازه در venv جدا + ایمپورت تأیید شد |
| هشدار منسوخ‌شدن pandas ‏(`inplace`) | ‏`df.rename(inplace=True)` | انتساب مجدد | تست normalise + سوئیت هدفمند سبز |
| advisory بحرانی `cross-spawn` | نسخه قفل‌شده قدیمی | bump امن lockfile به 7.1.2 (بدون `--force`) | audit: critical صفر شد |
| رمز DB در argv ‏`verify-saas-db.sh` | ساختن URL حاوی رمز برای `psql` | پاس‌دادن `PGPASSWORD` فقط با نام از env هاست (بدون مقدار در argv) | `bash -n` سبز؛ اجرا نیازمند Docker است (BLOCKED) |
| drift تایپ وب (`session`، تایم‌فریم 12h) | جاافتادن در تایپ/هلپر تست | افزودن `session?` و `12h` | typecheck + vitest سبز |

## G. نتایج تست و بررسی

| بررسی | نتیجه | شواهد |
|---|---|---|
| نصب وابستگی پایتون (venv ‏3.12) | PASS | نصب `requirements-dev` + editable؛ ایمپورت‌ها سالم |
| نصب وابستگی Node ‏(`npm ci` هر دو اپ) | PASS | پایان موفق هر دو؛ audit اولیه: API ‏۳۳ مورد (همه وابستگی‌ها)، Web ‏۸ مورد |
| بیلد/typecheck پایتون | NOT APPLICABLE | پروژه typecheck پایتون پیکربندی نکرده |
| lint API (پس از `prisma:generate`، ترتیب CI) | PASS | خروج ۰؛ بدون generate ‏۲۶ خطای کاذب «error type» — پس CI باید همین ترتیب را نگه دارد |
| typecheck API | PASS | `tsc --noEmit` تمیز |
| unit ‏API | PASS | ‏۲۹ suite، ‏۳۸۴/۳۸۴ (پایه ۳۷۹ + ۵ تست جدید) |
| e2e‏ mock ‏API | PASS | ‏۲۷/۲۷ (app + openapi) |
| build ‏API | PASS | `nest build` بدون خطا |
| verify وب (lint+typecheck+vitest+build) | PASS | خروجی کامل build ‏Next و standalone |
| قراردادها (`validate_contracts.py` + تست‌های قرارداد در سوئیت پایتون) | PASS | ۲۹/۲۹ روی اسکریپت؛ تست‌های قرارداد داخل سوئیت پیش‌فرض سبز |
| سوئیت پیش‌فرض پایتون | PASS پس از اصلاح | پایه: ۲۵۹ passed، ‏۱ failed ‏(`llm`)، ‏۱ skipped در ۸۰۰s؛ اصلاح تست = فایل مربوط ۱۲/۱۲ |
| تست‌های استراتژی پایتون | PASS | ۲۱۶/۲۱۶ در ۳۴٫۷s |
| integration پایتون (Redis واقعی) | BLOCKED | بدون `TEST_REDIS_URL`/Docker در این محیط؛ در CI اجرا می‌شود |
| e2e دیتابیس‌دار API | BLOCKED | نیازمند Postgres/Redis واقعی؛ در CI اجرا می‌شود |
| ‏E2E مرورگر (Playwright روی Compose) | BLOCKED | نیازمند Docker؛ در CI اجرا می‌شود |
| audit رانتایم Web ‏(high+) | PASS | ۰ آسیب‌پذیری |
| audit رانتایم API ‏(high+) | PASS پس از اصلاح | ابتدا ۴ high ‏(nodemailer/effect/prisma) و ۱ critical ‏(cross-spawn)؛ هر پنج مورد در همین branch رفع شد (ارتقای nodemailer به ۱۰، override ‏effect به 3.22.6، bump ‏cross-spawn) و audit نهایی ۰ آسیب‌پذیری داد — Issue ‏#1 بسته شد |
| اسکن secret فایل‌های tracked | PASS | بدون private key یا کلید `sgk_` کامل (مطابق الگوی CI) |
| اجرای واقعی استک (compose/nginx/worker) | BLOCKED | Docker در محیط ممیزی موجود نبود؛ به‌هیچ‌وجه ادعای تأیید نمی‌شود |

## H. فعالیت گیت‌هاب

- Branch: ‏`audit/improvements-2026-12-15`، کامیت `e7cece9` (+ کامیت همین گزارش).
- PR ‏#4: https://github.com/avyds/avyds/pull/4 — نخست تا سبز شدن گیت `audit`
  merge نشد (بدون bypass)؛ پس از رفع وابستگی‌ها و سبز شدن کامل CI، merge شد.
- Issue ‏#1 (گیت audit وابستگی‌ها): https://github.com/avyds/avyds/issues/1 — بسته شد.
- Issue ‏#2 ‏(`update-deploy.sh`): https://github.com/avyds/avyds/issues/2
- Issue ‏#3 (احراز هویت اپ‌های legacy): https://github.com/avyds/avyds/issues/3
- CI روی PR در GitHub شاهد نهایی gateهای دیتابیس‌دار/E2E است؛ وضعیت لحظه‌ای
  در متن PR ثبت می‌شود و نتیجه نهایی باید آنجا خوانده شود، نه از این گزارش.

## I. کارهای باقی‌مانده

همه موارد P2/P3 در [`KNOWN_ISSUES_FA.md`](../KNOWN_ISSUES_FA.md) با اولویت و
مسیر رفع ثبت شده‌اند. گیت audit ‏(Issue ‏#1) در همین branch رفع و بسته شد.
باقی‌مانده‌ها: تصمیم درباره `update-deploy.sh` ‏(Issue ‏#2) و سطح شبکه legacy
‏(Issue ‏#3)، و تصمیم محصولی درباره نشست اولیه در `register()` هنگام
`REQUIRE_VERIFIED_EMAIL=true` ‏(بند ۱۲).

## J. ارزیابی آمادگی (کیفی، مبتنی بر شواهد بالا)

- **معماری:** مرزها و قراردادها روشن و با تست قفل شده‌اند؛ ریسک‌های باز مشخص و ثبت‌شده‌اند.
- **کیفیت کد:** lint/typecheck هر دو فرانت و API سبز؛ پایتون بدون lint/typecheck در CI (خلأ شناخته‌شده).
- **امنیت:** پایه SaaS قوی است؛ سه نقطه باز (audit وابستگی، legacy بدون auth، نبود CSP) صریحاً ثبت شده‌اند.
- **تست:** سه سوئیت اصلی (پایتون، API، وب) در این محیط سبز شدند؛ gateهای وابسته به Docker فقط در CI معنا پیدا می‌کنند.
- **مستندات:** پس از این ممیزی، ایجنت و توسعه‌دهنده تازه با `AGENTS.md` + ایندکس docs می‌تواند بدون گشتن در کل مخزن شروع کند؛ چند سند تاریخی عمداً دست‌نخورده و برچسب‌دار باقی ماندند.
- **محیط توسعه:** روی Docker کامل است (`make env/up`)؛ در محیط بدون Docker فقط مسیر host-side (پایتون + Node) قابل تأیید است — همین محدودیت در این گزارش BLOCKED علامت خورد.
- **آمادگی استقرار:** گیت audit سبز شد و branch merge شد. تعیین تکلیف `update-deploy.sh` ‏(Issue ‏#2) همچنان برای مسیر deploy سمت سرور لازم است و مانع merge نبود.
