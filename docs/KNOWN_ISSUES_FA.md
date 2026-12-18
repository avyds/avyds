# مسائل شناخته‌شده و بدهی فنی (Known Issues)

این سند وضعیت جاری (پس از ممیزی ۲۰۲۶-۱۲-۱۵) را ثبت می‌کند. گزارش ممیزی کامل:
[`reports/PROJECT_AUDIT_2026-12-15_FA.md`](reports/PROJECT_AUDIT_2026-12-15_FA.md).
اولویت‌ها: P0 بحرانی امنیتی/از دست رفتن داده، P1 نقص جدی عملکردی، P2 مهم، P3 بهبود/نگهداری، P4 اختیاری.
در زمان نگارش **P0/P1 بازی وجود ندارد**؛ موارد زیر عمداً باز نگه داشته شده‌اند.

## P2 — مهم

### ۱. گیت audit وابستگی‌ها — رفع شد (۲۰۲۶-۱۲-۱۵)

در ابتدا روی API چهار high وجود داشت: زنجیره advisoryهای `nodemailer@6.10.1`
(رفع با ارتقای major به `^10.6.7`؛ سطح استفاده در `mail.service.ts` فقط
`createTransport`/`sendMail` استاندارد است) و ‏`effect@3.21.0` زیر
`@prisma/config@6.19.3` ‏(ReDoS با بازه `<=3.22.0`؛ چون Prisma همان نسخه را exact پین
کرده بود، با override هدفمند `"effect": "3.22.6"` در `apps/api/package.json` رفع شد).
آسیب‌پذیری critical ‏`cross-spawn` نیز با bump به `7.1.2` رفع شده بود.

پس از این اصلاحات، `npm --prefix apps/api audit --omit=dev --audit-level=high`
**۰ آسیب‌پذیری** گزارش می‌دهد و Web هم تمیز است. اعتبارسنجی runtime ‏override ‏effect
با `prisma:generate` و gateهای CI (‏migrate/seed/e2e دیتابیس‌دار) انجام شده است.

**باقی‌مانده:** override پین ‏effect هنگام ارتقای Prisma بازبینی شود (اگر نسخه جدیدتر
Prisma خودش effect امن‌تری آورد، override حذف شود).

### ۲. اپ‌های FastAPI قدیمی بدون احراز هویت‌اند

اپ‌های legacy (`signalo.app`، `fastapi_managment`، `fastapi_combined` و APIهای استراتژی‌ها)
هیچ auth/CORS/rate-limit ندارند. از #11 به بعد، مسیرهای کلاینتی `raw_csv`/`output_dir`/`chart_path`
در مرز API با `resolve_under` در `signalo/paths.py` (با دنبال‌کردن symlink) محدود شده‌اند:
خواندن فقط زیر `data/samples` یا `data/outputs` و نوشتن فقط زیر `data/outputs` با پیش‌فرض‌های
هر اپ زیر آن ریشه (مثل `data/outputs/<app>` در `/predict` و `fasttest` و خرده‌اپ alireza؛
APIهای مالی/ترکیبی پیش‌فرض `data/outputs` دارند و ورودی `output_dir` کلاینتی نمی‌گیرند)؛
نقض با HTTP 422 رد می‌شود. بااین‌حال **فقط روی loopback اجرا شوند**؛
در معرض شبکه عمومی قرار نگیرند. احراز هویت اختیاری توکنی در #3 اضافه شد:
با ست‌بودن `SIGNALO_API_TOKEN` همه مسیرها به‌جز `/health` هدر `Authorization: Bearer` یا
`X-API-Token` می‌خواهند، ولی این توکن جایگزین محدودیت loopback نیست؛ بدون توکن رفتار قبلی
حفظ می‌شود و هشدار startup لاگ می‌شود.

### ۳. `scripts/update-deploy.sh` مستند نشده و به overlay ناموجود ارجاع می‌داد — رفع شد (۲۰۲۶-۱۲-۱۸)

