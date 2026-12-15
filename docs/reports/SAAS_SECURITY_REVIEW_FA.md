# گزارش امنیتی لایه SaaS سیگنالو (T65)

- **تسک:** T65 — Security review
- **تاریخ:** ۲۰۲۶-۱۱-۱۷
- **مبنا:** [`docs/plans/SAAS_LAYER_TASKS_FA.md`](../plans/SAAS_LAYER_TASKS_FA.md) (T65، بخش ۱۰ و ۱۱)
- **پایه‌ی بررسی:** commit `78bd907` (T64) + تغییرات اصلاحی T65 در همین تحویل
- **وضعیت پذیرش:** **Accepted** — هیچ یافته‌ی Critical/High باز نمانده است؛ ۲ High، ۱ Medium و ۱ Low اصلاح شدند و ریسک‌های Medium/Low باقی‌مانده با owner/target در بخش ۵ و ۸ ثبت شده‌اند.

## ۱. خلاصه اجرایی

این review روی مرز واقعی استک انجام شد: nginx روی 80/443، API پشت آن، Web، worker، Postgres و Redis. مسیرهای auth/authz، IDOR، refresh rotation، API key، validation و body limit، CORS/CSRF، cookie، header/TLS، secret و log، image/network، dependency audit و rate limit با کد، تست یا بررسی دستی روی stack اجراشده بررسی شدند. هیچ کاهش امنیتی برای سبز کردن gate انجام نشد.

| شدت | تعداد | وضعیت |
|---|---:|---|
| Critical | ۰ | — |
| High | ۲ | هر دو Fixed؛ صفر باز |
| Medium | ۲ | ۱ Fixed، ۱ Accepted |
| Low | ۷ | ۱ Fixed، ۶ Accepted با owner/target |

یافته‌های مهم:

1. **SEC-01 (High, Fixed):** API key می‌توانست خودش key جدید بسازد/revoke کند. این یعنی یک key لو رفته می‌توانست بعد از revoke هم با key جایگزین زنده بماند. مدیریت key اکنون `@JwtOnly()` است و `X-API-Key` در `/api/api-keys` پاسخ `403 FORBIDDEN` می‌گیرد.
2. **SEC-02 (High, Fixed):** `deepmerge-ts@7.1.5` در درخت dependency runtime (از طریق `@prisma/config` در `prisma`) دارای advisory High با اثر stack exhaustion بود. با override سازگار به `8.0.2` و تست کامل Prisma/API برطرف شد؛ `npm audit --omit=dev` اکنون صفر است.
3. **SEC-03 (Medium, Fixed):** `NODE_ENV` در `infra/.env` نبود و Compose هم آن را ست نمی‌کرد؛ بنابراین API در deployment با پیش‌فرض `development` بالا می‌آمد و refresh cookie پرچم `Secure` نمی‌گرفت. Compose اکنون صریحاً `NODE_ENV=production` برای `api` ست می‌کند و overlay E2E آن را `test` نگه می‌دارد.
4. **SEC-04 (Low, Fixed):** پاسخ‌های API هدر `Cache-Control: no-store` نداشتند. یک middleware سراسری اضافه شد و با تست و curl تأیید شد.

شواهد کلیدی:

- `make test-api-auth`: **۱۲ suite، ۸۴ test PASS** (شامل `security.e2e-spec.ts` و تست جدید JWT-only در `api-keys.e2e-spec.ts`).
- `make test-all`: **PASS**؛ Python ۱۹۳ passed و ۱ skipped در ۸۳۸٫۶۴s؛ contract ۸۲ passed + ۲۶ بررسی validator؛ web ۱۳۶ test.
- `npm --prefix apps/api audit --omit=dev` و `npm --prefix apps/web audit --omit=dev`: **۰ vulnerability**.
- body 70KB از مسیر nginx → **413**؛ body 60KB → **400 validation** (یعنی درخواست به API رسیده، نه اینکه همه چیز با 413 رد شود).
- cookie در production: `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`.
- `docker inspect`: فقط nginx `80/443`؛ `PortBindings` بقیه خالی؛ worker `ReadonlyRootfs=true` و `no-new-privileges:true`؛ uid غیر صفر.

## ۲. دامنه و commit

