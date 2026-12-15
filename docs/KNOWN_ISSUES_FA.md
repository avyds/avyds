# مسائل شناخته‌شده و بدهی فنی (Known Issues)

این سند وضعیت جاری (پس از ممیزی ۲۰۲۶-۱۲-۱۵) را ثبت می‌کند. گزارش ممیزی کامل:
[`reports/PROJECT_AUDIT_2026-12-15_FA.md`](reports/PROJECT_AUDIT_2026-12-15_FA.md).
اولویت‌ها: P0 بحرانی امنیتی/از دست رفتن داده، P1 نقص جدی عملکردی، P2 مهم، P3 بهبود/نگهداری، P4 اختیاری.
در زمان نگارش **P0/P1 بازی وجود ندارد**؛ موارد زیر عمداً باز نگه داشته شده‌اند.

## P2 — مهم

### ۱. گیت audit وابستگی‌ها قرمز است (API runtime)

در `npm --prefix apps/api audit --omit=dev --audit-level=high` چهار آسیب‌پذیری high باقی است:

- `nodemailer@6.10.1`: زنجیره‌ای از advisoryها (تزریق دستور SMTP، دور زدن اعتبارسنجی دامنه،
  DoSهای پارس) با بازه‌های تا `<=10.1.3`؛ رفع از طریق ارتقای major به `10.6.7`.
- `effect@3.21.0` (و `prisma`/`@prisma/config@6.19.3` که آن را در بر می‌گیرند):
  ‏ReDoS در `Schema.TemplateLiteral` با بازه `<=3.22.0`. ‏`@prisma/config` نسخه effect را
  دقیقاً `3.21.0` پین کرده، پس `npm update effect` اثری ندارد.

آسیب‌پذیری critical ‏`cross-spawn` در همین branch با bump امن به `7.1.2` رفع شد.
Web در سطح high/critical تمیز است (۰ مورد).

**مسیر رفع:** (الف) ارتقای `nodemailer` به major جدید + تست جریان‌های ایمیل با دیتابیس واقعی؛
(ب) برای effect یا انتشار Prisma با effect بالاتر از `3.22.0` یا `overrides` هدفمند همراه با
تست کامل `prisma generate/migrate` روی دیتابیس واقعی. تا آن زمان جاب `audit` و در نتیجه
`ci-success` روی GitHub قرمز می‌ماند — این وضعیت عمداً bypass نشده است.

### ۲. اپ‌های FastAPI قدیمی بدون احراز هویت‌اند

اپ‌های legacy (`signalo.app`، `fastapi_managment`، `fastapi_combined` و APIهای استراتژی‌ها)
هیچ auth/CORS/rate-limit ندارند و `POST /predict` مسیرهای `raw_csv` (خواندن) و `output_dir`
(نوشتن) را از کلاینت می‌گیرد. **فقط روی loopback اجرا شوند**؛ در معرض شبکه عمومی قرار نگیرند.
تصمیم آینده (محدودسازی مسیرها به زیر `data/` یا حذف این اپ‌ها) نیازمند تأیید محصول است.

### ۳. `scripts/update-deploy.sh` مستند نشده و به overlay ناموجود ارجاع می‌دهد

این اسکریپت مسیر deploy متفاوتی از runbook مستند (`make up` در `SAAS_OPERATIONS_FA.md`) است:
میزبان‌های پروکسی هاردکدشده در فایل ترَک‌شده دارد و به `infra/compose.server.yml` ارجاع می‌دهد
که در ریپو وجود ندارد. تصمیم لازم: یا در عملیات مستند و گارد شود (بدون میزبان هاردکد، با overlay
واقعی) یا حذف شود. تا آن تصمیم، در سرورهای دیگر نباید بدون بازبینی اجرا شود.

### ۴. محیط ممیزی بدون Docker؛ چند gate اجرا نشدند

در محیط این ممیزی Docker/make در دسترس نبود، پس این موارد **تأییدنشده**‌اند (نه پاس، نه FAIL):
`make test-api-auth` و migration/seed روی Postgres واقعی، `pytest -m integration` روی Redis واقعی،
`make test-e2e` (Playwright روی Compose)، `make verify-db` و backup/restore واقعی.
این‌ها در CI روی GitHub اجرا می‌شوند؛ نتیجه PR روی آن‌ها شاهد است.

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

### ۷. کانفیگ‌های یتیم

