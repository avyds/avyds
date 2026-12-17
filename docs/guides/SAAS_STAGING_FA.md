# راهنمای استیجینگ سیگنالو — `signalo.avyd.ir`

این سند، استقرار استیجینگ روی سروری را پوشش می‌دهد که nginx سیستم روی آن نصب است و
پورت‌های 80/443 را نگه می‌دارد (همین سرور vhostهای دیگری هم سرو می‌کند). استک اصلی
(`infra/compose.yml`) و قرارداد «فقط nginx پورت عمومی دارد» دست‌نخورده می‌مانند؛
استیجینگ فقط یک overlay جدا (`infra/compose.staging.yml`) و vhost هاست جدا دارد.

مسیرهای مرجع: عملیات عمومی [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md)،
توسعه محلی [`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md)، CI [`SAAS_CI_FA.md`](SAAS_CI_FA.md).

## ۱. معماری استیجینگ و چرایی آن

```text
browser ──TLS──> host nginx (systemd, 80/443, certbot)
                    │  /       -> 127.0.0.1:13000 (web)
                    │  /api/   -> 127.0.0.1:13001 (api)
                    │  /healthz-> 200 (خود nginx)
                    └─ docker compose (compose.yml + compose.staging.yml)
                         postgres/redis/worker: بدون هیچ published port
                         api/web: فقط loopback — از شبکه قابل دسترسی نیستند
                         nginx داخلی compose: غیرفعال (profile staging-off)
```

- DNS `signalo.avyd.ir` به IP عمومی همین سرور اشاره می‌کند و nginx سیستم و `certbot`
  از قبل روی هاست نصب‌اند؛ پس به‌جای nginx دومِ داخل compose، **nginx هاست** لبه‌ی
  عمومی است و TLS رایگان Let's Encrypt را با certbot می‌گیرد.
- invariant امنیتی سند معماری حفظ می‌شود: تنها ورودی عمومی یک nginx است (اینجا nginx
  هاست). web/api روی `127.0.0.1` منتشر می‌شوند و postgres/redis/worker همچنان هیچ
  پورتی ندارند.
- routing و هدرهای vhost هاست (`infra/nginx/host/signalo.avyd.ir.conf`) عمداً کپیِ
  `infra/nginx/conf.d/default.conf` است؛ هر تغییر در یکی باید در دیگری هم اعمال شود.
  این فایل یک template است: `scripts/host-nginx-conf.sh` پورت‌های loopback را از
  همان `infra/.env` تزریق می‌کند (منبع واحد با `compose.staging.yml`) و TLS
  (پروتکل‌ها، cipherها، خاموش‌بودن session ticket) صریح داخل خود فایل pin شده است،
  نه پیش‌فرض‌های certbot/توزیع.
- مخزن توسعه (`~/signalo`) دست‌نخورده می‌ماند؛ کدِ در حال اجرا در checkout جدا زندگی
  می‌کند: `/root/srv/signalo` (ساخته‌شده توسط setup یک‌باره؛ روی همین سرور یک کپی
  آماده در `~/srv/signalo` هم هست که setup از روی آن کپی می‌کند).

> هشدار: روی سرور استیجینگ هرگز `make up` خالی نزنید — آن دستور compose پایه را
> بدون overlay اجرا می‌کند و nginx داخلی می‌خواهد روی 80/443 بنشیند که با nginx
> هاست تداخل دارد. همیشه یا `scripts/deploy-staging.sh` یا دستورهای بخش ۵ را بزنید.

## ۲. پیش‌نیازهای بررسی‌شده روی سرور

- DNS دامنه به IP همین سرور resolve می‌شود (بررسی با `getent hosts signalo.avyd.ir`).
- nginx سیستم فعال است و vhostهای دیگر را سرو می‌کند؛ `certbot` نصب است.
- Docker و Compose v2 نصب‌اند؛ پورت‌های لوپ‌بک 13000/13001 آزادند.
- سرور ایمیل `mail.avyd.ir` روی 587 با STARTTLS و AUTH (PLAIN/LOGIN) و روی 465 با TLS
  مستقیم پاسخ می‌دهد و گواهی معتبر `*.avyd.ir` دارد؛ پورت انتخابی استیجینگ **587**
  است (submission استاندارد، `SMTP_SECURE=false`).

## ۳. فایل env استیجینگ (`infra/.env` روی سرور، هرگز در git)

در checkout استیجینگ بسازید و مقادیر زیر را فقط همان‌جا (mode `600`) پر کنید.
مقادیر واقعی secretها در این سند، در git یا در log نمی‌آیند — فقط نام کلیدها:

```bash
cd /root/srv/signalo   # یا checkout آماده ~/srv/signalo، بعد setup کپی می‌کند
make env               # اگر از قبل env ساخته‌شده منتقل می‌شود، این قدم را رد کنید
chmod 600 infra/.env
```

| کلید | مقدار استیجینگ | نکته |
|---|---|---|
| `WEB_PUBLIC_URL` | `https://signalo.avyd.ir` | |
| `ZARINPAL_CALLBACK_URL` | `https://signalo.avyd.ir/api/payments/callback` | |
| `BILLING_MODE` | `zarinpal` | `manual` در production رد می‌شود |
| `ZARINPAL_SANDBOX` | `true` | تا merchant واقعی ثبت شود؛ پرداخت واقعی بعداً |
| `ZARINPAL_MERCHANT_ID` | (در sandbox همان placeholder نمونه) | برای پول واقعی merchant واقعی لازم است |
| `MAIL_MODE` | `smtp` | `log` در production ممنوع است |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | `mail.avyd.ir` / `587` / `false` | STARTTLS (بخش ۲) |
| `SMTP_USER` / `SMTP_PASSWORD` | از vault اپراتور | در سند/git/log هرگز نوشته نمی‌شوند |
| `MAIL_FROM` | آدرس کامل mailbox استیجینگ | بدون display name |
| `REQUIRE_VERIFIED_EMAIL` | `false` | فقط سهولت استیجینگ؛ قبل از production واقعی `true` شود |
| `LLM_ENABLED` | `true` | کلید فقط worker آن را می‌خواند |
| `LLM_BASE_URL` / `LLM_MODEL` | از vault اپراتور | OpenAI-compatible؛ چندمدلی/سازگار با `/v1/models` |
| `LLM_API_KEY` | از vault اپراتور | فقط در env سرور؛ هرگز در API/web |
| `WEB_LOOPBACK_PORT` / `API_LOOPBACK_PORT` | `13000` / `13001` | منبع واحد پورت‌ها؛ vhost هاست در setup/deploy از همین مقادیر رندر می‌شود (بخش ۵) |
| `ENABLE_SWAGGER` | `false` | پیش‌فرض امن |
| `RUNTIME_DB_PASSWORD` / `DIRECT_URL` | توسط `make env` یا upgrade خودکار (پایین) | از #21؛ دستی فقط با اسکریپت ensure دست‌کاری شوند |

رمزهای دیتابیس/Redis/JWT را `make env` به‌صورت تصادفی تولید می‌کند؛ همان‌ها در
`DATABASE_URL` و `REDIS_URL` فایل env تزریق می‌شوند و نباید دستی دست‌کاری شوند.
از #21، ‏`DATABASE_URL` نقش کم‌مجوز `signalo_runtime` (فقط DML) است و اتصال owner
فقط در `DIRECT_URL` برای ابزار migrate/seed می‌ماند؛ کانتینر api هرگز `DIRECT_URL`
نمی‌گیرد.

از issue #13 همین یک `infra/.env` روی سرور بدون هیچ تغییر دستی سر جایش می‌ماند
و merge آن روی سرور قدیمی قدم دستی نمی‌خواهد: فایل فقط منبع interpolation
کامپوز است و هر کانتینر فقط allowlist خودش را از `infra/compose.yml` می‌گیرد
(`LLM_*` فقط worker، SMTP/JWT/Zarinpal فقط api؛ ‏`migrate` ابزار owner-side با
`DIRECT_URL` + ‏`RUNTIME_DB_*` است، استثنای عمدی #21). کلید اختیاری‌ای که در env
قدیمی سرور نباشد با همان پیش‌فرض کد کار می‌کند. جزئیات allowlistها در
[`SAAS_LOCAL_DEV_FA.md`](SAAS_LOCAL_DEV_FA.md) بخش «محیط و secretها» است.

**اولین deploy بعد از merge #21 روی همین سرور هیچ قدم دستی نمی‌خواهد** و توالی
خودکار آن این است (volume دیتابیس موجود و env قدیمی بدون کلیدهای جدید فرض شده‌اند؛
اسکریپت‌های `docker-entrypoint-initdb.d` روی volume موجود دوباره اجرا نمی‌شوند):

1. `scripts/deploy-staging.sh` قبل از هر اعتبارسنجی compose،
   `scripts/ensure-runtime-db-env.sh` را اجرا می‌کند: `RUNTIME_DB_PASSWORD` تازه
   append می‌شود و فقط خط‌های `DATABASE_URL` (به runtime) و `DIRECT_URL` (به owner
   با همان `POSTGRES_PASSWORD` قبلی) بازنویسی می‌شوند — پسورد owner و همه‌ی
   secretهای دیگر byte-for-byte حفظ می‌شوند و rotate نمی‌شوند.
2. ابتدا postgres/redis با کانفیگ فعلی compose ‏recreate و healthy می‌شوند،
   بعد backup، build و بالا آمدن بقیه‌ی استک مثل همیشه (جزئیات و علت در بخش ۵).
3. سرویس `migrate` با `DIRECT_URL` (owner) ابتدا نقش `signalo_runtime` را روی
   جدول‌های موجود bootstrap می‌کند (ساخت نقش در صورت نبود + `ALTER ROLE` پسورد +
   GRANTهای DML و `ALTER DEFAULT PRIVILEGES` برای آینده)، بعد migration و seed.
4. استک با api روی `DATABASE_URL` نقش runtime بالا می‌آید؛ healthcheckهای اسکریپت
   (`/api/health/ready`) همان مسیر runtime را ثابت می‌کنند.

اجرای دستی `docker compose` روی env هنوز-upgrade‌نشده با خطای نبودن `DIRECT_URL`
fail-closed می‌ایستد — مسیر درست همیشه `deploy-staging.sh` (یا `make` روی checkout) است.

> توصیه امنیتی: چون رمز SMTP و توکن LLM خارج از کانال امن (چت) منتقل شده‌اند، بعد از
> اولین تست موفق، هر دو را rotate کنید و مقدار جدید را فقط در `infra/.env` سرور
> بگذارید (`docker compose ... up -d worker` برای LLM و restart سرویس `api` برای SMTP).

## ۴. setup یک‌باره (root)

یک‌بار روی سرور، از checkout آماده:

```bash
sudo CERTBOT_EMAIL=<ایمیل-اپراتور> ~/srv/signalo/scripts/staging-host-setup.sh
```

اسکریپت idempotent است و به‌ترتیب: checkout را به `/root/srv/signalo` کپی می‌کند،
مالکیت آن را به `root` برمی‌گرداند (کپی از کاربر توسعه permission مالکیت او را حفظ
می‌کند و git برای root در غیر این صورت با خطای dubious ownership متوقف می‌شود) و
origin را روی GitHub می‌گذارد؛ کلید deploy فقط‌خواندنی سرور برای `git pull` را نصب
می‌کند (اگر در مسیر پیش‌فرض `~/srv/.ssh-ci/signalo-server-github` موجود باشد)؛ کاربر
سیستمی غیرروت `signalo-deploy` را می‌سازد و کلید عمومی CI (`infra/staging-ci.pub`)
را برای آن کاربر با `authorized_keys` محدود ثبت می‌کند (فقط اجرای
`scripts/deploy-staging.sh` با sudo؛ بدون shell/pty/forwarding — جزئیات بخش ۶)
و فعلاً خط legacy کلید CI در `/root/.ssh/authorized_keys` را هم نگه می‌دارد تا
مسیر فعلی deploy تا زمان جابه‌جایی به کاربر محدود قطع نشود؛ vhost
هاست را از روی template و پورت‌های `infra/.env` رندر و نصب می‌کند (هر نصب با
`nginx -t` گیت می‌شود و در صورت خطا نسخه قبلی برمی‌گردد)؛ در اولین بار با
`certbot certonly --webroot -w /var/www/letsencrypt` گواهی رایگان Let's Encrypt
می‌گیرد (certbot دیگر vhost را ویرایش نمی‌کند) و یک deploy hook در
`/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` نصب می‌کند تا بعد از هر
تمدید، nginx هاست reload شود (تمدید با تایمر systemd خود certbot انجام می‌شود و
چون nginx داخلی compose در استیجینگ غیرفعال است چیزی برای reload داخل docker
نیست)؛ و در پایان `scripts/deploy-staging.sh` را برای اولین deploy اجرا می‌کند.

اگر `infra/.env` در `/root/srv/signalo` نباشد اسکریپت متوقف می‌شود: اول env را طبق
بخش ۳ بسازید (یا checkout آماده‌ی `~/srv/signalo` را با env پرشده بسازید تا setup آن
را کپی کند)، بعد دوباره اجرا کنید.

## ۵. deploy و عملیات روزمره روی سرور

```bash
cd /root/srv/signalo
./scripts/deploy-staging.sh        # pull + backup + build + migrate + up + health

COMPOSE="docker compose --env-file infra/.env -f infra/compose.yml -f infra/compose.staging.yml"
$COMPOSE ps
$COMPOSE logs -f --tail=100 api worker
curl -fsS https://signalo.avyd.ir/healthz
curl -fsS https://signalo.avyd.ir/api/health/ready
```

- قبل از backup و هر migrate، اسکریپت postgres/redis را با کانفیگ فعلی compose
  بالا می‌آورد (`up -d --wait`؛ اگر کانتینر با کانفیگ قدیمی ساخته شده باشد درجا
  recreate می‌شود، روی اولین deploy تازه ساخته می‌شوند، و اگر کانفیگ عوض نشده و
  healthy باشند no-op است) و بعد، اگر postgres در حال اجرا باشد، بک‌آپ می‌گیرد
  (`/root/srv/signalo-backups`، خارج از repo).
- بک‌آپ زمان‌بندی‌شده: `staging-host-setup.sh` تایمر روزانه‌ی `signalo-backup.timer` را نصب و فعال می‌کند (تنظیمات در `/etc/signalo/backup.env`، کپی off-host با `OFFSITE_RSYNC_TARGET`). جزئیات و دستورهای بررسی: [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۱۴.
- برای migration قفل‌ساز (index/constraint روی جدول بزرگ)، `MIGRATION_SAFE_WINDOW=1 ./scripts/deploy-staging.sh` را بزنید: درست قبل از `migrate` فقط `api`/`worker` متوقف می‌شوند و بعد با کد جدید بالا می‌آیند. پیش‌فرض (`0`) رفتار فعلی CD را تغییر نمی‌دهد. چک‌لیست کامل، الگوی `CREATE INDEX CONCURRENTLY` بیرون از تراکنش Prisma و expand→contract: [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md) بخش ۶.
- rollback و restore طبق بخش‌های ۳ و ۵ همان سند انجام می‌شود؛ روی استیجینگ هم
  `down-clean` و حذف volume ممنوع است مگر روی دیتابیس disposable.

> **بازیابی deadlock کانفیگ قدیمی (#28):** اگر کانتینر postgres/redis با کانفیگ
> قدیمیِ خراب ساخته شده و restart-loop می‌کند (مثلاً همان
> `find: /var/lib/postgresql/data: Permission denied` روی volume موجود ۰۷۰۰ از
> #96/PR #96)، کانتینر در حال اجرا همان کانفیگ بد را نگه می‌دارد و فقط pull کردن
> کد تازه آن را درست نمی‌کند. deploy جدید این deadlock را حل کرده است: قبل از
> backup، postgres/redis را با کانفیگ فعلی compose ‏recreate و `--wait` می‌کند تا
> backup روی کانتینر سالم جدید انجام شود و بعد migrate بیاید — پس اجرای معمول
> `deploy-staging.sh` خودش recovery است و قدم دستی نمی‌خواهد. اگر وسط incident
> لازم شد فوری و بدون deploy کامل برگردید، همان قدم را دستی بزنید:
> ‏`$COMPOSE up -d --wait postgres redis` (با همان `$COMPOSE` بالا) و بعد با
> ‏`$COMPOSE ps` healthy بودن را چک کنید؛ image و volume دست نمی‌خورند و
> backup/migrate طبق معمول بعد از آن می‌آیند. اگر سرویس‌ها با کانفیگ فعلی هم
> healthy نشدند، deploy با پیام خطای صریح می‌ایستد — لاگ را ببینید
> (`$COMPOSE logs postgres redis`)، volume را حذف نکنید.

### vhost هاست: پورت‌های loopback، TLS و rollback

- **منبع واحد پورت‌ها `infra/.env` است:** `WEB_LOOPBACK_PORT`/`API_LOOPBACK_PORT`
  هم interpolation کامپوز (`infra/compose.staging.yml`) را می‌سازند و هم با
  `scripts/host-nginx-conf.sh` داخل template vhost هاست جای
  `@WEB_LOOPBACK_PORT@`/`@API_LOOPBACK_PORT@` می‌نشینند. مقدار نامعتبر (غیرعدد یا
  خارج از ۱ تا ۶۵۵۳۵) در همان رندر با خطا متوقف می‌شود، نه با vhost خراب.
- **assert قبل از up:** `scripts/deploy-staging.sh` قبل از هر `docker compose up`
  vhost نصب‌شده را با نسخه رندرشده از env مقایسه می‌کند: یکسان ← no-op؛ متفاوت ←
  فایل قبلی با نام `signalo.avyd.ir.bak.<UTC>` backup، فایل تازه نصب و فقط بعد از
  `nginx -t` موفق reload می‌شود. اگر `nginx -t` شکست بخورد نسخه قبلی برمی‌گردد و
  deploy **قبل از بالا آمدن استک** با خطا متوقف می‌شود. اگر اسکریپت به
  `/etc/nginx/sites-available` دسترسی نوشتن نداشته باشد هم همان اتفاق می‌افتد
  (پذیرش #66: پورت غیرپیش‌فرض یا vhost را به‌روز می‌کند یا deploy را pre-up متوقف می‌کند).
- **TLS صریح در repo:** `ssl_protocols TLSv1.2 TLSv1.3`، `ssl_session_tickets off`،
  `server_tokens off`، cipherهای ECDHE و هدرهای امنیتی همه در
  `infra/nginx/host/signalo.avyd.ir.conf` آمده‌اند؛ `certbot certonly --webroot`
  هیچ‌وقت این فایل را ویرایش نمی‌کند. چالش ACME روی HTTP از `/var/www/letsencrypt`
  سرو می‌شود و بقیه درخواست‌های HTTP با 301 به HTTPS می‌روند.
- **rollback دستی vhost:**
  `sudo install -m 644 /etc/nginx/sites-available/signalo.avyd.ir.bak.<UTC> /etc/nginx/sites-available/signalo.avyd.ir && sudo nginx -t && sudo systemctl reload nginx`.
  `nginx -t` گیت است: اگر نسخه برگشتی هم خطا داشت reload نکنید؛ nginx کانفیگ شکسته را
  بار نمی‌کند و نسخه در حال اجرا سر جایش می‌ماند. برای خطاهای reload،
  `/var/log/nginx/error.log` را ببینید.
- **rollback گواهی:** `certbot certonly` در صورت شکست، گواهی فعلی را تغییر نمی‌دهد؛
  `certbot certificates` وضعیت را نشان می‌دهد و `/etc/letsencrypt` تاریخچه archive را
  نگه می‌دارد. اگر renewal از روش قدیمی `--nginx` مانده باشد، vhost فقط برای چالش
  موقتاً دست می‌خورد؛ برای انتقال به webroot فایل
  `/etc/letsencrypt/renewal/signalo.avyd.ir.conf` را backup کنید و `authenticator` را
  `webroot` و `webroot_path` را `/var/www/letsencrypt` بگذارید، سپس
  `sudo certbot renew --cert-name signalo.avyd.ir --dry-run` را چک کنید.

## ۶. اتصال به GitHub CI/CD

- **CI موجود است و دست‌نخورده می‌ماند:** `.github/workflows/ci.yml` روی push به
  `main` و PRها اجرا می‌شود و gate نهایی آن `ci-success` است. آخرین اجرای روی
  `main` هنگام آماده‌سازی این سند سبز بوده است (با `gh run list` قابل بررسی است).
- **CD جدید:** `.github/workflows/deploy-staging.yml` بعد از سبز شدن CI روی `main`
  (یا dispatch دستی) با SSH به سرور وصل می‌شود و `scripts/deploy-staging.sh` را اجرا
  می‌کند؛ کد را خود سرور با کلید deploy فقط‌خواندنی از GitHub می‌کشد.
- پیکربندی سمت GitHub (Settings → Secrets and variables → Actions):
  - secret به نام `STAGING_SSH_KEY`: کلید خصوصی متناظر با `infra/staging-ci.pub`
    (مقدار آن هرگز در repo/log نمی‌آید).
  - variableهای `STAGING_HOST` (= `signalo.avyd.ir`)، `STAGING_USER` و
    `STAGING_PORT` (= `9011`؛ sshd این سرور روی 22 گوش نمی‌دهد و UFW پورت 9011 را باز کرده است).
    مقدار نهایی `STAGING_USER` برابر `signalo-deploy` است؛ تا قبل از چک‌لیست
    جابه‌جایی زیر روی `root` می‌ماند تا deploy فعلی قطع نشود.
  - variable به نام `STAGING_DEPLOY_ENABLED`: وقتی روی `true` باشد deploy خودکار
    بعد از CI فعال می‌شود؛ تا قبل از انجام setup بخش ۴ آن را فعال نکنید (dispatch
    دستی همیشه کار می‌کند).
- کلید deploy فقط‌خواندنی سرور (برای `git pull` از سرور) به‌عنوان **deploy key**
  فقط‌خواندنی روی ریپو ثبت شده است؛ با `gh api repos/avyds/avyds/keys` قابل مشاهده و
  با حذف همان کلید قابل revoke است. revoke کلید CI = حذف خط آن از
  `/root/.ssh/authorized_keys` سرور + حذف secret متناظر در GitHub.

ترتیب فعال‌سازی سالم: setup بخش ۴ ← healthcheckهای بخش ۵ سبز ← dispatch دستی
workflow و تأیید deploy ← تنظیم `STAGING_DEPLOY_ENABLED=true`.

### امنیت اتصال CD: کلید هاست پین‌شده + کاربر deploy محدود

دو کنترل، هر دو fail-closed و بدون TOFU:

**۱) پین کلید هاست.** کلیدهای عمومی SSH سرور در `infra/staging-host-known-hosts`
ثبت شده‌اند (کلید عمومی secret نیست) و fingerprint کلید ed25519 آن برابر است با:

```text
SHA256:o7R8otsutiOigDHVxLnDHvIvmo81OJ49q1mxM6aHkuw
```

قبل از هر اتصال، workflow اسکریپت `scripts/verify-staging-host-key.sh` را اجرا
می‌کند: تمام نوع‌کلیدهای ارائه‌شده با مقادیر پین مقایسه می‌شوند و روی هر
اختلافی deploy متوقف می‌شود (فقط کلید تأییدشده در `known_hosts` نوشته و با
`StrictHostKeyChecking=yes` استفاده می‌شود). پین فعلی در ۲۰۲۶-۱۲-۱۶ با سه اسکن
سازگار (`ssh-keyscan` با نام، دوباره با نام، و با IP مستقیم) به‌دست آمده است؛
**اپراتور باید قبل از merge این PR، fingerprint بالا را با کنسول مورداعتماد سرور
(`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) تطبیق دهد** — اگر نمی‌خواند،
پین باید از مقدار کنسول اصلاح شود و merge تا آن زمان انجام نشود.

روتیشن کلید هاست (وقتی sshd سرور عمداً کلید تازه گرفت): deployها به‌درستی fail
می‌شوند تا پین به‌روزرسانی شود — هرگز در workflow «trust» تازه انجام ندهید.
مراحل: fingerprint روی کنسول سرور ثبت شود ← روی ماشینی مورداعتماد
`ssh-keyscan -p 9011 -t ed25519,ecdsa,rsa signalo.avyd.ir` اجرا و خروجی با
fingerprint کنسول تطبیق داده شود ← `infra/staging-host-known-hosts` با PR اصلاح
شود ← بعد از merge، dispatch دستی workflow و تأیید موفقیت. اگر mismatch مشکوک
به MITM بود، اول کنسول سرور و لاگ‌های sshd بررسی شوند، نه اینکه پین کورکورانه
عوض شود.

**۲) کاربر deploy غیرروت با دستور اجباری.** setup بخش ۴ کاربر سیستمی
`signalo-deploy` می‌سازد و در `~signalo-deploy/.ssh/authorized_keys` فقط این خط
را برای کلید CI می‌گذارد (گزینه‌ها قبل از نوع کلید):

```text
command="/usr/local/bin/signalo-deploy-forced",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty ssh-ed25519 <کلید CI> signalo-staging-ci-restricted
```

`/usr/local/bin/signalo-deploy-forced` بیرون از checkout گیت و root-owned است و
فقط `exec sudo -n /root/srv/signalo/scripts/deploy-staging.sh` را اجرا می‌کند؛
sudoers در `/etc/sudoers.d/signalo-deploy` فقط همین اسکریپت **بدون هیچ آرگومانی**
را برای این کاربر allow می‌کند (`NOPASSWD: ... ""`). نتیجه: هر نشست SSH با کلید
CI — تعاملی یا با هر دستوری — همان deploy را اجرا می‌کند یا شکست می‌خورد؛ shell،
دستور دلخواه، pty و forwarding ممکن نیست. محدودیت `from=` عمداً استفاده نشده چون
IPهای runnerهای گیت‌هاب گذرا هستند. خط legacy کلید CI در
`/root/.ssh/authorized_keys` در re-runهای setup می‌ماند و فقط با فلگ
`REVOKE_ROOT_CI_KEY=1` حذف می‌شود.

چک‌لیست دقیق جابه‌جایی (اپراتور، با دسترسی سرور/GitHub؛ merge همین PR به‌تنهایی
اتصال فعلی را قطع نمی‌کند: پین با کلید فعلی سرور می‌خواند و `STAGING_USER` تا
لحظه قدم ۴ روی `root` می‌ماند):

1. (پیش‌از merge) fingerprint پین با کنسول سرور تطبیق داده شود (بالا).
2. روی سرور، checkout توسعه را به آخرین کد برسانید:
   `cd ~/srv/signalo && git pull --ff-only`
3. setup را دوباره اجرا کنید (idempotent؛ کاربر `signalo-deploy` و wrapper و
   sudoers ساخته/به‌روز می‌شوند، خط root موقتاً می‌ماند):
   `sudo CERTBOT_EMAIL=<ایمیل-اپراتور> ~/srv/signalo/scripts/staging-host-setup.sh`
   — یا اگر checkout سرور با `DEPLOY_DIR` غیرپیش‌فرض است، همان مسیر را در قدم بعدی هم حفظ کنید.
4. روی گیت‌هاب مقدار متغیر را برگردانید:
   `gh variable set STAGING_USER --repo avyds/avyds --body signalo-deploy`
5. از workflow «Deploy Staging» یک dispatch دستی بزنید و سبز شدن کامل deploy
   (از مسیر کاربر محدود) را تأیید کنید. اگر fail شد: متغیر را به `root`
   برمی‌گردانید — مسیر قبلی دست‌نخورده است.
6. تست ورود با کلید CI (توجه: هر نشست، deploy را هم اجرا می‌کند؛ در ساعت امن
   انجام شود): `ssh -i <کلید-خصوصی-CI> -p 9011 signalo-deploy@signalo.avyd.ir id`
   باید خروجی deploy ببینید و **نه** `uid=`؛ ورود تعاملی هم shell نمی‌دهد و
   `scp/sftp` با این کلید کار نمی‌کنند.
7. فقط بعد از سبز بودن قدم ۵ و ۶، خط root را حذف کنید:
   `sudo REVOKE_ROOT_CI_KEY=1 ~/srv/signalo/scripts/staging-host-setup.sh`
   سپس تأیید کنید `ssh -i <کلید-خصوصی-CI> -p 9011 root@signalo.avyd.ir id` با
   `Permission denied` رد می‌شود و یک dispatch دیگر (به‌عنوان `signalo-deploy`) سبز است.
8. rollback در هر نقطه: قدم ۵ و ۷ برگردانده می‌شوند — `STAGING_USER=root` و
   re-run setup بدون `REVOKE_ROOT_CI_KEY` (خط root را برمی‌گرداند).

## ۷. چک‌لیست تأیید نهایی

```bash
curl -fsS https://signalo.avyd.ir/healthz
curl -fsS https://signalo.avyd.ir/api/health/ready
curl -fsSI https://signalo.avyd.ir/login | head -n 20   # هدرهای امنیتی از nginx
ss -ltnp | grep -E ':(80|443|13000|13001) '            # 13000/13001 فقط 127.0.0.1
openssl x509 -in /etc/letsencrypt/live/signalo.avyd.ir/fullchain.pem -noout -dates
sudo nginx -T | grep -E 'ssl_protocols|ssl_session_tickets|server_tokens'  # TLS pin‌شده
docker compose --env-file infra/.env -f infra/compose.yml -f infra/compose.staging.yml ps
gh run list --repo avyds/avyds --workflow CI --limit 3  # سمت GitHub
```