- **تاریخ بررسی:** ۲۰۲۶-۱۱-۱۷
- **پایه:** `78bd907 feat(saas): add T64 database retention`
- **سرویس‌های بررسی‌شده:** nginx، API (NestJS)، Web (Next.js)، worker (Python)، Postgres، Redis، Dockerfileها، Compose و اسکریپت‌های ops.
- **کد بررسی‌شده:** `apps/api/src/**` (auth، api-keys، jobs، metering، rate-limit، common، config)، `apps/api/test/**`، `apps/web/src/**`، `src/signalo/saas/logging.py` و worker، `infra/**`، `scripts/**`، `contracts/v1/*.schema.json`.
- **خارج از محدوده:** CI/GitHub Actions (T66)، OpenAPI (T67)، 2FA/email verification/password reset، CSP سخت‌گیرانه و certbot، Kubernetes/HA/autoscaling، Trivy/Snyk اجباری و image signing، تغییر قرارداد wire v1 و بازنویسی معماری auth.

## ۳. روش بررسی

1. **Code review هدفمند:** مسیر auth از controller تا guard و Prisma؛ API key؛ refresh rotation؛ validation pipe؛ CORS؛ cookie options؛ error filter؛ logging؛ rate-limit storage؛ nginx و Dockerfileها.
2. **اجرای تست‌های موجود و جدید:** unit/e2e mock، e2e با Postgres/Redis واقعی، Playwright از nginx تا worker.
3. **بررسی دستی روی stack اجراشده:** headerها، TLS، cookie واقعی، body limit، CORS، portها، non-root/read-only، image contents و log scan.
4. **Dependency audit:** `npm audit` برای API/Web با و بدون dev dependencyها؛ `pip-audit` بررسی شد ولی نصب نبود (بخش ۶).
5. **جست‌وجوی الگوهای پرخطر:** raw SQL interpolation، `dangerouslySetInnerHTML`/`innerHTML`، `localStorage`/`sessionStorage`، fetch/readFile با ورودی کاربر، `@Public()` و log کردن body/header.

## ۴. چک‌لیست بررسی

