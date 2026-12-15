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
| `WEB_LOOPBACK_PORT` / `API_LOOPBACK_PORT` | `13000` / `13001` | با vhost هاست یکسان بمانند |
| `ENABLE_SWAGGER` | `false` | پیش‌فرض امن |

رمزهای دیتابیس/Redis/JWT را `make env` به‌صورت تصادفی تولید می‌کند؛ همان‌ها در
`DATABASE_URL` و `REDIS_URL` فایل env تزریق می‌شوند و نباید دستی دست‌کاری شوند.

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
می‌کند (اگر در مسیر پیش‌فرض `~/srv/.ssh-ci/signalo-server-github` موجود باشد)؛ کلید
عمومی CI (`infra/staging-ci.pub`) را در `/root/.ssh/authorized_keys` می‌گذارد؛ vhost
هاست را نصب می‌کند؛ با certbot گواهی رایگان Let's Encrypt می‌گیرد (تمدید با تایمر
systemd خود certbot و reload خودکار nginx هاست انجام می‌شود — nginx داخلی compose
در استیجینگ غیرفعال است، پس چیزی برای reload داخل docker نیست)؛ و در پایان
`scripts/deploy-staging.sh` را برای اولین deploy اجرا می‌کند.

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

- قبل از هر migrate، اگر postgres در حال اجرا باشد، اسکریپت بک‌آپ می‌گیرد
  (`/root/srv/signalo-backups`، خارج از repo).
- بک‌آپ زمان‌بندی‌شده: نمونه‌ی cron در [`SAAS_OPERATIONS_FA.md`](SAAS_OPERATIONS_FA.md)
  بخش ۱۴ را با مسیرهای `/root/srv/signalo` تنظیم کنید.
- rollback و restore طبق بخش‌های ۳ و ۵ همان سند انجام می‌شود؛ روی استیجینگ هم
  `down-clean` و حذف volume ممنوع است مگر روی دیتابیس disposable.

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
  - variableهای `STAGING_HOST` (= `signalo.avyd.ir`)، `STAGING_USER` (= `root`) و
    `STAGING_PORT` (= `9011`؛ sshd این سرور روی 22 گوش نمی‌دهد و UFW پورت 9011 را باز کرده است).
  - variable به نام `STAGING_DEPLOY_ENABLED`: وقتی روی `true` باشد deploy خودکار
    بعد از CI فعال می‌شود؛ تا قبل از انجام setup بخش ۴ آن را فعال نکنید (dispatch
    دستی همیشه کار می‌کند).
- کلید deploy فقط‌خواندنی سرور (برای `git pull` از سرور) به‌عنوان **deploy key**
  فقط‌خواندنی روی ریپو ثبت شده است؛ با `gh api repos/avyds/avyds/keys` قابل مشاهده و
  با حذف همان کلید قابل revoke است. revoke کلید CI = حذف خط آن از
  `/root/.ssh/authorized_keys` سرور + حذف secret متناظر در GitHub.

ترتیب فعال‌سازی سالم: setup بخش ۴ ← healthcheckهای بخش ۵ سبز ← dispatch دستی
workflow و تأیید deploy ← تنظیم `STAGING_DEPLOY_ENABLED=true`.

## ۷. چک‌لیست تأیید نهایی

```bash
curl -fsS https://signalo.avyd.ir/healthz
curl -fsS https://signalo.avyd.ir/api/health/ready
curl -fsSI https://signalo.avyd.ir/login | head -n 20   # هدرهای امنیتی از nginx
ss -ltnp | grep -E ':(80|443|13000|13001) '            # 13000/13001 فقط 127.0.0.1
openssl x509 -in /etc/letsencrypt/live/signalo.avyd.ir/fullchain.pem -noout -dates
docker compose --env-file infra/.env -f infra/compose.yml -f infra/compose.staging.yml ps
gh run list --repo avyds/avyds --workflow CI --limit 3  # سمت GitHub
```