`config/fasttest_config.yaml` و `config/management_config.json` و هر ۱۰ فایل
`config/knowledge_base/*.json` توسط هیچ کدی خوانده نمی‌شوند (PyYAML اصلاً وابستگی نیست؛
مقادیر واقعی در پایتون هاردکدند). `config/strategy_library.json` نیز کپی بلااستفاده از
`strategy_registry.json` است. یا سیم‌کشی شوند یا با برچسب «مرجع تاریخی» حذف شوند.

### ۸. لایه مالی legacy عمدتاً stub است

همه snapshotهای بازار در `src/signalo/finance/` مقدار `unknown` برمی‌گردانند و
`source_registry()` فقط یک لیست ایستا است؛ بنابراین `/management/market-status` همیشه
نامشخص گزارش می‌دهد. تحلیل «fundamental» در هسته نیز پروکسی حجمی است و در
`market_predictor` صراحتاً `fundamental_available=False` است.

### ۹. کد مرده و ماژول‌های بلااستفاده

- ‏`AuthTokenService.deleteStale()` هیچ caller ندارد (سوییپر روزانه‌ای وجود ندارد).
- شماری از ماژول‌های `intelligence/` (از جمله `backtest_engine`، `drift_detector`،
  `paper_trading` و …) در هیچ مسیر production ایمپورت نمی‌شوند.
- ‏`core/strategy_research.py` مسیر پیش‌فرض ناموجود را load می‌کند و `[]` می‌گیرد.

### ۱۰. عدم تقارن DLQ

consumer نتایج API برای پیام‌های نامعتبر، ورودی DLQ با `sourceStream=forecast:results`
می‌نویسد؛ اما اسکریپت `apps/api/scripts/requeue-dlq.ts` فقط ورودی‌های
`sourceStream=forecast:jobs` با payload از نوع `job.v1` را قبول می‌کند. در نتیجه ورودی‌های
ساخته‌شده توسط API هرگز با این اسکریپت replay نمی‌شوند و اکشن audit ‏`DLQ_REPLAYED` نیز
هیچ‌جا ثبت نمی‌شود. مسیر اپراتوری DLQ سمت نتایج نیازمند تصمیم و پیاده‌سازی جداست.

### ۱۱. refund ادمین فقط در دیتابیس است

`POST /admin/payments/:paymentId/refund` وضعیت را `REFUNDED` می‌کند و audit می‌نویسد، اما
هیچ فراخوانی به زرین‌پال ندارد و اشتراک کاربر دست‌نخورده می‌ماند (تا پایان دوره). اگر این
رفتار محصولی عمدی است، در پنل صریح‌تر نمایش داده شود.

### ۱۲. ثبت‌نام با وجود `REQUIRE_VERIFIED_EMAIL=true` نشست صادر می‌کند

پس از اصلاح این ممیزی، ورود و refresh برای ایمیل تأییدنشده رد می‌شوند؛ اما `register()`
هنوز نشست اولیه صادر می‌کند (access token حداکثر ۱۵ دقیقه، refresh آن مسدود است).
اگر معنای موردنظر فلگ «هیچ نشست پیش از تأیید» است، قرارداد register باید جداگانه تغییر کند.

### ۱۳. هدر CSP وجود ندارد

هیچ‌یک از nginx، API ‏(helmet) و Next هدر `Content-Security-Policy` نمی‌فرستند.
افزودنش نیازمند تست روی فرانت و مسیر E2E است. (Swagger در صورت فعال‌بودن عمداً عمومی است؛
در production روشن نماند — پیش‌فرض `ENABLE_SWAGGER=false` درست است.)

### ۱۴. تایپ‌های وب سخت‌گیرانه‌تر از اسکیما

در `apps/web/src/lib/contracts.ts` بخشی از فیلدهای chart/strategy که در اسکیما optional
هستند required تعریف شده‌اند؛ payload حداقلِ معتبر سمت worker از نظر تایپ وب ناسازگار است.
همسانی optional بودن با اسکیما لازم است (تست فعلی فقط fixture غنی را چک می‌کند).
همچنین فرم وب فیلد `session` را نمی‌فرستد (همیشه `utc` از پیش‌فرض API)؛ تایپ
`CreateForecastRequest.session` در این ممیزی اضافه شد ولی UI هنوز آن را exposed نمی‌کند.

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