| حوزه | وضعیت | شاهد |
|---|---|---|
| auth: register/login/refresh/logout/me | PASS | `apps/api/test/auth.e2e-spec.ts:131` (register)، `:204` (login)، `:226` (me)، `:281` (rotation)، `:342` (logout)؛ `auth.controller.ts:47-112` |
| JWT و API key | PASS | `jwt-auth.guard.ts:30-60`؛ `auth.guard.ts:37-79`؛ `api-keys.e2e-spec.ts:249` (X-API-Key روی route محافظت‌شده) |
| IDOR job | PASS | `jobs.e2e-spec.ts:252` → job کاربر دیگر `404 NOT_FOUND` |
| IDOR API key | PASS | `api-keys.e2e-spec.ts:311` → revoke key کاربر دیگر `404`؛ list فقط keyهای مالک |
| token expired | PASS | `auth.e2e-spec.ts:263` → access منقضی `401` |
| refresh کهنه/revoked | PASS | `auth.e2e-spec.ts:281` (reuse قدیمی `401`)، `:359` (بعد از logout `401`) |
| refresh rotation | PASS | `auth.service.ts:109-164` (revoke اتمیک + ساخت token جدید)؛ `auth.e2e-spec.ts:281` |
| API key revoked/invalid/foreign | PASS | `api-keys.e2e-spec.ts:287`، `:384`؛ `api-keys.service.ts:142-192` (hash مقایسه‌ی constant-time، revoked check) |
| هر دو header `Authorization` و `X-API-Key` | PASS | `api-keys.e2e-spec.ts:347`؛ `auth.guard.ts:44-46` |
| routeهای `@Public()` فقط health/plans/auth | PASS | grep: فقط `auth.controller.ts:40`، `health.controller.ts:12`، `plans.controller.ts:7` |
| مدیریت API key با خود API key | PASS (Fixed) | `api-keys.controller.ts:20-22` + `jwt-only.decorator.ts:4-10`؛ تست `api-keys.e2e-spec.ts:218` → `403` |
| rate limit login/register/forecast | PASS | `rate-limit.e2e-spec.ts:154` (login)، `:210` (register)، `:237` (forecast)؛ `rate-limit.constants.ts:3-14` |
| rate limit health skip | PASS | `rate-limit.e2e-spec.ts:182-198`؛ `health.controller.ts:12-13` (`@SkipThrottle`) |
| rate limit و XFF جعلی پشت nginx | PASS | بررسی دستی: ۶ login با `X-Forwarded-For` متفاوت از همان client → درخواست ششم `429`؛ یعنی bucket روی IP واقعی appendشده توسط nginx است، نه مقدار جعلی |
| user enumeration پیام login | PASS (Accepted Low) | `auth.e2e-spec.ts:180` → پیام یکسان؛ residual timing/register-409 در SEC-06 |
| validation: فیلد ناشناخته/raw_csv/output_dir/futures/leverage | PASS | `jobs.e2e-spec.ts:262-281`؛ `ValidationPipe` در `app.setup.ts:26-32` |
| validation: symbol/timeframe/analysis/method/candles/session | PASS | `create-forecast.dto.ts:31-65`؛ contract `contracts/v1/forecast-request.schema.json` |
| body >64KB از nginx | PASS | بررسی دستی: 70KB → `413 Request Entity Too Large`؛ 60KB → `400 validation` |
| JSON نامعتبر/نوع اشتباه | PASS | `security.e2e-spec.ts:47`، `:67` → `400 INVALID_REQUEST` با `requestId` و بدون stack |
| SQL injection | PASS | همه queryها Prisma هستند؛ تنها raw queryها tagged template با پارامتر هستند: `metering.service.ts:69-71` (`${userId}::uuid`) و `health.service.ts:32` (`SELECT 1`)؛ `db-restore.sh:98-106` نام DB را validate می‌کند |
| SSRF/path traversal | PASS (Accepted Low) | هیچ URL/مسیر فایل از کاربر به `fetch`/`readFile` API داده نمی‌شود؛ `result-contract.validator.ts:30` فقط schema ثابت می‌خواند؛ worker fixture path فقط env است (`settings.py:128-137`)؛ residual symbol در SEC-09 |
| XSS در Web | PASS | grep برای `dangerouslySetInnerHTML`/`innerHTML`/`eval`/`javascript:` → هیچ مورد؛ warning/errorها به‌صورت متن React رندر می‌شوند (`warnings-list.tsx:36-42`) |
| CORS بسته | PASS | `app.setup.ts:37-38`؛ `app.e2e-spec.ts:181` → بدون `Access-Control-Allow-Origin`؛ بررسی دستی با Origin خارجی هم هدر CORS برنگرداند |
| CSRF: state-changing فقط Bearer/API key | PASS | `security.e2e-spec.ts:82` → فقط refresh cookie روی `/api/forecast` = `401`؛ cookie-only refresh/logout با `SameSite=Strict` |
| cookie flags | PASS | `auth.controller.ts:133-139`؛ `auth.e2e-spec.ts:68-74` (dev بدون Secure)؛ بررسی production با curl: `HttpOnly; Secure; SameSite=Strict; Path=/api/auth` |
| `NODE_ENV=production` در deployment | PASS (Fixed) | `infra/compose.yml:76-83`؛ `docker compose exec api printenv NODE_ENV` → `production`؛ overlay E2E: `infra/compose.e2e.yml:32` |
| access token فقط در memory | PASS | `apps/web/src/lib/auth-store.ts:1-9`؛ grep برای localStorage/sessionStorage/document.cookie → هیچ مورد؛ `auth-provider.tsx:81-85` |
| nginx headers | PASS | `infra/nginx/conf.d/default.conf:22-26`؛ بررسی HTTPS: HSTS، nosniff، XFO DENY، Referrer، Permissions؛ `server_tokens off` در `nginx.conf:29-30` |
| API helmet / x-powered-by / cache | PASS | `app.setup.ts:14-24`؛ `app.e2e-spec.ts:190-195`؛ `security.e2e-spec.ts:35-45`؛ هدر واقعی API شامل CSP، COOP/CORP، `Cache-Control: no-store` و بدون `X-Powered-By` |
| TLS | PASS | `default.conf:16` فقط TLSv1.2/1.3؛ handshake واقعی TLSv1.2 سبز؛ cert/key permission: dir `700`، key `600`، cert `644` |
| secretها خارج از git/image | PASS | `infra/.env`، `infra/certs/` و `backups/` ignored؛ `.dockerignore` شامل `infra/.env`، `infra/certs`، `.env*`، `/backups`، `*.dump`؛ جست‌وجوی secret در history سه image = ۰ match؛ فایل `.env`/cert/backup در image نبود |
| log redaction | PASS | `logging.interceptor.ts:53-71` فقط method/path/status/duration/requestId؛ `src/signalo/saas/logging.py:17-46` allow-list + redaction؛ تست `tests/saas/unit/test_logging.py:25,53,70`؛ scan log زنده: هیچ الگوی token/key/password پیدا نشد |
| 5xx بدون stack/secret | PASS | `api-exception.filter.ts:125-129`؛ `api-exception.filter.spec.ts:62-77` |
| image/runtime | PASS | `api.Dockerfile:57` (`USER node`)، `web.Dockerfile:42` (`USER node`)، `worker.Dockerfile:42` (`USER app`)؛ uid واقعی: api/web `1000`، worker `999`؛ worker `ReadonlyRootfs=true`، `tmpfs=/tmp`، `no-new-privileges` |
| network/ports | PASS | `infra/compose.yml:128-132` فقط nginx port دارد؛ `PortBindings` برای api/web/worker/postgres/redis = `{}` |
| dependency audit | PASS | API/Web prod: ۰؛ dev: فقط Moderate (بخش ۶)؛ High runtime با override رفع شد |
| rate limit fail-open | PASS (Accepted Low) | `redis-throttler.storage.ts:18-45`؛ تست unit؛ در قطعی Redis دسترسی قطع نمی‌شود ولی authorization تحت تأثیر نیست |
| backup/ops | PASS | `scripts/db-backup.sh:62-107` (umask 077، dir 700، file 600، TOC check)؛ `scripts/db-restore.sh:98-106,169-190` (validate/safety rail)؛ backupها ignored؛ T63/T64 شواهد restore و retention دارند |