این اسکریپت مسیر deploy متفاوتی از runbook مستند (`make up` در `SAAS_OPERATIONS_FA.md`) است:
میزبان‌های پروکسی هاردکدشده در فایل ترَک‌شده داشت و به `infra/compose.server.yml` ارجاع می‌داد
که در ریپو وجود ندارد. تصمیم (issue #2): مسیر نگه داشته شد و در `SAAS_OPERATIONS_FA.md` بخش ۲
مستند شد؛ میزبان‌های پروکسی با `PROXY_URL`/`UPDATE_DEPLOY_PROXIES` (env فرایند، عمداً نه
`infra/.env`) جایگزین شدند و ارجاع به overlay ناموجود به‌همراه مسیر legacy builder
(`DOCKER_BUILDKIT=0`/`COMPOSE_BUILD_NETWORK=host`) حذف شد.

**باقی‌مانده:** این مسیر backup خودکار ندارد؛ اپراتور قبل از اجرا `make backup` بگیرد.

### ۴. محیط ممیزی بدون Docker؛ چند gate اجرا نشدند

در محیط این ممیزی Docker/make در دسترس نبود، پس این موارد مستقیماً **تأییدنشده**‌ند (نه پاس، نه FAIL)
و در CI روی GitHub اجرا شدند. دو نقص واقعی هم در مسیر CI پیدا و در همین branch رفع شد:
(الف) انتظار کهنه `includeLlm` در `jobs.e2e-spec`، و (ب) فایل `infra/.env.example` که به‌خاطر
الگوی `.env.*` در `.gitignore` هرگز وارد git نشده بود و `make env` را در checkout تازه
می‌شکست — negation ‏`!.env.example` اضافه و فایل (فقط placeholder) track شد.

## P3 — بهبود و نگهداری

### ۵. پین pandas در worker در برابر legacy

`requirements-worker.txt` مقدار `pandas>=2.0,<3` را با کامنت «pandas 3 مقایسه‌های
`DataFrame.attrs` در `core.indi` را می‌شکند» پین کرده، ولی `requirements.txt` بدون سقف است.
در ممیزی، سوئیت پیش‌فرض پایتون (۲۶۰ تست) روی pandas 3.1.2 سبز شد (به‌جز یک نقص مستقل `llm`
که اصلاح شد) و هشدار منسوخ‌شدن `inplace` در `data_pipeline` نیز رفع شد. پین worker به‌صورت
محافظه‌کارانه باقی ماند؛ اگر در آینده مسیر کندل زنده روی pandas 3 مشکلی نشان داد، اول همان‌جا
بازتولید شود. هنگام انتشار pandas 4.0 رفتار `attrs` دوباره تست شود.

### ۶. `bfill` در اندیکاتورها و ادعای «بدون نشت داده»

`core/indi.py` از پرکردن عقب‌به‌جلو (bfill) استفاده می‌کند که مقدار آینده را به گذشته تزریق
می‌کند؛ این با توصیف «leakage-safe» در داک‌استرینگ `core/models.py` ناسازگار است
(مسیر جدیدتر `market_predictor` صراحتاً bfill نمی‌کند). تغییر رفتار پیش‌بینی دارد و نیازمند
آزمایش آفلاین/بک‌تست مقایسه‌ای است؛ فعلاً فقط ثبت می‌شود.

### ۷. کانفیگ‌های یتیم (رفع‌شده در issue #60)

`config/fasttest_config.yaml`، `config/management_config.json` و هر ۱۰ فایل
`config/knowledge_base/*.json` حذف شدند؛ هیچ کدی آن‌ها را نمی‌خواند (PyYAML اصلاً
وابستگی نیست و قواعد واقعی در `src/signalo/finance/engine.py` هاردکد شده‌اند).
`config/strategy_library.json` حفظ شد چون `tests/test_strategy_registry_consistency.py`
آن را با `strategy_registry.json` مقایسه می‌کند.

### ۸. لایه مالی legacy عمدتاً stub است

همه snapshotهای بازار در `src/signalo/finance/` مقدار `unknown` برمی‌گردانند و
`source_registry()` فقط یک لیست ایستا است؛ بنابراین `/management/market-status` همیشه
نامشخص گزارش می‌دهد. تحلیل «fundamental» در هسته نیز پروکسی حجمی است و در
`market_predictor` صراحتاً `fundamental_available=False` است.

### ۹. کد مرده و ماژول‌های بلااستفاده

- ‏`AuthTokenService.deleteStale()` از طریق `AuthRetentionSweeper` روزانه اجرا می‌شود (issue #14، رفع شد)؛ ردیف‌های `refresh_tokens` هم با grace ‏`REFRESH_TOKEN_RETENTION_DAYS` پاک می‌شوند.
- شماری از ماژول‌های مرده `intelligence/` (۱۷ ماژول شامل `backtest_engine`، `drift_detector`، `paper_trading`، `news_intelligence`/`news_engine` و …) و `core/strategy_research.py` در issue #48 حذف شدند؛ گارد `tests/test_import_graph.py` از بازگشت آن‌ها جلوگیری می‌کند.

### ۱۰. عدم تقارن DLQ (رفع‌شده در issue ‏#16)

اسکریپت `apps/api/scripts/requeue-dlq.ts` ورودی‌های DLQ سمت نتایج
(`sourceStream=forecast:results`) را پس از اعتبارسنجی `contracts/v1` به results stream
re-drive می‌کند و برای هر replay موفق در حالت apply ردیف audit ‏`DLQ_REPLAYED` می‌نویسد؛
ورودی نامعتبر سمت نتایج عمداً در DLQ skip می‌ماند. جزئیات معنای replay و ترتیب
audit در بخش DLQ راهنمای عملیات آمده است.

### ۱۱. refund ادمین فقط در دیتابیس است

`POST /admin/payments/:paymentId/refund` وضعیت را `REFUNDED` می‌کند و audit می‌نویسد، اما
هیچ فراخوانی به زرین‌پال ندارد و اشتراک کاربر دست‌نخورده می‌ماند (تا پایان دوره). اگر این
رفتار محصولی عمدی است، در پنل صریح‌تر نمایش داده شود.

### ۱۲. ثبت‌نام با وجود `REQUIRE_VERIFIED_EMAIL=true` نشست صادر می‌کند — رفع شد (#38)

اکنون `register` با فلگ روشن هیچ access token یا cookie `signalo_refresh` صادر نمی‌کند و
پاسخ `{ user, requiresEmailVerification: true }` است؛ ورود و refresh قبل از تأیید ایمیل
رد می‌شوند و بعد از تأیید، `login` نشست می‌دهد. وب در این حالت به صفحه پیام تأیید ایمیل
می‌رود و با فلگ خاموش رفتار قبلی حفظ شده است. ارسال مجدد لینک تأیید بدون نشست هنوز
مسیر جداگانه‌ای ندارد.

### ۱۳. هدر CSP وجود ندارد — رفع شد (#36)

لبه‌ی nginx اکنون برای پاسخ‌های HTML وب یک `Content-Security-Policy` enforcing می‌فرستد
(`infra/nginx/conf.d/default.conf`، `infra/nginx/host/signalo.avyd.ir.conf` و
`infra/nginx/conf.d/e2e.conf`). API ‏(helmet) سیاست خودش را نگه می‌دارد و مسیر `/api/`
عمداً از سیاست وب مستثنی است تا دو CSP هم‌زمان اعمال نشوند. جزئیات directiveها، جدول
سیاست و مسیر rollout در `docs/guides/SAAS_OPERATIONS_FA.md` بخش ۱۶ آمده است.
(Swagger در صورت فعال‌بودن عمداً عمومی است؛ در production روشن نماند — پیش‌فرض
`ENABLE_SWAGGER=false` درست است.)

### ۱۴. تایپ‌های وب سخت‌گیرانه‌تر از اسکیما — رفع شد (#25)

در `apps/web/src/lib/contracts.ts` بخشی از فیلدهای chart/strategy که در اسکیما optional
بودند required تعریف شده بودند؛ payload حداقلِ معتبر سمت worker از نظر تایپ وب ناسازگار بود.
اکنون optional بودن تایپ‌های `forecast-result` (از جمله همه‌ی فیلدهای `ChartOverlay` و
`strategy`/`chart` برابر `null`) دقیقاً با `contracts/v1/forecast-result.schema.json` هم‌تراز
است، رندررهای chart/strategy در برابر آرایه/فیلد غایب گارد دارند و فرم وب سلکت `session` را
با پیش‌فرض `utc` (پیش‌فرض API) نمایش و ارسال می‌کند. payload حداقلِ معتبر در تست‌های
`contract-fixture.test.ts`، `chart-data.test.ts` و `forecast-result-view.test.tsx` پوشش داده می‌شود.

### ۱۵. سختی‌گیری ناهمگون ایمیج‌ها

فقط worker با `read_only` و `no-new-privileges` اجرا می‌شود؛ api/web/nginx/postgres/redis
ریشه‌نوشتنی پیش‌فرض دارند و تگ‌های پایه (node/python/postgres/redis/nginx) digest پین
نشده‌اند. ایمیج runtime ‏API همچنین `src/` و اسکریپت‌های ts-node و devDependencyها را حمل
می‌کند. یکسان‌سازی hardening و پین digest در برنامه آینده است.

### ۱۶. مستندات و دیاگرام‌های تاریخی

گزارش‌های `docs/reports/` شواهد نقطه‌ای دوره‌ها هستند و عمداً ویرایش نمی‌شوند؛ مسیرها و
شمارش‌های تست در آن‌ها ممکن است با امروز فرق کند. دیاگرام‌های
`docs/diagrams/{architecture,dfd_level1,uml_classes}` پیش از SaaS هستند؛ دیاگرام جاری
`architecture_saas.mmd` اضافه شد (رندر PNG آن به mermaid CLI نیاز دارد و هنوز ساخته نشده).
