# پلن: لایه SaaS روی سیگنالو + داکرایز کامل

> **به‌روزرسانی:** این سند تصمیمات اولیه و تاریخی است. برنامه اجرایی، تسک‌های کوچک، اولویت‌بندی، پوشه‌بندی و معیارهای پذیرش در [`docs/plans/SAAS_LAYER_TASKS_FA.md`](docs/plans/SAAS_LAYER_TASKS_FA.md) نگهداری می‌شود. برای اجرا و تغییر دامنه، آن سند مرجع است.
>
> **اصلاح دامنه:** حذف سراسری chart/PNG و `matplotlib`/`Pillow` در MVP انجام نمی‌شود؛ worker با image سبک و بدون این وابستگی‌ها اجرا می‌شود. دلیل و تسک مربوطه در بخش ۲ سند تسک آمده است.

## ۱. تصمیمات نهایی (تأییدشده)

- بک‌اند SaaS با **NestJS**، فرانت با **Next.js**، دیتابیس **Postgres**
- ارتباط Nest ↔ پایتون فقط از طریق **Redis** (بدون HTTP مستقیم، بدون RabbitMQ)
- نکته فنی: کانسیومر BullMQ فقط نود است، پس jobهای cross-language روی
  **Redis Streams** (consumer group + ACK صریح) می‌روند که هر دو زبان
  native پشتیبانی می‌کنند؛ BullMQ فقط برای taskهای داخلی خود Nest
  (ایمیل، نوتیفیکیشن) استفاده می‌شود
- پایتون **internal-only**؛ تنها پورت بیرونی **nginx** (ریورس‌پروکسی + SSL)
- **صفر خروجی فایل/PNG از پایتون**؛ خروجی فقط JSON قابل ذخیره در دیتابیس؛ رسم چارت با فرانت (lightweight-charts)
- حذف `matplotlib` و `Pillow`، حذف `data/outputs` و کل کد رندر چارت
- MinIO لازم نیست (عکسی ذخیره نمی‌شود)

## ۲. معماری نهایی

```text
                    ┌─────────────┐
     browser ──────▶│    nginx    │  تنها پورت بیرونی (443/80 + SSL)
                    └──────┬──────┘
                ┌──────────┴──────────┐
                ▼                     ▼
         ┌────────────┐        ┌────────────┐
         │  Next.js   │        │   NestJS   │──▶ Postgres (کاربر، اشتراک، مصرف، job، نتیجه)
         │  (فرانت)   │        │ (SaaS API) │
         └────────────┘        └─────┬──────┘
                                     │  streams (XADD/XREADGROUP)
                               ┌─────▼──────┐
                               │   Redis    │  (صف job + کش + rate-limit: یک کانتینر)
                               └─────┬──────┘
                          ┌──────────┴──────────┐
                          ▼                     ▼
                   ┌────────────┐        ┌────────────┐
                   │ worker #1  │  ...   │ worker #N  │  (پایتون، رپلیکاپذیر، بدون state)
                   │ (signalo)  │        │ (signalo)  │
                   └────────────┘        └────────────┘
```

- شبکه داکر: `frontend-net` (nginx↔web↔api) و `backend-net` (api↔redis↔postgres↔worker). پایتون و Postgres و Redis پورت بیرونی ندارند.
- اسکیل: فقط `worker` رپلیکا می‌شود (`docker compose up --scale worker=N`).

## ۳. قرارداد jobها (Redis Streams)

- استریم درخواست: `forecast:jobs` — فیلدها: `{ jobId, userId, planTier, market, symbol, timeframe, analysis, method, candles, requestedAt, attempt }`
- نتیجه: ورکر نتیجه را در استریم `forecast:results` می‌نویسد (`{ jobId, status: OK|ERROR, result/error }`) و Nest با consumer group می‌خواند و در Postgres ذخیره می‌کند (بدون صف جواب مجزای بروکری)
- قوانین: `jobId` یکتا (idempotency — نتیجه تکراری نادیده گرفته شود)، ACK صریح (`XACK`)، retry با شمارنده `attempt` و backoff، پیام‌های خراب بعد از N تلاش به استریم مرده `forecast:dlq`، سقف حجم پیام (خروجی خلاصه و نسخه‌دار).
- محدودیت مصرف per-plan روی `candles` و تعداد job هم‌زمان، سمت Nest قبل از `XADD` اعمال شود.
- مانیتورینگ: `XINFO` / RedisInsight.

## ۴. تغییرات پایتون (signalo)