## ۵. جدول یافته‌ها

| ID | عنوان | Severity | فایل/خط | Impact | Remediation | Status | Owner/Target |
|---|---|---|---|---|---|---|---|
| SEC-01 | مدیریت API key با خود API key ممکن بود | High | `apps/api/src/modules/api-keys/api-keys.controller.ts:20-22`؛ `auth.guard.ts:48-58` | key لو رفته می‌توانست key جدید بسازد یا keyها را revoke کند و بعد از revoke اصلی زنده بماند (persistence) | `@JwtOnly()` روی controller؛ `X-API-Key` → `403 FORBIDDEN`؛ تست unit و e2e | **Fixed** | T65 |
| SEC-02 | `deepmerge-ts < 8.0.0` با advisory High در درخت runtime | High | `apps/api/package.json:58-60`؛ lock `deepmerge-ts@8.0.2` | stack exhaustion در merge گراف recursive؛ در زنجیره `prisma → @prisma/config` | override به `8.0.2`، `npm install`، `prisma validate/generate`، build و همه تست‌ها؛ audit صفر | **Fixed** | T65؛ بازبینی هنگام upgrade بعدی Prisma |
| SEC-03 | `NODE_ENV` در deployment ست نبود | Medium | `infra/compose.yml:76-83`؛ `auth.controller.ts:133-139` | cookie بدون `Secure`، فعال نبودن guardهای production و پیش‌فرض development | ست صریح `NODE_ENV=production` برای API؛ E2E overlay `test`؛ تأیید با `printenv` و Set-Cookie واقعی | **Fixed** | T65 |
| SEC-04 | پاسخ‌های API `Cache-Control: no-store` نداشتند | Low | `apps/api/src/app.setup.ts:15-20` | احتمال cache شدن پاسخ auth/API در browser/intermediary | middleware سراسری `no-store`؛ تست e2e و بررسی header | **Fixed** | T65 |
| SEC-05 | access token stateless و تا انقضا قابل revoke نیست | Low | `jwt-auth.guard.ts:30-60`؛ `auth.service.ts:166-178` | token دزدیده‌شده تا حداکثر ۱۵ دقیقه معتبر می‌ماند؛ logout فقط refresh را revoke می‌کند | TTL کوتاه ۹۰۰s، access فقط memory، refresh rotation و `HttpOnly`؛ برای revoke فوری به denylist/version نیاز است | **Accepted** | Security؛ P2 (T75 یا auth hardening) |
| SEC-06 | enumeration ایمیل از register-409 و timing login | Low | `auth.service.ts:60-107` | مهاجم می‌تواند وجود ایمیل را از 409 ثبت‌نام یا اختلاف زمان argon2 تشخیص دهد | پیام یکسان login، rate limit 3/5 در دقیقه؛ dummy hash برای یکسان‌سازی timing در P2 | **Accepted** | Security؛ P2 |
| SEC-07 | CSP سخت‌گیرانه برای Web وجود ندارد | Medium | `infra/nginx/conf.d/default.conf` (بدون CSP)؛ `apps/web/src/app/layout.tsx` | در صورت XSS، کاهش depth دفاعی؛ API CSP دارد ولی HTML Web نه | فعلاً XFO DENY، React escaping، نبود sink خطرناک و grep تأییدشده؛ CSP با nonce در P1/P2 | **Accepted** | Web/Security؛ T51 follow-up / P2 |
| SEC-08 | root filesystem برای API/Web نوشتنی است | Low | `infra/compose.yml` (فقط worker read-only)؛ `docker inspect` | در صورت RCE، امکان نوشتن در rootfs؛ با non-root و نبود mount حساس محدود است | non-root، default seccomp، نبود port؛ افزودن `read_only` + `tmpfs` و `no-new-privileges` برای API/Web در hardening بعدی | **Accepted** | Ops؛ P2 |
| SEC-09 | symbol کاربر در URL ثابت provider استفاده می‌شود | Low | `contracts/v1/forecast-request.schema.json`؛ `src/signalo/core/data_pipeline.py:116-124` | کاراکترهای `/` و `..` در symbol مجازند؛ host ثابت است و SSRF به host دلخواه ممکن نیست، ولی path در provider قابل تغییر است | host ثابت، timeout، بدون ورودی URL مستقیم؛ محدودکردن pattern نیازمند contract v2 است | **Accepted** | Security/Contract؛ P2 |
| SEC-10 | rate limit در قطعی Redis fail-open است | Low | `redis-throttler.storage.ts:18-45` | در قطعی Redis، brute-force موقتاً محدود نمی‌شود | fail-open آگاهانه چون rate limit کنترل abuse است نه authz؛ authorization مستقل است؛ log امن و تست unit | **Accepted** | Security/Ops؛ تصمیم T61 |
| SEC-11 | تلاش‌های API key نامعتبر قبل از throttler رد می‌شوند | Low | `auth.guard.ts:60-68`؛ `app.module.ts:31-35` | هر تلاش نامعتبر یک lookup ایندکس‌شده روی DB انجام می‌دهد و در burst می‌تواند بار ایجاد کند؛ brute-force secret به‌خاطر ۲۵۶ بیت تصادفی عملی نیست | secret تصادفی ۲۵۶ بیتی، prefix ایندکس‌شده و rate limit سایر routeها؛ pre-auth rate limit/nginx limit_req در P2 | **Accepted** | Security/Ops؛ P2 |

## ۶. Dependency audit

### Node.js

| target | دستور | نتیجه |
|---|---|---|
| API runtime | `npm --prefix apps/api audit --omit=dev --audit-level=high` | **۰ vulnerability** (exit 0) |
| Web runtime | `npm --prefix apps/web audit --omit=dev --audit-level=high` | **۰ vulnerability** (exit 0) |
| API full (dev included) | `npm --prefix apps/api audit` | ۹ Moderate، ۰ High/Critical؛ `@nestjs/cli`/`glob`/`minimatch`/`typescript-eslint` (dev-only) |
| Web full (dev included) | `npm --prefix apps/web audit` | ۷ Moderate، ۰ High/Critical؛ `minimatch`/`typescript-eslint` (dev-only) |

قبل از fix، audit تولیدی API سه High نشان می‌داد: `prisma → @prisma/config → deepmerge-ts@7.1.5` (GHSA-ggr8-5vv4-36mx). `npm audit fix --force` استفاده نشد چون Prisma 7 را به‌صورت breaking پیشنهاد می‌داد. به‌جای آن override سازگار `deepmerge-ts@8.0.2` اضافه شد و این مسیرها دوباره اجرا و سبز شدند: `prisma validate`، `prisma generate`، `npm run build`، unit/e2e و migration/seed. dev dependencyهای Moderate برای اطلاع ثبت شده‌اند و runtime نیستند؛ ارتقای آن‌ها به‌صورت جداگانه در P2 بررسی می‌شود.