1. **حذف خروجی فایل**: `save_summary` فایلی، `chart_artifacts`، کل رندر matplotlib، `data/outputs`، تست‌های assert روی PNG/فایل → assert روی dict/JSON.
2. **حذف وابستگی‌ها**: `matplotlib` و `Pillow` از `requirements.txt`.
3. **ورکر صف**: ماژول جدید `src/signalo/worker.py` — کانکت به Redis، مصرف `forecast:jobs` با consumer group، اجرای `run_prediction`/`StrategyService` در حافظه، انتشار نتیجه در `forecast:results` + `XACK`. هیچ write روی دیسک.
4. **خروجی JSON استاندارد**: تعریف `ForecastResult` (نسخه‌دار، مثلاً `v1`) شامل: meta، قیمت‌ها/اندیکاتورها (خلاصه‌سری)، سطوح، سیگنال و risk. همین dict مستقیم در Postgres ذخیره می‌شود.
5. تست‌ها: بازنویسی `test_smoke/test_artifacts` و تست‌های چارت به حالت in-memory.

## ۵. بک‌اند NestJS (ماژول‌ها)

- `auth`: ثبت‌نام/لاگین، JWT + API Key، گارد روی همه روت‌ها
- `users` + `plans` + `subscriptions`: پلن‌ها (سقف job روزانه/ماهانه، سقف candles، دسترسی به استراتژی‌ها)، وضعیت اشتراک
- `metering`: کم‌کردن سهمیه هنگام publish، ledger مصرف (`usage_ledger`) برای گزارش و صورتحساب
- `jobs`: ساخت job، `XADD` در Redis، consume نتیجه، ذخیره در `jobs` + `forecast_results`، وضعیت (`QUEUED/RUNNING/DONE/FAILED`) برای poll/websocket فرانت
- `billing`: جدا از متر (اینترفیس درگاه پرداخت؛ پیاده‌سازی درگاه فاز بعد)
- API عمومی (پشت nginx، زیر `/api`): `POST /auth/*`، `GET /me/usage`، `POST /forecast`، `GET /forecast/:jobId`، `GET /plans`، `POST /subscriptions`

## ۶. فرانت Next.js

- صفحات: لاگین/ثبت‌نام، داشبورد (وضعیت jobها + سهمیه مصرف)، فرم پیش‌بینی (نماد/تایم‌فریم/تحلیل)، نمایش نتیجه + چارت (lightweight-charts از روی JSON)، صفحه پلن/اشتراک
- گرفتن نتیجه: poll روی `GET /forecast/:jobId` (فاز بعد: websocket/SSE)

## ۷. دیتابیس (Postgres) — جدول‌ها

- `users (id, email, password_hash, created_at)`
- `plans (id, name, monthly_job_quota, max_candles, allowed_strategies, price)`
- `subscriptions (id, user_id, plan_id, status, current_period_end)`
- `usage_ledger (id, user_id, job_id, candles, cost_units, created_at)`
- `jobs (id, user_id, params_json, status, created_at, finished_at)`
- `forecast_results (job_id PK, result_json, created_at)`

## ۸. docker-compose (سرویس‌ها)

`nginx` (تنها exposed) • `web` (next) • `api` (nest) • `worker` (python، scale‌پذیر) • `redis` (صف Streams + کش + rate-limit) • `postgres` (volume)

## ۹. ترتیب اجرا (فازها)

1. **قرارداد**: فریز `ForecastResult v1` + پیام‌های job/result
2. **پایتون**: حذف فایل/PNG → خروجی in-memory → `worker.py` + بازنویسی تست‌ها
3. **زیرساخت**: `docker-compose` + nginx + SSL (کل پایتون فعلی باید سبز بماند)
4. **NestJS**: auth → plans/subscriptions → metering → jobs + Redis Streams wiring
5. **Next.js**: auth → فرم پیش‌بینی → نمایش نتیجه + چارت → سهمیه/پلن
6. **سخت‌سازی**: DLQ، timeout، rate limit، کش Redis، مانیتورینگ صف
7. **فاز بعد**: درگاه پرداخت، websocket، کش هوشمند، اتوسکیل ورکر

## ۱۰. ریسک‌ها و نکات

- ران‌های ML سنگین‌اند (دقیقه‌ای): timeout صف و سقف candles per-plan حیاتی است؛ برای اسکن‌های بزرگ job را async نگه دار (نه انتظار sync در فرانت).
- payload خیلی بزرگ در استریم نگه ندار؛ خروجی را خلاصه و نسخه‌دار نگه دار (مصرف‌کننده‌ها با `XREADGROUP` و `XACK` صریح).
- سکرت‌ها (JWT، پسورد DB، رمز Redis) فقط از env؛ هیچ‌کدام در ایمیج.
- بکاپ دوره‌ای Postgres از روز اول.