### Python

- `python3 -m pip_audit` نصب نبود؛ طبق دامنه‌ی T65 نصب اجباری انجام نشد و نتیجه **«اجرا نشد»** است، نه PASS.
- `requirements.txt` و `requirements-worker.txt` نسخه‌ها را با بازه‌ی `>=` نگه می‌دارند و lockfile ندارند؛ audit قابل تکرار نیازمند pin/lock در P2 است.
- هیچ dependency پایتونی در T65 تغییر نکرد.

### Image/OS scan

- Trivy/Snyk نصب/اجرا نشد و در T65 الزامی نبود؛ این مورد PASS فرض نمی‌شود.
- بررسی سبک image: history سه image برای مقادیر `JWT_ACCESS_SECRET`، `POSTGRES_PASSWORD` و `REDIS_PASSWORD` اسکن شد → ۰ match؛ فایل env/cert/backup در image پیدا نشد.

## ۷. Manual checks

| بررسی | دستور/شاهد | نتیجه |
|---|---|---|
| portها | `docker compose ps`؛ `docker inspect` روی `HostConfig.PortBindings` | فقط nginx `0.0.0.0:80/443`؛ بقیه `{}` |
| non-root | `docker compose exec <svc> id -u` | api=1000، web=1000، worker=999 |
| worker read-only | `docker inspect signalo-worker-1` | `ReadonlyRootfs=true`، `Tmpfs={"/tmp":""}`، `no-new-privileges:true` |
| API/Web rootfs | `docker inspect` | `ReadonlyRootfs=false`، `SecurityOpt=null`؛ non-root و بدون mount حساس (SEC-08 accepted) |
| headerهای nginx | `curl -k -sSI https://localhost/` | HSTS، nosniff، XFO DENY، Referrer، Permissions؛ `Server: nginx` بدون نسخه |
| headerهای API | `curl -k -sSI https://localhost/api/health` | CSP helmet، COOP/CORP، `Cache-Control: no-store`، بدون `X-Powered-By` |
| CORS | `curl -H 'Origin: https://evil.example'` | هیچ `Access-Control-Allow-Origin` برنگشت |
| TLS | `openssl s_client -tls1_2`؛ config | TLSv1.2 handshake سبز؛ config فقط 1.2/1.3 |
| cert permission | `stat` | `infra/certs`=700، `privkey.pem`=600، `fullchain.pem`=644 |
| body limit | 70KB/60KB از `https://localhost/api/...` | 70KB → `413` nginx؛ 60KB → `400 validation` از API |
| rate limit / XFF | ۶ login با XFFهای متفاوت از یک client | درخواست ششم `429`؛ جعل XFF باعث bypass نشد |
| invalid API key | ۱۳۰ درخواست با `X-API-Key: invalid` | همه `401`، هیچ `429`؛ SEC-11 Low Accepted |
| cookie production | register واقعی، مقدار redacted | `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`؛ logout همان flagها + `Expires=1970` |
| `NODE_ENV` | `docker compose exec api printenv NODE_ENV` | `production` |
| compose config | `docker compose ... config --quiet` | exit 0، بدون چاپ secret |
| image secret | `docker history` + بررسی فایل‌سیستم image | ۰ secret match؛ `.env`/cert/backup در image نیست |
| log scan | `docker logs signalo-api-1`، `signalo-worker-1` | API: ۲۴۴ خط، ۱۹۹ خط با `requestId`؛ worker: ۷۱ خط (heartbeat)؛ هیچ الگوی token/key/password پیدا نشد |
| E2E cleanup | `docker ps/volume ls/network ls --filter label=...signalo-e2e` | بعد از تست هیچ container/volume/network باقی نماند |

## ۸. Accepted risks و محدودیت‌ها

- **fail-open rate limit:** در قطعی Redis، محدودیت موقتاً اعمال نمی‌شود. این تصمیم T61 است چون rate limit کنترل abuse است نه authorization؛ authz و quota مستقل‌اند. owner: Security/Ops.
- **نبود CSP سخت‌گیرانه برای Web:** API CSP دارد ولی HTML Web نه. XSS sink خطرناک پیدا نشد و React متن را escape می‌کند؛ CSP با nonce نیازمند تغییر معماری Web و خارج از T65 است. owner: Web/Security، target P2.
- **revocation access token:** access token stateless است و تا TTL ۹۰۰ ثانیه قابل revoke نیست. logout فقط refresh را باطل می‌کند. mitigation: memory-only، TTL کوتاه، refresh rotation. owner: Security، target P2.
- **enumeration ایمیل:** login پیام یکسان می‌دهد ولی register با 409 وجود ایمیل را نشان می‌دهد و timing مسیر unknown email متفاوت است. rate limit کاهش‌دهنده است. owner: Security، target P2.
- **API/Web writable rootfs:** worker read-only است؛ API/Web non-root هستند ولی rootfs نوشتنی دارند و `no-new-privileges` ندارند. owner: Ops، target P2.
- **symbol در URL provider:** host ثابت است؛ امکان SSRF به host دلخواه نیست، اما path/query در provider تحت تأثیر symbol است. محدودکردن pattern تغییر contract v1 است. owner: Security/Contract، target P2.
- **invalid API key pre-auth load:** تلاش‌های `X-API-Key` نامعتبر قبل از throttler با `401` رد می‌شوند و در بررسی دستی ۱۳۰ درخواست هیچ `429` نگرفتند. secret تصادفی ۲۵۶ بیتی brute-force را غیرعملی می‌کند؛ pre-auth rate limit/`limit_req` در P2. owner: Security/Ops.
- **rate limit fail-open:** در قطعی Redis، محدودیت موقتاً اعمال نمی‌شود؛ تصمیم آگاهانه T61 و authorization مستقل است. owner: Security/Ops.
- **2FA/WebAuthn/SSO:** هنوز پیاده‌سازی نشده است. Email verification، email change، password reset و session revocation اضافه شده‌اند (نگاه کنید به `SAAS_PROFILE_FA.md`)، اما ادمین‌ها فقط با رمز وارد می‌شوند؛ 2FA ادمین اولویت امنیتی بعدی است.
- **هزینه‌ی DB lookup در JwtAuthGuard:** برای بستن فوری کاربر disabled/deleted، هر درخواست JWT یک کوئری ایندکس‌شده روی `users` می‌زند. در مقیاس MVP پذیرفته شده است؛ در صورت فشار بالا می‌توان با cache کوتاه/denylist جایگزین کرد و باید latency را اندازه‌گیری کرد.
- **refund فقط ثبت داخلی:** پول واقعی از API جابه‌جا نمی‌شود و اشتراک به‌طور خودکار لغو نمی‌شود؛ عملیات مالی باید در درگاه/فرایند مالی انجام و در پنل ثبت شود.
- **حذف نهایی حساب خودکار نیست:** درخواست حذف، حساب را غیرفعال و تاریخچه مالی را حفظ می‌کند؛ anonymize/hard delete فرایند دستی و خارج از این فاز است.
- **SMTP secret:** رمز SMTP در env است و نباید در log یا image باشد؛ `MAIL_MODE=log` در production reject می‌شود.
- **single API instance:** scheduler/consumer تک‌نمونه‌ای است؛ این محدودیت امنیتی جدید نیست و در T53 ثبت شده است.
- **Python dependency audit:** pip-audit نصب نبود و requirements lock ندارد؛ نتیجه «اجرا نشد» است.
- **Trivy/Snyk/image signing:** در T65 الزامی نبود و اجرا نشد.
- **backup encryption:** خودکار نیست؛ رویه‌ی off-host/encryption در `SAAS_OPERATIONS_FA.md` بخش ۴ توضیح داده شده است.

## ۹. Next actions

| اولویت | اقدام | مالک | معیار پایان |
|---|---|---|---|
| P1 (T66) | افزودن gate امنیتی به CI: `npm audit --omit=dev --audit-level=high`، lint/test/build، secret scan سبک | DevOps | pipeline روی PR قرمز/سبز شود |
| P1 (T67) | مستندسازی auth در OpenAPI فقط با `ENABLE_SWAGGER=true` و مشخص‌کردن routeهای JWT-only | API | spec بدون expose پیش‌فرض در prod |
| P2 | CSP سخت‌گیرانه Web با nonce و حذف `unsafe-inline` | Web/Security | header CSP در staging و E2E سبز |
| P2 | تصمیم درباره‌ی access-token denylist/version یا کوتاه‌کردن TTL | Security | سناریوی revoke فوری تست شود |
| P2 | `read_only` + `tmpfs` + `no-new-privileges` برای API/Web در صورت سازگاری | Ops | health/E2E سبز و filesystem read-only |
| P2 | rate limit قبل از auth برای API key نامعتبر یا `limit_req` در nginx | Security/Ops | burst نامعتبر `429` بگیرد و مسیرهای معتبر تحت تأثیر قرار نگیرند |
| P2 | pin/lock کردن dependencyهای Python و اجرای دوره‌ای pip-audit | Python/Ops | lockfile و audit قابل تکرار |
| P2 | بازبینی override `deepmerge-ts` هنگام upgrade Prisma | API | audit صفر و تست کامل |
| P2 | محدودکردن pattern symbol در contract v2 برای حذف `/` و `..` | Contract/Security | schema جدید + تست invalid |

## ۱۰. پیوست دستورها

همه دستورها از ریشه repo و بدون چاپ secret هستند.

```bash
# code quality / unit / build
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build
npm --prefix apps/web run verify

# DB-backed API e2e (Postgres/Redis واقعی، disposable)
make test-db-up
make reset-test-db
make migrate-test
make test-api-auth
make test-db-down

# E2E مرورگر از nginx تا worker
make test-e2e

# gate کامل Python/contract/web (شامل legacy)
make test-all

# dependency audit
npm --prefix apps/api audit --omit=dev --audit-level=high
npm --prefix apps/web audit --omit=dev --audit-level=high
npm --prefix apps/api audit
npm --prefix apps/web audit
# اختیاری و در این host اجرا نشد:
# python3 -m pip_audit -r requirements.txt
# python3 -m pip_audit -r requirements-worker.txt

# compose و runtime
docker compose --env-file infra/.env -f infra/compose.yml config --quiet
docker compose --env-file infra/.env -f infra/compose.yml ps --format 'table {{.Service}}\t{{.Ports}}'
for svc in api web worker postgres redis; do
  docker inspect "signalo-$svc-1" --format '{{.Name}} {{json .HostConfig.PortBindings}}'
done
for svc in api web worker; do
  docker compose --env-file infra/.env -f infra/compose.yml exec -T "$svc" id -u
done
docker inspect signalo-worker-1 --format 'read_only={{.HostConfig.ReadonlyRootfs}} tmpfs={{json .HostConfig.Tmpfs}} security={{json .HostConfig.SecurityOpt}}'

# header/CORS/body/cookie check
curl -k -sSI https://localhost/ | grep -Ei 'strict-transport-security|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|^server:'
curl -k -sSI https://localhost/api/health | grep -Ei 'cache-control|content-security-policy|x-powered-by'
curl -k -sS -D - -o /dev/null -H 'Origin: https://untrusted.example' https://localhost/api/health | grep -i access-control || echo 'CORS closed'
# بدنه 70KB باید 413 بدهد؛ مقدار بزرگ را در فایل بسازید و مستقیماً چاپ نکنید.
# cookie را فقط با مقدار redacted نگه دارید؛ توکن را در terminal/ticket نگذارید.

# TLS / cert
openssl s_client -connect localhost:443 -servername localhost -tls1_2 </dev/null 2>/dev/null | grep -E 'Protocol|Cipher'
stat -c '%a %n' infra/certs infra/certs/fullchain.pem infra/certs/privkey.pem

# log scan امن (فقط شمارش؛ محتوا را کپی نکنید)
for svc in api worker; do
  docker logs "signalo-$svc-1" 2>&1 | grep -cE 'Bearer |sgk_|eyJ|JWT_ACCESS_SECRET|POSTGRES_PASSWORD|REDIS_PASSWORD' || true
done
```

در هیچ‌کدام از دستورها یا خروجی‌های ثبت‌شده، token، API key، cookie، password، cert، dump یا فایل env کامل وجود ندارد.
