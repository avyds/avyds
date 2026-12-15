# تسک‌های اجرایی لایه SaaS سیگنالو

- **نسخه:** 1.1
- **تاریخ:** 2026-11-17
- **مبنای تصمیم:** [`saas-lauer.md`](../../saas-lauer.md)
- **وضعیت:** P0 پذیرفته شده؛ P1 در حال تکمیل است (T66 CI سبز است؛ branch protection باقی مانده)
- **قاعده:** این سند تنها منبع حقیقت برای دامنه، ترتیب، اولویت و معیار پذیرش تسک‌های SaaS است. هر تغییر دامنه باید اول در همین سند ثبت شود، بعد کد نوشته شود.

---

## ۱. قواعد اجرا

### ۱.۱. اولویت‌ها

| اولویت | معنی | قاعده |
|---|---|---|
| **P0** | مسیر حداقلی MVP | تا سبز نشدن P0 هیچ کار P1/P2 شروع نمی‌شود. بدون این‌ها دموی end-to-end وجود ندارد. |
| **P1** | آماده‌سازی برای انتشار عمومی | بعد از P0 و قبل از production. امنیت، پایداری، پشتیبان‌گیری و CI. |
| **P2** | بعد از MVP | فقط با شاهد واقعی (ترافیک، درآمد، incident) شروع می‌شود. |

P0 یعنی «کار می‌کند»، نه «آماده production». P1 دروازه انتشار است.

### ۱.۲. Definition of Done هر تسک

هر تسک فقط وقتی Done است که همه موارد زیر باشند:

- [ ] کد فقط در پوشه‌های همان تسک تغییر کرده و refactor بی‌ربط ندارد.
- [ ] تست‌های Unit/Contract/Integration مربوط به همان تسک نوشته و سبز شده‌اند.
- [ ] تست‌های قدیمی مرتبط هنوز سبزند (`pytest -q` و در صورت نیاز `pytest src/signalo/strategies -q`).
- [ ] مسیر خطا (invalid input، timeout، dependency down، duplicate) تست شده است.
- [ ] اگر قرارداد wire تغییر کرده، schema و fixture به‌روز شده و نسخه بررسی شده است.
- [ ] لاگ ساختاریافته با `jobId`/`requestId` دارد و secret چاپ نمی‌شود.
- [ ] داکیومنت مرتبط به‌روز شده است؛ یا صریحاً نوشته شده «نیازی به داک جدید نیست».
- [ ] دستورهای تست و خروجی آن‌ها در PR ثبت شده‌اند.
- [ ] هیچ `.skip`/`TODO` بدون issue باقی نمانده است.

### ۱.۳. روش انجام هر تسک

1. یک تسک را بردار؛ یک branch با الگوی `feat/saas/T03-pure-runner`.
2. اول معیار پذیرش و تست‌های رفتاری را بنویس (برای منطق و قراردادها TDD؛ برای scaffold سخت‌گیری لازم نیست).
3. حداقل کد لازم را بنویس؛ بدون abstraction پیش‌دستانه.
4. تست‌های همان تسک + تست‌های legacy مرتبط را اجرا کن.
5. اگر رفتار/قرارداد عوض شد، docs/contracts را همان PR به‌روز کن.
6. PR کوچک و قابل revert بده؛ یک PR = یک تسک. اگر تسک L در عمل بیش از ۲ روز شد، همان ID را به دو PR «زیرساخت» و «رفتار» تقسیم کن و وابستگی جدید را در همین سند ثبت کن.
7. فقط بعد از سبز شدن gateها تسک را Done علامت بزن.

### ۱.۴. خارج از محدوده P0 (عمداً)

- Kubernetes، service mesh، Kafka/RabbitMQ، MinIO
- GraphQL، microfrontend، monorepo tool مثل Nx/Turborepo
- event sourcing، CQRS، multi-region
- WebSocket/SSE (MVP با polling)
- درگاه پرداخت واقعی (MVP فقط پلن رایگان)
- Redis cache برای نتیجه/پلن (در MVP نیازی نیست)
- Prometheus/Grafana/ELK/Sentry
- i18n framework (فقط یک فایل پیام فارسی)
- حذف سراسری `matplotlib`/`Pillow` و `data/outputs` (دلیل در بخش ۲)
- codegen تایپ TypeScript از JSON Schema
- visual regression، mutation testing، fuzz testing، load testing سنگین

---

## ۲. تصمیمات و اصلاحات دامنه

این بخش تصمیم‌های اجرایی را نسبت به سند اولیه شفاف می‌کند. دلیل هر اصلاح، جلوگیری از شکستن رفتار فعلی یا جلوگیری از پیچیدگی بی‌فایده است.

| موضوع | تصمیم اجرایی | دلیل / شاهد |
|---|---|---|
| خروجی فایل در worker | worker فقط JSON در حافظه می‌سازد و در Redis می‌نویسد؛ هیچ فایلی روی دیسک نمی‌سازد. | خواسته اصلی سند اولیه. تست با filesystem read-only. |
| حذف سراسری chart/PNG | در P0 انجام نمی‌شود. مسیر worker جدا می‌شود و image آن بدون `matplotlib`/`Pillow` ساخته می‌شود. حذف سراسری → P2. | `src/signalo/strategies/candlepattern/chart_renderer.py:15` و `src/signalo/strategies/scalp/common/output.py:9` در import سطح ماژول به matplotlib وابسته‌اند؛ حذف آن ۲۱۶ تست strategy را می‌شکند. |
| حذف `data/outputs` | در P0 حذف نمی‌شود. CLI و runnerهای قدیمی همان رفتار را دارند؛ فقط worker از مسیر pure استفاده می‌کند. | `src/signalo/cli.py:61`، `src/signalo/core/reporting.py:16`، `src/signalo/core/data_pipeline.py:194` و runnerها به این خروجی وابسته‌اند. |
| `requirements.txt` | دست نمی‌خورد. `requirements-worker.txt` جدا اضافه می‌شود. | image worker نباید chart deps نصب کند، ولی محیط توسعه/استراتژی‌ها باید سبز بماند. |
| صف داخلی Nest | در MVP از `@nestjs/schedule` استفاده می‌شود. BullMQ فقط وقتی اولین task داخلی واقعی (ایمیل/نوتیفیکیشن) اضافه شد. | هیچ task داخلی async در MVP وجود ندارد؛ BullMQ فعلاً پیچیدگی بی‌فایده است. |
| cache با Redis | در MVP نداریم. پلن‌ها در حافظه process کش می‌شوند و در write باطل می‌شوند. | یک API instance داریم؛ Redis cache فقط invalidation و ریسک eviction اضافه می‌کند. |
| API Key | P1، نه P0. | MVP وب با JWT کار می‌کند؛ مصرف‌کننده خارجی API هنوز وجود ندارد. |
| پلن پرداختی | P2؛ در MVP فقط پلن رایگان فعال می‌شد. T70 با `BILLING_MODE=zarinpal`، checkout و callback/verify زرین‌پال (sandbox پیش‌فرض) و قیمت تومانی اضافه شد. `BILLING_MODE=disabled` همچنان 501 می‌دهد. | درخواست محصول برای T70 و قیمت تومانی. |
| `allowed_strategies` | در MVP اولیه به `allowed_analyses`/`allowed_methods` تبدیل شد؛ در T80 فیلد اختیاری `strategy` و کاتالوگ `GET /api/strategies` اضافه شد. | مسیر MVP بدون schema مرده شروع شد؛ اکنون اجرای ۱۵ استراتژی موجود از همان job/worker پشتیبانی می‌شود. |
| `futures` و `leverage` ورودی | از قرارداد SaaS v1 حذف می‌شوند. leverage به‌صورت اطلاعاتی در نتیجه می‌ماند. | فرم MVP فیوچرز ندارد؛ کاهش سطح ریسک و ساده‌سازی قرارداد. |
| فیلدهای Redis Stream | هر entry فقط یک فیلد `payload` دارد که JSON معتبر طبق schema است. | mapping ساده‌تر، versioning ممکن، تست قرارداد مستقیم. |
| نام‌گذاری wire | JSON بیرونی `camelCase` است؛ ستون‌های Postgres `snake_case`. | سازگاری با TypeScript و Nest؛ map شدن در لایه persistence. |
| وضعیت job در API | `QUEUED` / `RUNNING` / `DONE` / `FAILED` / `EXPIRED` | هم‌راستا با سند اولیه و UI. |
| وضعیت در result stream | `RUNNING` / `OK` / `ERROR` | رویداد شروع + نتیجه نهایی در یک stream. |
| تعداد API instance | MVP تک‌instance است. | schedulerهای in-process و کش پلن ساده‌اند؛ scale افقی API → P2. |
| زبان UI | فارسی و RTL؛ متن‌ها در یک فایل `messages.ts` | بدون i18n framework؛ فقط یک زبان. |

---

## ۳. معماری هدف و مرزها

```text
browser
  │
  ▼
nginx (تنها پورت بیرونی: 80/443، SSL)
  ├── /      → Next.js (web:3000)
  └── /api   → NestJS (api:3001)
                    │
                    ├── Postgres (فقط backend-net)
                    └── Redis Streams + rate-limit keys (فقط backend-net)
                              │
                              ▼
                    Python worker (بدون پورت، scaleپذیر، read-only)
```

### جریان یک job

1. کاربر لاگین می‌کند و `accessToken` کوتاه‌عمر + refresh cookie می‌گیرد.
2. `POST /api/forecast` اعتبارسنجی، سهمیه و هم‌زمانی را در یک transaction بررسی می‌کند.
3. job در Postgres با وضعیت `QUEUED` ثبت می‌شود؛ `usage_ledger` هم در همان transaction نوشته می‌شود.
4. Nest پیام `JobMessage v1` را در `forecast:jobs` می‌نویسد و `published_at` را set می‌کند. اگر Redis پایین باشد، job در DB می‌ماند و sweeper بعداً publish می‌کند.
5. worker با consumer group پیام را می‌خواند، `RUNNING` را در `forecast:results` می‌نویسد، محاسبه را در حافظه انجام می‌دهد و `OK/ERROR` را می‌نویسد.
6. Nest result consumer با group جداگانه نتیجه را می‌خواند، schema را validate می‌کند، در `forecast_results` upsert می‌کند و job را terminal می‌کند؛ بعد `XACK`.
7. فرانت با polling روی `GET /api/forecast/:jobId` نتیجه را می‌گیرد و چارت را از JSON رسم می‌کند.
8. هیچ فایل/PNG از worker بیرون نمی‌آید؛ هیچ پورت بیرونی جز nginx وجود ندارد.

### مرزهای اعتماد

- browser فقط با nginx حرف می‌زند.
- Python worker هیچ پورت و هیچ دسترسی مستقیم به Postgres ندارد.
- Redis و Postgres هیچ published port ندارند.
- Nest تنها نویسنده Postgres است.
- قرارداد بین Nest و Python فقط JSON schema + Redis Streams است.

---

## ۴. نقشه پوشه‌ها

```text
signalo/
├── apps/
│   ├── api/                              # NestJS
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.sql
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── config/                   # env validation + config
│   │   │   ├── common/
│   │   │   │   ├── guards/
│   │   │   │   ├── filters/
│   │   │   │   ├── interceptors/
│   │   │   │   └── dto/
│   │   │   ├── infra/
│   │   │   │   ├── prisma/
│   │   │   │   └── redis/
│   │   │   └── modules/
│   │   │       ├── auth/
│   │   │       ├── users/
│   │   │       ├── plans/
│   │   │       ├── subscriptions/
│   │   │       ├── metering/
│   │   │       └── jobs/
│   │   └── test/
│   │       ├── *.e2e-spec.ts
│   │       └── integration/
│   └── web/                              # Next.js App Router
│       ├── src/
│       │   ├── app/
│       │   │   ├── (auth)/login/page.tsx
│       │   │   ├── (auth)/register/page.tsx
│       │   │   ├── (dashboard)/layout.tsx
│       │   │   ├── (dashboard)/page.tsx
│       │   │   ├── (dashboard)/forecast/new/page.tsx
│       │   │   ├── (dashboard)/forecast/[jobId]/page.tsx
│       │   │   └── (dashboard)/plans/page.tsx
│       │   ├── components/
│       │   ├── hooks/
│       │   └── lib/
│       └── e2e/
├── contracts/                            # تنها منبع قرارداد wire
│   ├── README.md
│   └── v1/
│       ├── api-error.schema.json
│       ├── forecast-request.schema.json
│       ├── job-message.schema.json
│       ├── result-envelope.schema.json
│       ├── forecast-result.schema.json
│       ├── dlq-entry.schema.json
│       ├── fixtures/
│       └── invalid/
├── infra/
│   ├── compose.yml
│   ├── compose.e2e.yml
│   ├── .env.example
│   ├── nginx/
│   │   ├── nginx.conf
│   │   └── conf.d/default.conf
│   ├── docker/
│   │   ├── api.Dockerfile
│   │   ├── web.Dockerfile
│   │   └── worker.Dockerfile
│   └── certs/                            # gitignore
├── src/signalo/
│   ├── forecast_core.py                  # محاسبه pure و بدون I/O
│   └── saas/
│       ├── __init__.py
│       ├── contracts.py                  # Pydantic models
│       ├── result_builder.py             # legacy result → ForecastResult v1
│       ├── settings.py
│       ├── logging.py
│       ├── streams.py
│       ├── worker.py
│       └── healthcheck.py
├── tests/saas/
│   ├── unit/
│   ├── contract/
│   └── integration/
├── scripts/
│   ├── validate_contracts.py
│   ├── dev-certs.sh
│   ├── db-backup.sh
│   └── smoke-saas.sh
├── docs/
│   ├── plans/SAAS_LAYER_TASKS_FA.md      # همین سند
│   ├── guides/SAAS_LOCAL_DEV_FA.md       # بعد از T10
│   ├── guides/SAAS_OPERATIONS_FA.md      # قبل از انتشار
│   └── reports/SAAS_LAYER_REPORT_FA.md    # پایان MVP
├── Makefile
├── requirements-worker.txt
├── requirements-dev.txt
└── ...
```

### قواعد پوشه‌بندی

- `apps/api` فقط کد Nest؛ controller فقط HTTP/validation، منطق در service.
- `apps/web` فقط کد Next؛ fetch و auth در `lib/`، hookهای stateful در `hooks/`، کامپوننت‌های نمایشی در `components/`.
- `src/signalo/forecast_core.py` هیچ import از FastAPI/Nest/Redis/فایل ندارد؛ فقط داده و محاسبه.
- `src/signalo/saas/` فقط glue مربوط به worker و قرارداد؛ منطق مدل را دوباره پیاده نمی‌کند.
- `contracts/` تنها محل schemaهای wire است. schema در دو جا کپی نمی‌شود.
- `infra/` فقط deploy؛ منطق business در آن نیست.
- `tests/saas/` تست‌های جدید؛ تست‌های legacy سر جای خود می‌مانند.
- در MVP package مشترک npm نمی‌سازیم؛ دو app مستقل با `package-lock` جدا.
- `.gitignore` باید `apps/*/node_modules`، `apps/*/.next`، `apps/*/dist`، `apps/*/coverage`، `playwright-report`، `test-results`، `infra/.env` و `infra/certs` را پوشش دهد.

---

## ۵. قراردادهای wire — v1

### ۵.۱. سیاست نسخه‌دهی

- schemaها در `contracts/v1/` می‌مانند و `schemaVersion` دارند.
- تغییر سازگار: فقط فیلد optional جدید. نسخه عوض نمی‌شود.
- تغییر ناسازگار (حذف/تغییر نام/تغییر type/افزودن enum value): `v2` جدید + دوره پشتیبانی هم‌زمان. در MVP فقط v1.
- Nest هنگام consume، `schemaVersion` را validate می‌کند؛ نسخه ناشناخته → DLQ + ACK.
- `ForecastResult` ذخیره‌شده در Postgres، نسخه خودش را داخل `result_json.schemaVersion` دارد.
- `dlq-entry v1` شکل داخلی DLQ است: `{schemaVersion:"dlq.v1", sourceStream, sourceId, reason, originalPayload, failedAt}`. این schema فقط برای replay/ops است و به API عمومی راه ندارد.

### ۵.۲. `JobMessage v1`

```json
{
  "schemaVersion": "job.v1",
  "jobId": "uuid",
  "userId": "uuid",
  "planTier": "free",
  "request": {
    "market": "crypto",
    "symbol": "BTCUSDT",
    "timeframe": "4h",
    "analysis": ["technical", "indicator"],
    "method": ["ml"],
    "candles": 500,
    "session": "utc"
  },
  "requestedAt": "2026-11-12T12:00:00Z",
  "attempt": 0
}
```

قواعد:

- `jobId` یکتا؛ worker با همین کلید idempotent رفتار می‌کند.
- `request` دقیقاً همان `ForecastRequest v1` است.
- `attempt` از 0 شروع می‌شود؛ در MVP فقط 0 استفاده می‌شود، در P1 برای retry.
- فیلدهای ممنوع: `raw_csv`، `output_dir`، `futures`، `leverage`، هر فیلد ناشناخته.

### ۵.۳. `ForecastRequest v1`

| فیلد | نوع | قاعده |
|---|---|---|
| `market` | enum | `crypto`، `forex`، `stock` |
| `symbol` | string | 1 تا 32 کاراکتر، `^[A-Za-z0-9._=/-]+$` |
| `timeframe` | enum | `1m`، `5m`، `15m`، `30m`، `1h`، `4h`، `1d` |
| `analysis` | array unique | حداقل 1، حداکثر 4؛ `technical`، `fundamental`، `candle`، `indicator` |
| `method` | array unique | حداقل 1، حداکثر 2؛ `ml`، `dl` |
| `candles` | integer | 100 تا 5000؛ سقف پلن هم اعمال می‌شود |
| `session` | enum | پیش‌فرض `utc`؛ `new_york`، `japan`، `california`، `england`، `london` |

### ۵.۴. `ResultEnvelope v1`

حالت موفق (`result` کامل باید طبق `forecast-result.schema.json` باشد؛ اینجا فقط کلید نسخه نشان داده شده است):

```json
{
  "schemaVersion": "result.v1",
  "jobId": "uuid",
  "status": "OK",
  "attempt": 0,
  "producedAt": "2026-11-12T12:00:10Z",
  "durationMs": 10000,
  "result": { "schemaVersion": "forecast.v1" }
}
```

حالت خطا:

```json
{
  "schemaVersion": "result.v1",
  "jobId": "uuid",
  "status": "ERROR",
  "attempt": 0,
  "producedAt": "2026-11-12T12:00:10Z",
  "durationMs": 1000,
  "error": {
    "code": "DATA_UNAVAILABLE",
    "message": "market data source unavailable",
    "retryable": true
  }
}
```

حالت شروع:

```json
{
  "schemaVersion": "result.v1",
  "jobId": "uuid",
  "status": "RUNNING",
  "attempt": 0,
  "producedAt": "2026-11-12T12:00:01Z",
  "durationMs": 0
}
```

### ۵.۵. `ForecastResult v1`

```json
{
  "schemaVersion": "forecast.v1",
  "meta": {
    "engineVersion": "2.0.0",
    "createdAt": "2026-11-12T12:00:10Z",
    "market": "crypto",
    "symbol": "BTCUSDT",
    "timeframe": "4h",
    "session": "utc",
    "analysis": ["technical", "indicator"],
    "methods": ["ml"],
    "dataSource": "binance",
    "candlesRequested": 500,
    "candlesUsed": 500,
    "durationMs": 10000
  },
  "price": {
    "current": 100000.0,
    "target": 101500.0,
    "changePct": 1.5
  },
  "series": {
    "limit": 300,
    "totalCandles": 500,
    "truncated": true,
    "candles": [
      { "time": 1730000000, "open": 100000.0, "high": 100500.0, "low": 99500.0, "close": 100200.0, "volume": 12.5 }
    ],
    "indicators": {
      "ema12": [{ "time": 1730000000, "value": 99900.0 }],
      "ema26": [{ "time": 1730000000, "value": 99500.0 }],
      "bbUpper": [{ "time": 1730000000, "value": 101000.0 }],
      "bbLower": [{ "time": 1730000000, "value": 99000.0 }]
    }
  },
  "indicatorsLatest": {
    "ema12": 99900.0,
    "ema26": 99500.0,
    "macd": 400.0,
    "rsi14": 57.2,
    "atr14": 1200.0,
    "bbWidth": 0.02,
    "channelPos": 0.61
  },
  "levels": {
    "support": [99000.0],
    "resistance": [102000.0],
    "pivot": 100500.0
  },
  "signal": {
    "operation": "long",
    "confidencePct": 72.5,
    "riskReward": 2.1,
    "entry": 100000.0,
    "stopLoss": 98500.0,
    "takeProfits": [101500.0, 103000.0, 104500.0],
    "suggestedLeverage": 2.0,
    "appliedLeverage": 1.0
  },
  "risk": {
    "level": "medium",
    "riskPerUnit": 1500.0,
    "notes": ["high realized volatility/ATR"]
  },
  "models": {
    "accepted": ["ml_technical"],
    "rejected": ["ml_candle"],
    "items": [
      {
        "name": "ml_technical",
        "kind": "technical",
        "method": "ml",
        "prediction": 101200.0,
        "direction": "up",
        "metrics": { "r2": 0.1, "mae": 100.0, "rmse": 120.0, "directionAccuracy": 0.55 },
        "passed": true,
        "included": true
      }
    ]
  },
  "qualityGate": {
    "usedModels": 1,
    "totalModels": 2,
    "allPassed": true,
    "policy": "only explicit passed=true models enter target ensemble"
  },
  "warnings": [
    { "code": "SERIES_TRUNCATED", "message": "only the last 300 candles are included" }
  ]
}
```

قواعد عددی و اندازه:

- هیچ `NaN`/`Infinity` مجاز نیست؛ Pydantic با `allow_inf_nan=False` و builder با sanitizer.
- قیمت‌ها و اندیکاتورها finite؛ اگر مقدار معتبر نیست، فیلد optional `null` یا آرایه خالی.
- timestamp متادیتا: ISO-8601 UTC با `Z`؛ timestamp سری‌ها: Unix seconds.
- `series.candles` حداکثر 300؛ هر آرایه indicator حداکثر 300 و هم‌تراز با candles یا خالی؛ `models.items` حداکثر 20؛ `levels` هرکدام حداکثر 5؛ `warnings` حداکثر 20؛ `risk.notes` حداکثر 10.
- اندازه نهایی JSON حداکثر **512 KiB**؛ بیشتر از آن → `RESULT_TOO_LARGE`.
- فیلد سنگین `features` از خروجی مدل حذف می‌شود؛ `similar_patterns` حداکثر 5 مورد.
- `signal` همیشه وجود دارد؛ اگر سیگنال نیست `operation="stayout"` و `takeProfits=[]`.
- `models.items[].kind` یکی از `technical|fundamental|candle_pattern|indicator`؛ `method` یکی از `ml|dl`؛ `direction` یکی از `up|down|flat`. مدل خطادار با `passed=false`، `included=false` و فیلد optional `error` می‌آید؛ `metrics` optional است.
- کدهای warning در v1: `NEWS_OFFLINE`، `SERIES_TRUNCATED`، `DATA_SOURCE_UNKNOWN`، `MODEL_ERROR`، `LEVERAGE_DATASET_MISSING`.

### ۵.۶. کدهای خطا

شکل خطای API (`api-error.schema.json`):

```json
{
  "error": {
    "code": "QUOTA_EXCEEDED",
    "message": "monthly job quota exceeded",
    "details": { "limit": 20, "used": 20 },
    "requestId": "uuid"
  }
}
```

| کد | HTTP | retryable | معنی |
|---|---|---|---|
| `INVALID_REQUEST` | 400 | false | بدنه نامعتبر/فیلد ناشناخته |
| `UNAUTHORIZED` | 401 | false | توکن/کلید نامعتبر |
| `FORBIDDEN` | 403 | false | دسترسی به منبع دیگران |
| `NOT_FOUND` | 404 | false | job/plan پیدا نشد |
| `CONFLICT` | 409 | false | ایمیل تکراری/پلن فعال تکراری |
| `QUOTA_EXCEEDED` | 429 | false | سقف روزانه/ماهانه |
| `CONCURRENCY_LIMIT` | 429 | false | job هم‌زمان زیاد |
| `PLAN_LIMIT` | 422 | false | candles/analysis/method خارج از پلن |
| `PAYMENT_PROVIDER_NOT_CONFIGURED` | 501 | false | پلن پرداختی در MVP |
| `DATA_UNAVAILABLE` | stream | true | منبع داده در دسترس نیست |
| `INVALID_DATA` | stream | false | داده ورودی ناقص/کم |
| `UPSTREAM_TIMEOUT` | stream | true | timeout منبع داده |
| `COMPUTE_ERROR` | stream | true | خطای محاسبه |
| `RESULT_TOO_LARGE` | stream | false | نتیجه از سقف حجم بیشتر |
| `CONTRACT_ERROR` | stream | false | schema/نسخه نامعتبر |
| `JOB_TIMEOUT` | stream | false | job از سقف زمانی گذشت |
| `INTERNAL` | 500/stream | true | خطای پیش‌بینی‌نشده |

---

## ۶. استراتژی تست

### ۶.۱. هرم تست و ابزارها

| نوع | ابزار | چه چیزی | کجا | سرعت |
|---|---|---|---|---|
| Static | `tsc --noEmit`، ESLint، `next build`، import smoke | type، lint، build | CI و local | ثانیه |
| Unit | pytest، Jest، Vitest + RTL | منطق خالص، mapper، guard، hook | co-located یا `tests/saas/unit` | ثانیه |
| Contract | `jsonschema` (Python)، `ajv` (Nest) | schema/fixture/نسخه/فیلد ممنوع | `tests/saas/contract` و API test | ثانیه |
| Integration | pytest + Redis واقعی؛ Nest Testing + Postgres/Redis واقعی | stream، transaction، quota race، consumer | `tests/saas/integration`، `apps/api/test/integration` | ده‌ها ثانیه |
| API E2E | supertest | auth/quota/jobs/result از HTTP | `apps/api/test/*.e2e-spec.ts` | ده‌ها ثانیه |
| UI E2E | Playwright | سناریوی کامل از nginx | `apps/web/e2e` | ۱ تا ۳ دقیقه |
| Failure injection | pytest/Jest/Playwright | Redis down، DB down، malformed، timeout، duplicate | Integration | ده‌ها ثانیه |
| Security | pytest/Jest/Playwright | IDOR، token، quota، headers، secrets | Integration/E2E | ده‌ها ثانیه |
| Operational | script/manual | backup/restore، health، restart | P1 | دقیقه |

### ۶.۲. تست‌های الزامی به تفکیک لایه

**Python core/worker:**

- محاسبه با sample CSV بدون شبکه؛ deterministic با seed ثابت.
- مسیر pure هیچ فایل/دایرکتوری نمی‌سازد (tmp cwd + assert خالی).
- result v1 طبق schema معتبر است؛ NaN/Infinity رد می‌شود.
- series truncation، result size cap، مدل reject شده، مدل exception.
- malformed JSON → DLQ + ACK؛ invalid request → ERROR غیرقابل retry + ACK.
- compute/data error → ERROR با `retryable` درست.
- duplicate delivery → نتیجه idempotent (Nest تست می‌کند؛ worker قرارداد را حفظ می‌کند).
- SIGTERM وسط کار → job فعلی تمام/ACK یا pending می‌ماند؛ crash → claim.
- heartbeat در Redis set می‌شود.

**NestJS:**

- auth: ثبت‌نام تکراری، رمز غلط، refresh rotation، refresh کهنه، logout، توکن منقضی.
- authz: job کاربر دیگر → 404؛ API بدون توکن → 401.
- subscription: free خودکار، فقط یک ACTIVE، paid → 501، manual mode فقط در تست.
- metering: daily/monthly/concurrent/max candles؛ race با `Promise.all`؛ ledger unique.
- jobs: transaction rollback، outbox publish، Redis down، ownership، list.
- consumer: RUNNING/OK/ERROR، duplicate، late result بعد از EXPIRED، malformed، wrong version، DB failure بدون ACK، claim بعد از restart.
- timeout sweeper: job قدیمی → EXPIRED؛ terminal دست‌نخورده.
- validation: فیلد ناشناخته، `raw_csv`، `output_dir` → 400.
- response: error envelope، requestId، عدم افشای hash/secret.

**Next.js:**

- API client: 401 → یک refresh → retry؛ refresh fail → logout/redirect؛ عدم refresh هم‌زمان چندگانه.
- form validation: candles، symbol، analysis/method خالی.
- polling hook: stop روی DONE/FAILED/EXPIRED، abort روی unmount، عدم overlap.
- chart mapper: داده کم/خالی، truncation، timestamp.
- components: usage meter، status badge، plan card، error/empty/loading.
- E2E: ثبت‌نام → ساخت job → نتیجه → chart → usage؛ unauthorized redirect.

### ۶.۳. دستورهای gate

```bash
# Python legacy + SaaS
pytest -q
pytest src/signalo/strategies -q
pytest -q tests/saas                         # unit/contract only (addopts پیش‌فرض)
pytest -q -o addopts="" -m integration tests/saas   # نیاز به Redis/Postgres

# API
npm --prefix apps/api run lint
npm --prefix apps/api run test
npm --prefix apps/api run test:e2e
npm --prefix apps/api run build

# Web
npm --prefix apps/web run lint
npm --prefix apps/web run typecheck
npm --prefix apps/web run test
npm --prefix apps/web run build

# Full stack
make test-e2e
make test-all
```

### ۶.۴. چه چیزی تست نشود

- internals خود Nest/Prisma/Next و کتابخانه chart
- getter/setterهای بی‌منطق
- snapshot کل صفحه یا CSS
- mock کردن همه‌چیز؛ فقط مرزهای network/DB/Redis mock شوند
- coverage عددی به‌عنوان هدف؛ تمرکز روی branchهای خطا و پول/سهمیه
- load/chaos/mutation/visual regression در MVP

### ۶.۵. داده تست

- `data/samples/crypto_data.csv` تنها fixture داده بازار است؛ در تست‌ها به ۳۰۰ کندل بریده می‌شود.
- fixtureهای JSON قرارداد در `contracts/v1/fixtures` کوچک و hand-written هستند.
- E2E با `FORECAST_DATA_MODE=fixture` و `FORECAST_NEWS_MODE=off` اجرا می‌شود؛ هیچ درخواست اینترنتی ندارد.
- ایمیل E2E با timestamp یکتا ساخته می‌شود؛ DB تست disposable است.
- هیچ secret واقعی در fixture نیست.

### ۶.۶. قواعد نوشتن تست

- هر تست یک رفتار را بسنجد؛ نام تست رفتار را بگوید، نه نام تابع.
- الگوی Arrange/Act/Assert؛ داده‌سازی با factory کوچک، نه fixture غول.
- فقط مرزهای شبکه/DB/Redis/زمان mock شوند؛ منطق تحت تست را mock نکن.
- برای زمان از fake timer/clock استفاده کن؛ `sleep` واقعی ننویس.
- تست‌ها مستقل و قابل اجرای تنها باشند؛ به ترتیب اجرا وابسته نباشند.
- تست integration داده یکتا بسازد و در teardown پاک کند.
- برای هر قرارداد، حداقل یک تست منفی (فیلد ناشناخته/نسخه غلط/NaN) بنویس.
- assertion روی رفتار/قرارداد باشد، نه روی پیاده‌سازی داخلی.

---

## ۷. استراتژی مستندسازی

### ۷.۱. نقشه داکیومنت‌ها

| سند | محتوا | چه زمانی | منبع حقیقت |
|---|---|---|---|
| `contracts/README.md` | نسخه‌دهی، مالکیت، روند تغییر، محدودیت‌ها | T01 | schemaها |
| `docs/plans/SAAS_LAYER_TASKS_FA.md` | دامنه، اولویت، تسک، پذیرش | همین حالا | همین سند |
| `docs/guides/SAAS_LOCAL_DEV_FA.md` | env، compose، migrate/seed، تست، fixture mode، خطاهای رایج | T10 و تکمیل در T50 | Makefile/compose |
| OpenAPI در `/api/docs` | endpointها، DTO، خطاها | T67 (P1) | decoratorهای Nest |
| `docs/guides/SAAS_OPERATIONS_FA.md` | deploy، migrate، backup/restore، queue inspect، DLQ replay، timeout، log، rotate secret | T63 (P1) | compose/scriptها |
| `docs/reports/SAAS_LAYER_REPORT_FA.md` | نتیجه MVP، انحراف‌ها، تست‌ها، محدودیت‌ها، next steps | T53 | کد و تست |
| `docs/README.md` | فهرست docs | همین حالا + پایان | — |
| `docs/STRUCTURE.md` | نقشه ماژول‌ها | پایان P0 | کد |
| `README.md` ریشه | نصب/اجرا/تست/لینک docs | پایان P0 | — |

### ۷.۲. قواعد نوشتن

- یک واقعیت فقط در یک جا. docs به schema/OpenAPI/Makefile لینک می‌دهد، کپی نمی‌کند.
- راهنماها فارسی؛ نام فیلد/دستور/کد انگلیسی.
- هر دستور باید copy-paste قابل اجرا باشد.
- هیچ secret واقعی در docs نباشد؛ فقط placeholder.
- ادعای رفتاری باید به کد/تست ارجاع دهد (`file:line`) یا صریحاً «تأییدنشده» علامت بخورد.
- برای هر تغییر کوچک داک جدید نساز؛ سند موجود را به‌روز کن.
- ADR جدا برای هر تصمیم نساز؛ تصمیم‌های مهم در بخش ۲ همین سند و گزارش نهایی ثبت می‌شوند.
- screenshot و دیاگرام اضافه فقط اگر فهم را واقعاً بهتر کند؛ یک دیاگرام معماری کافی است.

### ۷.۳. محتوای حداقلی `SAAS_LOCAL_DEV_FA.md`

1. پیش‌نیازها: Docker، Node 22 LTS، Python 3.12.
2. `make env` و متغیرهای لازم.
3. `make up` / `make down` / `make logs` / `make ps`.
4. `make migrate` / `make seed`.
5. اجرای تست‌ها و E2E.
6. fixture mode و نمونه job.
7. خطاهای رایج: پورت اشغال، cert، Redis auth، migration drift.
8. هشدار: API/DB/Redis را مستقیم expose نکن.

### ۷.۴. محتوای حداقلی `SAAS_OPERATIONS_FA.md` (P1)

1. deploy و rollback (forward-fix).
2. migrate + backup قبل از migrate.
3. backup/restore با `pg_dump`/`pg_restore`.
4. بررسی صف: `XLEN`، `XINFO STREAM`، `XPENDING`، `XAUTOCLAIM`.
5. DLQ: بررسی و requeue.
6. timeout/retry: تنظیمات و رفتار.
7. logها و redaction.
8. rotate secretها و اثر آن روی session.
9. scale worker با compose؛ هشدار single API.
10. چک‌لیست incident.

---

## ۸. تسک‌ها

### ۸.۱. نمای کلی اولویت‌ها

| اولویت | تسک‌ها | نتیجه |
|---|---|---|
| **P0** | T00–T05، T10، T20–T27، T40–T46، T50–T53 | MVP کامل و قابل دمو |
| **P1** | T60–T67 | آماده انتشار عمومی |
| **P2** | T70–T75 | بعد از MVP با شاهد واقعی |

| فاز | تسک‌ها | وضعیت |
|---|---|---|
| ۰ — قرارداد و worker | T00–T05 | DONE |
| ۱ — data plane | T10 | DONE |
| ۲ — NestJS | T20–T27 | DONE |
| ۳ — Next.js | T40–T46 | DONE |
| ۴ — تحویل E2E | T50–T53 | DONE |
| ۵ — انتشار | T60–T67 | PARTIAL — T60–T65 و T67 DONE؛ T66 CI green / branch protection pending |
| ۶ — بعد از MVP | T70–T75 | TODO |

**آخرین به‌روزرسانی وضعیت (۲۰۲۶-۱۱-۱۷):** T60–T65 و T67 انجام و تأیید شده‌اند. T66 اکنون روی GitHub با remote واقعی اجرا شده و اولین run سبز آن `44054436976` است؛ فقط فعال‌سازی branch protection باقی مانده است. تا فعال‌شدن branch protection، فاز P1 کامل نیست و شروع P2 بدون شاهد مجاز نیست.

شاهدهای تفصیلی:

- گزارش امنیتی T65: [`../reports/SAAS_SECURITY_REVIEW_FA.md`](../reports/SAAS_SECURITY_REVIEW_FA.md)
- وضعیت CI و branch protection: [`../guides/SAAS_CI_FA.md`](../guides/SAAS_CI_FA.md)
- راهنمای OpenAPI: [`../guides/SAAS_API_FA.md`](../guides/SAAS_API_FA.md)
- گزارش وضعیت P1: [`../reports/SAAS_LAYER_REPORT_FA.md`](../reports/SAAS_LAYER_REPORT_FA.md)

تاریخ پذیرش MVP (T53): **۲۰۲۶-۱۱-۱۶**. شاهدها و محدودیت‌های باقی‌مانده در [`../reports/SAAS_LAYER_REPORT_FA.md`](../reports/SAAS_LAYER_REPORT_FA.md) ثبت شده‌اند.

> وضعیت جزئی هر تسک در issue/PR tracker نگه داشته می‌شود؛ این جدول فقط نمای فاز است.

### فاز ۰ — قرارداد و worker پایتون (P0)

#### T00 — Baseline، dev deps و guardrail تست

- **اولویت:** P0 · **حجم:** S · **وابستگی:** —
- **هدف:** قبل از تغییر، وضعیت سبز فعلی ثبت شود و ابزار تست مشترک آماده شود.
- **فایل‌ها:** `requirements-dev.txt`، `pyproject.toml`، `.gitignore`
- **گام‌ها:**
  1. `pytest --collect-only -q` و `pytest src/signalo/strategies --collect-only -q` را اجرا و تعداد baseline را ثبت کن (در زمان نوشتن: ۲۳ و ۲۱۶).
  2. `requirements-dev.txt` با `-r requirements.txt`، `pytest`، `httpx`، `jsonschema` و `redis`.
  3. marker `integration` را در `pyproject.toml` تعریف کن و `addopts = "-m 'not integration'"` بگذار تا `pytest -q` پیش‌فرض به Redis/Postgres نیاز نداشته باشد. اجرای integration با `-o addopts="" -m integration` انجام شود.
  4. `.gitignore` را برای `apps/*/node_modules`، `.next`، `dist`، `coverage`، `playwright-report`، `test-results`، `infra/.env`، `infra/certs` تکمیل کن.
- **تست:** `pytest -q` و `pytest src/signalo/strategies -q` باید سبز باشند؛ هیچ تست جدیدی لازم نیست.
- **پذیرش:** baseline سبز؛ markerها شناخته‌شده؛ هیچ تغییر production code.
- **خارج از محدوده:** نصب/اجرای linter سراسری Python.

#### T01 — فریز قرارداد v1

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T00
- **هدف:** قرارداد بین Nest و Python و فرانت قبل از کد فریز شود.
- **فایل‌ها:** `contracts/README.md`، `contracts/v1/*.schema.json`، `contracts/v1/fixtures/`، `contracts/v1/invalid/`، `scripts/validate_contracts.py`
- **گام‌ها:**
  1. شش schema بنویس: `forecast-request`، `job-message`، `result-envelope`، `forecast-result`، `api-error`، `dlq-entry`.
  2. enumها، `required`، `additionalProperties: false`، `maxLength`/`maxItems` را اعمال کن؛ سقف 512 KiB در worker و consumer (نه در JSON Schema) enforce می‌شود.
  3. fixture موفق برای job/result/error/dlq + fixtureهای نامعتبر (NaN، فیلد ناشناخته، version غلط، series بزرگ).
  4. `scripts/validate_contracts.py` با `jsonschema` بنویس؛ در CI/gate اجرا شود.
  5. در `contracts/README.md` روند تغییر سازگار/ناسازگار و مالکیت را بنویس.
- **تست:** fixtureهای معتبر pass؛ نامعتبرها fail؛ schema خودش JSON Schema معتبر باشد؛ `raw_csv`/`output_dir`/`futures` در request رد شوند.
- **پذیرش:** schemaها تنها منبع قراردادند؛ هیچ کپی در apps نیست؛ نام‌گذاری camelCase.
- **خارج از محدوده:** تولید کد TypeScript/Python از schema.

#### T02 — مدل‌های قرارداد پایتون

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T01
- **هدف:** worker بتواند پیام/نتیجه را type-safe بسازد و validate کند.
- **فایل‌ها:** `src/signalo/saas/contracts.py`، `tests/saas/contract/`
- **گام‌ها:**
  1. Pydantic v2 models با `extra="forbid"`، `allow_inf_nan=False` و enumهای v1؛ شامل `DlqEntry`.
  2. `parse_job(payload)`، `parse_result(payload)`، `to_payload(model)` با JSON فشرده و `ensure_ascii=False`.
  3. `ContractError` با کد `CONTRACT_ERROR` و پیام کوتاه بدون افشای payload.
  4. تست drift: فیلدهای required سطح بالا بین schema و model هم‌خوان باشند.
- **تست:** round-trip fixtureها؛ رد invalid fixtureها؛ رد NaN/Infinity؛ رد فیلد ناشناخته؛ تست serialization پایدار.
- **پذیرش:** import بدون Redis/شبکه کار کند؛ هیچ I/O نداشته باشد.
- **خارج از محدوده:** validation منطق business (سقف پلن در Nest است).

#### T03 — مسیر پیش‌بینی pure و builder نتیجه v1

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T01، T02
- **هدف:** محاسبه پیش‌بینی از I/O و فایل جدا شود و خروجی v1 ساخته شود.
- **فایل‌ها:** `src/signalo/forecast_core.py`، `src/signalo/saas/result_builder.py`، `src/signalo/cli.py`، `tests/saas/unit/`
- **گام‌ها:**
  1. از `cli.run_prediction` منطق `load_candles` و `compute_forecast` را جدا کن؛ در `compute_forecast` هیچ `Path`/`mkdir`/`to_csv`/`write_text` نباشد (خواندن fixture در `load_candles` مجاز است).
  2. `run_prediction` فقط wrapper legacy بماند: load، persist خروجی‌های قبلی (raw/datasets/summary) و return.
  3. `load_candles` حالت `live` و `fixture` داشته باشد؛ fixture فقط برای تست/worker با env.
  4. `build_forecast_result(legacy_result, df, request, duration_ms)` بساز: meta، price، series، indicatorsLatest، levels، signal، risk، models، qualityGate، warnings.
  5. `features` و داده‌های سنگین را حذف کن؛ series را به 300 برش بده؛ NaN/Infinity را sanitize کن؛ سقف 512 KiB را enforce کن.
  6. news را با timeout قابل تنظیم صدا بزن؛ حالت `off` مقدار neutral بدهد.
- **تست:**
  - Unit: محاسبه با sample CSV؛ deterministic؛ نتیجه schema-valid؛ سری/مدل‌ها/سطوح.
  - No-file: اجرای pure در tmp cwd هیچ فایلی نسازد.
  - Edge: داده کم، مدل reject، exception مدل، news off، series truncation، result بزرگ.
  - Regression: `pytest -q` و `pytest src/signalo/strategies -q` سبز؛ CLI همچنان فایل‌های قبلی را بسازد.
- **پذیرش:** worker می‌تواند بدون `output_dir` محاسبه کند؛ legacy behavior حفظ شود.
- **خارج از محدوده:** حذف `save_summary`/`build_all`/chart code از کل repo.

#### T04 — worker مصرف‌کننده Redis Streams

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T02، T03
- **هدف:** یک worker بدون state که job را می‌خواند، محاسبه می‌کند و نتیجه استاندارد می‌نویسد.
- **فایل‌ها:** `src/signalo/saas/settings.py`، `logging.py`، `streams.py`، `worker.py`، `healthcheck.py`، `tests/saas/integration/`
- **گام‌ها:**
  1. settings از env با validate صریح؛ هیچ secret پیش‌فرض.
  2. logging JSON به stdout؛ فیلدهای `event`، `jobId`، `attempt`، `durationMs`، `errorCode`.
  3. `StreamsClient` برای `ensure_group`، `add`، `read_group`، `ack`، `claim`، `add_dlq`.
  4. حلقه worker: `XREADGROUP` → validate → publish `RUNNING` → compute → publish `OK/ERROR` → `XACK`. اگر publish یا DLQ نوشتن شکست خورد، `XACK` نکن تا پیام pending بماند.
  5. پیام خراب → DLQ طبق `dlq-entry.schema.json` + ACK. خطای محاسبه → ERROR با `retryable` درست + ACK. خطای قرارداد → DLQ. نقشه خطا: `Timeout`→`UPSTREAM_TIMEOUT`، `ConnectionError`→`DATA_UNAVAILABLE`، `ValueError` داده→`INVALID_DATA`، بقیه→`COMPUTE_ERROR`.
  6. `XAUTOCLAIM` دوره‌ای برای pendingهای idle؛ heartbeat با thread پس‌زمینه (در طول job طولانی هم تازه بماند)؛ SIGTERM graceful.
  7. خطای اتصال Redis → retry با backoff و reconnect؛ crash سریع بدون log گم‌شده نکن.
  8. نام consumer از hostname/pid؛ group از env.
- **تست:**
  - Unit با fake stream: موفق، malformed، invalid request، compute error، shutdown، heartbeat.
  - Integration با Redis واقعی: group creation، ACK، claim پس از crash، DLQ، duplicate delivery.
  - بررسی نبود write روی دیسک.
- **پذیرش:** یک job fixture از `forecast:jobs` تا `forecast:results` کامل شود؛ logها JSON و بدون secret.
- **خارج از محدوده:** retry/backoff خودکار (P1)، lock توزیع‌شده (P2).

#### T05 — image worker و وابستگی‌های سبک

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T04
- **هدف:** image قابل deploy بدون chart deps و بدون writable filesystem.
- **فایل‌ها:** `requirements-worker.txt`، `infra/docker/worker.Dockerfile`، `.dockerignore`
- **گام‌ها:**
  1. `requirements-worker.txt`: numpy، pandas، scikit-learn، requests، pydantic، redis. بدون fastapi/uvicorn/matplotlib/Pillow.
  2. Dockerfile چندمرحله‌ای با Python 3.12-slim، user غیر root، `PYTHONUNBUFFERED=1`، `PYTHONDONTWRITEBYTECODE=1`؛ در صورت نیاز `libgomp1` برای wheels علمی.
  3. `pip install -e . --no-deps` + نصب requirements-worker.
  4. healthcheck با `python -m signalo.saas.healthcheck`.
- **تست:** build؛ `docker run --read-only --tmpfs /tmp` و import worker؛ `pip list` بدون matplotlib/Pillow؛ اجرای یک job fixture در compose.
- **پذیرش:** image بالا می‌آید، job را کامل می‌کند، فایل نمی‌نویسد، healthcheck سبز.
- **خارج از محدوده:** اسکن image با Trivy/Snyk (P1).

---

### فاز ۱ — داده‌ی پایه (P0)

#### T10 — Postgres/Redis + env + Makefile

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T00
- **هدف:** data plane محلی و تستی بدون expose شدن.
- **فایل‌ها:** `infra/compose.yml`، `infra/.env.example`، `infra/postgres/init/01-test-db.sql`، `Makefile`، `scripts/gen-env.sh` (اختیاری)
- **گام‌ها:**
  1. سرویس `postgres:16-alpine` با volume، healthcheck، دیتابیس `signalo` و `signalo_test` (ساخت دومی با init SQL).
  2. سرویس `redis:7-alpine` با AOF، `maxmemory-policy noeviction`، password از env، healthcheck.
  3. شبکه `backend-net` و `frontend-net` طبق نقشه؛ هیچ port برای PG/Redis.
  4. `.env.example` با همه کلیدها و placeholder؛ `make env` کپی + تولید secret.
  5. Makefile حداقلی: `env`، `up-data`، `down`، `ps`، `logs`، `migrate`، `seed`، `test-*`، `backup`.
- **تست:** `docker compose config`؛ `up -d postgres redis` و healthy؛ `pg_isready`؛ `redis-cli ping` با/بدون password؛ restart و باقی‌ماندن volume.
- **پذیرش:** هیچ پورت خارجی برای PG/Redis؛ healthcheckها stable؛ env document شده.
- **داکیومنت:** شروع `docs/guides/SAAS_LOCAL_DEV_FA.md` با همین بخش.
- **خارج از محدوده:** PostgreSQL tuning، replica، Redis cluster.

---

### فاز ۲ — NestJS API (P0)

#### T20 — scaffold Nest + config + health + خطاها

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T10
- **هدف:** پایه API با config امن و error envelope یکسان.
- **فایل‌ها:** `apps/api/**`
- **گام‌ها:**
  1. scaffold با TypeScript strict، ESLint، Jest.
  2. `ConfigModule` + validate دستی env؛ در startup اگر secret کمتر از 32 byte بود fail کن.
  3. `PrismaModule` و `RedisModule` (ioredis) به‌صورت global.
  4. `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
  5. global exception filter با `api-error.schema.json`؛ request-id middleware؛ logging interceptor بدون body/secret.
  6. `/api/health` و `/api/health/ready` (DB+Redis)؛ helmet؛ CORS بسته؛ `trust proxy = 1` برای IP/کوکی پشت nginx.
- **تست:** unit config؛ e2e health/ready؛ unknown route؛ validation error shape؛ requestId header؛ fail-fast env.
- **پذیرش:** `npm run lint/test/test:e2e/build` سبز؛ startup بدون env نامعتبر ممکن نباشد.
- **خارج از محدوده:** Swagger (P1)، rate limit (P1).

#### T21 — schema، migration و seed پلن‌ها

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T20
- **هدف:** مدل داده MVP با constraintهای درست.
- **فایل‌ها:** `apps/api/prisma/schema.prisma`، `migrations/`، `seed.sql`
- **جداول:**
  - `users(id uuid pk, email text unique, password_hash, created_at, updated_at)`
  - `refresh_tokens(id uuid pk, user_id fk, token_hash unique, expires_at, revoked_at, created_at)`
  - `plans(id text pk, name, monthly_job_quota, daily_job_quota, max_candles, max_concurrent_jobs, allowed_analyses text[], allowed_methods text[], price_toman, currency, is_active, created_at)`
  - `subscriptions(id uuid pk, user_id fk, plan_id fk, status, current_period_start, current_period_end, created_at, updated_at)`
  - `jobs(id uuid pk, user_id fk, params_json jsonb, status, error_code, error_message, error_retryable bool, attempt, published_at, created_at, started_at, finished_at, updated_at)`
  - `forecast_results(job_id uuid pk fk on delete cascade, schema_version, result_json jsonb, created_at)`
  - `usage_ledger(id uuid pk, user_id fk, job_id uuid nullable unique fk on delete set null, candles, cost_units, period_start, created_at)`
- **گام‌ها:**
  1. enumهای status: job → `QUEUED|RUNNING|DONE|FAILED|EXPIRED`؛ subscription → `ACTIVE|PENDING|CANCELED|EXPIRED`؛ indexهای `(user_id, created_at desc)` و `(status, created_at)`.
  2. partial unique index برای یک subscription فعال per user (در migration با SQL خام).
  3. `seed.sql` idempotent با `INSERT ... ON CONFLICT DO UPDATE`: `free` با monthly=20، daily=5، max_candles=1000، max_concurrent=2؛ `pro` با monthly=500، daily=50، max_candles=5000، max_concurrent=5. از T70 قیمت‌ها تومانی‌اند (`price_toman`, `currency=IRT`) و `pro` از طریق زرین‌پال قابل خرید است.
  4. `cost_units=1` در MVP؛ مستند کن.
  5. `usage_ledger.job_id` nullable باشد تا retention بتواند job را حذف کند و ledger برای صورت‌حساب بماند.
- **تست:** migrate از DB خالی؛ seed دوبار → بدون duplicate؛ constraint یک subscription فعال؛ unique بودن `usage_ledger.job_id`؛ FKها.
- **پذیرش:** `prisma migrate deploy` و `prisma db execute --file prisma/seed.sql` تکرارپذیر؛ داده تست از داده prod جدا.
- **خارج از محدوده:** admin/RBAC، invoices، audit log.

#### T22 — احراز هویت JWT + refresh

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T21
- **هدف:** auth امن برای وب بدون localStorage.
- **فایل‌ها:** `modules/auth/**`، `modules/users/**`
- **گام‌ها:**
  1. register/login با Argon2id؛ email normalize و unique؛ password حداقل 8 کاراکتر.
  2. access token 15 دقیقه؛ refresh 30 روز، hash شده در DB، rotation؛ cookie `HttpOnly; Secure(prod); SameSite=Strict; Path=/api/auth`.
  3. `POST /api/auth/refresh`، `POST /api/auth/logout`، `GET /api/me`.
  4. global `JwtAuthGuard` + `@Public()` برای auth/health/plans؛ خطای یکسان برای email/رمز.
- **تست:**
  - Unit: hash/verify، token issue/verify.
  - E2E: register 201؛ duplicate 409؛ login غلط 401؛ refresh rotation؛ refresh کهنه 401؛ logout؛ access منقضی؛ `me`.
  - Security: پاسخ/لاگ بدون hash/token؛ cookie flags.
- **پذیرش:** auth کامل با cookie امن؛ هیچ token در localStorage سمت فرانت.
- **خارج از محدوده:** email verification، password reset، 2FA، SSO.

#### T23 — پلن‌ها و subscription

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T21، T22
- **هدف:** منبع واحد پلن فعال و سهمیه.
- **فایل‌ها:** `modules/plans/**`، `modules/subscriptions/**`
- **گام‌ها:**
  1. `GET /api/plans` عمومی.
  2. ثبت‌نام → subscription رایگان فعال.
  3. `GET /api/me` شامل پلن/دوره؛ `POST /api/subscriptions` فقط free را فعال می‌کند؛ paid → `501 PAYMENT_PROVIDER_NOT_CONFIGURED`.
  4. `BILLING_MODE=manual` فقط برای تست/دمو اجازه فعال‌سازی paid بدهد؛ در prod پیش‌فرض `disabled`.
  5. اگر subscription منقضی/ندارد، fallback به free با دوره جدید.
- **تست:** activation free؛ یک ACTIVE؛ paid 501؛ manual mode؛ expired fallback؛ plan fields.
- **پذیرش:** همه سرویس‌ها می‌توانند پلن فعال را resolve کنند.
- **خارج از محدوده:** درگاه پرداخت، invoice، webhook.

#### T24 — metering و quota

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T23
- **هدف:** جلوگیری از مصرف بیش از پلن بدون race.
- **فایل‌ها:** `modules/metering/**`
- **گام‌ها:**
  1. `assertQuota(tx, userId, request)`: قفل ردیف user، resolve پلن، validate `max_candles`/allowlist، شمارش daily/monthly/concurrent **قبل از insert job**.
  2. `recordUsage(tx, userId, jobId, request)`: insert `usage_ledger` با `cost_units=1`.
  3. هر دو در همان transactionِ ساخت job صدا زده می‌شوند؛ اگر هر شرطی fail شد کل transaction rollback.
  4. `GET /api/me/usage` با period start/end و used/limit؛ همه مرزهای روز/ماه UTC هستند.
  5. خطاهای `PLAN_LIMIT`، `QUOTA_EXCEEDED`، `CONCURRENCY_LIMIT`.
- **تست:** daily/monthly/concurrent؛ max candles؛ allowlist؛ race با `Promise.all` (مثلاً 10 درخواست، سقف 5)؛ rollback؛ ledger unique؛ job ناموفق/منقضی در پایان نهایی سهمیه را آزاد می‌کند و retry میانی رزرو را نگه می‌دارد.
- **پذیرش:** هیچ مسیری بدون ledger job نسازد؛ سقف‌ها قابل bypass نباشند؛ شکست نهایی سهمیه مصرف نکند.
- **خارج از محدوده:** billing واقعی، rollover سهمیه، API جداگانه refund.

#### T25 — API ساخت job + outbox

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T22، T24، T04
- **هدف:** ثبت durable job و publish قابل بازیابی.
- **فایل‌ها:** `modules/jobs/**`، `infra/redis/**`
- **گام‌ها:**
  1. DTO دقیق مطابق `ForecastRequest v1`؛ فیلد ناشناخته/`raw_csv`/`output_dir` رد شود.
  2. `POST /api/forecast` → transaction: `Metering.assertQuota` → insert job `QUEUED` → `Metering.recordUsage` → commit.
  3. بعد از commit، `XADD forecast:jobs` با `JobMessage v1` و `published_at` را set کن.
  4. اگر Redis خطا داد: log کن و همان `202` را برگردان؛ job با `published_at=NULL` می‌ماند.
  5. sweeper هر ۱۰ ثانیه jobهای unpublished قدیمی‌تر از ۵ ثانیه را publish کند.
  6. `GET /api/forecast/:jobId` با ownership و result؛ `GET /api/forecast?limit=20`؛ `pollAfterMs`.
- **تست:** 202 و DB/ledger؛ payload schema-valid؛ Redis down → unpublished؛ sweeper publish؛ ownership 404؛ list؛ validation؛ transaction rollback.
- **پذیرش:** job قبل از publish durable است؛ هیچ job orphan بی‌دلیل نماند.
- **خارج از محدوده:** idempotency header (P1)، cancel (P2).

#### T26 — consumer نتیجه + idempotency

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T25، T02
- **هدف:** نتیجه worker را مطمئن و idempotent در DB بنشان.
- **فایل‌ها:** `modules/jobs/result-consumer.service.ts`، `infra/redis/**`
- **گام‌ها:**
  1. group جدا `forecast-api`؛ read با `XREADGROUP` و block روی یک اتصال Redis جدا (blocking)؛ claim pending.
  2. validate با `ajv` + schema؛ نسخه ناشناخته/خراب → DLQ + ACK؛ اگر `jobId` قابل استخراج بود job را `FAILED` با `CONTRACT_ERROR` کن تا تا timeout منتظر نماند.
  3. `RUNNING`: فقط از `QUEUED` → `RUNNING` و `started_at`.
  4. `OK`: upsert `forecast_results`، job → `DONE`، `finished_at`.
  5. `ERROR`: job → `FAILED` با code/message و `error_retryable`؛ P1 از این فیلد برای retry استفاده می‌کند.
  6. terminal guard: اگر job قبلاً `DONE/FAILED/EXPIRED` است، نتیجه دیررس را ignore و ACK کن.
  7. ACK فقط بعد از commit موفق؛ خطای DB → ACK نکن.
- **تست integration:** RUNNING/OK/ERROR؛ duplicate OK؛ late result؛ malformed؛ wrong version؛ DB failure بدون ACK؛ claim بعد از restart؛ payload بزرگ.
- **پذیرش:** هیچ ACK قبل از commit؛ نتیجه تکراری داده را خراب نکند.
- **خارج از محدوده:** retry خودکار (P1).

#### T27 — sweeper timeout

- **اولویت:** P0 · **حجم:** S · **وابستگی:** T25، T26
- **هدف:** job گم‌شده/گیرکرده برای همیشه `QUEUED/RUNNING` نماند.
- **فایل‌ها:** `modules/jobs/jobs-sweeper.service.ts`
- **گام‌ها:**
  1. cron هر ۳۰ ثانیه؛ jobهای `QUEUED/RUNNING` قدیمی‌تر از `JOB_TIMEOUT_SECONDS` (پیش‌فرض 900) → `EXPIRED` با `JOB_TIMEOUT`.
  2. terminalها را دست نزن؛ operation idempotent.
  3. log با jobId و age.
- **تست:** fake clock/unit؛ job قدیمی → EXPIRED؛ job تازه دست‌نخورده؛ late result ignore.
- **پذیرش:** هیچ jobی بیش از timeout در حالت فعال نماند.
- **خارج از محدوده:** kill کردن process پایتون (پیش‌فرض: job در worker ادامه می‌دهد ولی نتیجه‌اش ignore می‌شود).

---

### فاز ۳ — Next.js (P0)

#### T40 — scaffold Next + API client + auth provider + layout

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T22
- **هدف:** پایه فرانت با auth در حافظه و RTL.
- **فایل‌ها:** `apps/web/**`
- **گام‌ها:**
  1. scaffold TypeScript strict + App Router + Tailwind + `src/`.
  2. `<html lang="fa" dir="rtl">`؛ متن‌ها در `src/lib/messages.ts`.
  3. `apiFetch` با timeout/AbortController، error envelope، refresh single-flight و retry یک‌باره.
  4. `AuthProvider` با access token در memory، bootstrap با refresh، login/register/logout.
  5. `RequireAuth` و layout داشبورد؛ nav و logout.
  6. `output: "standalone"`؛ ESLint/typecheck/Vitest/RTL.
  7. در dev، `rewrites` در Next برای `/api` به `http://localhost:3001` تا cookie و مسیر same-origin بماند؛ در production nginx همین کار را می‌کند.
- **تست:** refresh single-flight؛ bootstrap موفق/ناموفق؛ redirect؛ build/typecheck.
- **پذیرش:** token در localStorage نیست؛ صفحه لاگین RTL رندر می‌شود.
- **خارج از محدوده:** SSR محافظت‌شده، i18n، state library.

#### T41 — صفحات ورود/ثبت‌نام

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T40
- **هدف:** ورود/ثبت‌نام کامل با خطاهای واضح.
- **فایل‌ها:** `app/(auth)/login`، `register`، `components/auth/**`
- **گام‌ها:** فرم‌های کنترل‌شده، validation، loading، map خطای API، redirect به داشبورد، لینک بین دو صفحه، label/aria.
- **تست:** validation؛ submit موفق؛ 409/401؛ loading؛ دسترس‌پذیری پایه.
- **پذیرش:** ثبت‌نام/ورود واقعی کار کند؛ خطاها فارسی و غیرفنی.
- **خارج از محدوده:** فراموشی رمز، verify email.

#### T42 — داشبورد و مصرف

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T40، T25
- **هدف:** وضعیت پلن/مصرف و jobهای اخیر.
- **فایل‌ها:** `app/(dashboard)/page.tsx`، `components/dashboard/**`، `hooks/useJobPolling.ts`
- **گام‌ها:** fetch `/me/usage` و `/forecast?limit=20`؛ usage meter؛ status badge؛ empty/loading/error؛ polling فقط برای jobهای active؛ توقف روی terminal/unmount.
- **تست:** status mapping؛ usage meter؛ polling fake timers؛ عدم overlap؛ empty/error.
- **پذیرش:** داشبورد داده واقعی را نشان دهد و polling بی‌نهایت نداشته باشد.
- **خارج از محدوده:** realtime/WebSocket.

#### T43 — فرم پیش‌بینی

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T40، T25
- **هدف:** ساخت job با پارامترهای معتبر.
- **فایل‌ها:** `app/(dashboard)/forecast/new/page.tsx`، `components/forecast/ForecastForm.tsx`
- **گام‌ها:** market/symbol/timeframe/analysis/method/candles؛ نمایش `max_candles` پلن؛ validation؛ submit → `202` → redirect به `[jobId]`؛ پیام quota/plan limit؛ disable دوبار submit.
- **تست:** validation؛ سقف candles؛ submit موفق؛ خطای 429/422؛ double submit.
- **پذیرش:** فرم job معتبر می‌سازد و به صفحه نتیجه می‌رود.
- **خارج از محدوده:** futures/leverage.

#### T44 — صفحه نتیجه + چارت

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T43، T26
- **هدف:** نمایش نتیجه v1 و چارت از JSON.
- **فایل‌ها:** `app/(dashboard)/forecast/[jobId]/page.tsx`، `components/forecast/**`، `components/charts/PriceChart.tsx`
- **گام‌ها:**
  1. polling با backoff و timeout کلی؛ وضعیت‌های QUEUED/RUNNING/DONE/FAILED/EXPIRED.
  2. کارت‌های قیمت/سیگنال/ریسک/سطوح؛ جدول مدل‌ها؛ warnings.
  3. چارت `lightweight-charts` (نسخه stable را pin کن) با dynamic import `ssr:false`؛ candles + EMA12/26 + BB؛ price line برای entry/SL/TP؛ resize/dispose؛ empty/error.
  4. `<details>` برای JSON خام؛ دکمه retry برای خطای شبکه.
- **تست:** mapper چارت؛ result components؛ empty/error؛ polling timeout/stop؛ build.
- **پذیرش:** نتیجه v1 بدون خطا رندر شود؛ چارت SSR نشود؛ RTL/موبایل قابل استفاده.
- **خارج از محدوده:** RSI pane، drawing tools، مقایسه چند نماد.

#### T45 — صفحه پلن‌ها

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T40، T23
- **هدف:** نمایش پلن/سهمیه و فعال‌سازی free.
- **فایل‌ها:** `app/(dashboard)/plans/page.tsx`، `components/plans/**`
- **گام‌ها:** fetch plans/current/usage؛ highlight پلن فعال؛ دکمه free؛ paid disabled با «به‌زودی»؛ پیام موفق/خطا.
- **تست:** plan card؛ current highlight؛ activation free؛ paid disabled.
- **پذیرش:** کاربر می‌تواند free را فعال/تأیید کند؛ paid شفاف غیرفعال است.
- **خارج از محدوده:** checkout/payment.

#### T46 — gate کیفیت فرانت

- **اولویت:** P0 · **حجم:** S · **وابستگی:** T40–T45
- **هدف:** اطمینان از build/type/lint/test قبل از E2E.
- **فایل‌ها:** configها و تست‌ها
- **گام‌ها:** `lint`، `typecheck`، `test`، `build` را در `package.json` و Makefile نهایی کن؛ یک fixture از `contracts/v1/fixtures` را با `satisfies ForecastResult` در TS مصرف کن تا drift تایپ‌ها زود گیر کند؛ خطاهای console/dev را رفع کن؛ هیچ تست skip نماند.
- **تست:** همه دستورها سبز؛ build standalone خروجی بدهد.
- **پذیرش:** gate کامل فرانت سبز؛ bundle analyzer/visual regression لازم نیست.

---

### فاز ۴ — تحویل end-to-end (P0)

#### T50 — Dockerfileهای api/web + compose کامل

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T05، T20–T27، T40–T46
- **هدف:** کل stack با یک command بالا بیاید.
- **فایل‌ها:** `infra/docker/api.Dockerfile`، `web.Dockerfile`، `infra/compose.yml`، `.dockerignore`
- **گام‌ها:**
  1. API multi-stage: deps → build → runner غیر root؛ Prisma generate؛ Prisma CLI در image بماند؛ `contracts/v1` در image کپی شود؛ سرویس `migrate` جدا با `prisma migrate deploy && prisma db execute --file prisma/seed.sql` (seed idempotent).
  2. Web multi-stage با `output: standalone`؛ کپی `.next/static` و `public`؛ runner غیر root.
  3. سرویس‌های `api`، `web`، `worker`، `migrate`، healthcheck، restart policy، log rotation.
  4. شبکه‌ها: web فقط frontend؛ api هر دو؛ worker/PG/Redis فقط backend.
  5. worker `read_only: true` + `tmpfs /tmp`؛ هیچ secret در image/build arg.
- **تست:** `docker compose build`؛ `up --wait`؛ healthها؛ migrate؛ API/web از داخل شبکه؛ فقط nginx پورت دارد.
- **پذیرش:** stack کامل با compose بالا می‌آید؛ job از API به worker و برمی‌گردد.
- **خارج از محدوده:** K8s، registry، image signing.

#### T51 — nginx + SSL + routing

- **اولویت:** P0 · **حجم:** M · **وابستگی:** T50
- **هدف:** تنها ورودی بیرونی با TLS و مسیر درست.
- **فایل‌ها:** `infra/nginx/**`، `scripts/dev-certs.sh`
- **گام‌ها:**
  1. HTTP → HTTPS redirect؛ `/healthz` سبک.
  2. `/` → web:3000؛ `/api/` → api:3001.
  3. self-signed dev cert؛ مسیر cert واقعی برای prod؛ HSTS.
  4. headerهای امنیتی پایه، body limit 64k، timeout مناسب، websocket upgrade برای HMR/web؛ `X-Forwarded-For`/`X-Forwarded-Proto` درست.
  5. فقط 80/443 publish؛ API/worker هیچ port.
- **تست:** curl redirect/HTTPS؛ `/api/health`؛ `/healthz`؛ headerها؛ دسترسی مستقیم به api از host ممکن نباشد.
- **پذیرش:** مرورگر از nginx به web/api برسد؛ SSL local کار کند.
- **خارج از محدوده:** certbot automation و CSP سختگیرانه (P1).

#### T52 — E2E کامل با fixture mode

- **اولویت:** P0 · **حجم:** L · **وابستگی:** T50، T51
- **هدف:** یک سناریوی واقعی و deterministic از UI تا worker.
- **فایل‌ها:** `infra/compose.e2e.yml`، `apps/web/e2e/**`، `playwright.config.ts`
- **گام‌ها:**
  1. overlay تست: HTTP روی 8080 با یک server block/http config مخصوص E2E، DB تست، worker با `FORECAST_DATA_MODE=fixture` و `FORECAST_NEWS_MODE=off`.
  2. Playwright با `baseURL`، retries=1 در CI، trace on failure.
  3. تست‌ها: register → dashboard/usage؛ submit forecast → polling → DONE → chart/summary؛ unauthorized redirect.
  4. پاک‌سازی: compose project جدا و volume disposable.
- **تست:** `make test-e2e` از clean state؛ بدون شبکه خارجی؛ deterministic.
- **پذیرش:** E2E سبز و قابل تکرار؛ هیچ flake مزمن.
- **خارج از محدوده:** cross-browser matrix کامل؛ visual regression.

#### T53 — پذیرش MVP

- **اولویت:** P0 · **حجم:** S · **وابستگی:** T52
- **هدف:** قفل کردن MVP با شاهد قابل تکرار.
- **گام‌ها:**
  1. همه gateهای P0 را اجرا و خروجی را ثبت کن.
  2. چک‌لیست بخش ۱۰ را دستی اجرا کن.
  3. `docs/reports/SAAS_LAYER_REPORT_FA.md` را با نتایج، انحراف‌ها و محدودیت‌ها بنویس.
  4. `docs/README.md`، `docs/STRUCTURE.md` و `README.md` ریشه را به‌روز کن.
- **پذیرش:** همه P0ها Done؛ E2E سبز؛ داکیومنت‌ها همگام؛ هیچ ابهام باز بدون تصمیم ثبت‌شده نماند.
- **خارج از محدوده:** production launch (P1).

---

### فاز ۵ — آماده‌سازی انتشار (P1)

#### T60 — API Key

- **وابستگی:** T22
- **کار:** جدول `api_keys` با migration جدید؛ create/list/revoke؛ نمایش یک‌باره secret؛ hash SHA-256 + prefix؛ guard ترکیبی JWT/API Key.
- **تست:** secret فقط یک‌بار؛ key revoke؛ key کاربر دیگر؛ rate limit per key (T61)؛ عدم log secret.
- **پذیرش:** مصرف‌کننده خارجی با `X-API-Key` کار کند.

#### T61 — Rate limit

- **وابستگی:** T20، T22
- **کار:** `@nestjs/throttler` با storage Redis؛ سقف جدا برای login/register/forecast؛ headerهای استاندارد؛ خطای 429.
- **تست:** burst؛ per-user/per-IP؛ Redis down (fail-open یا fail-closed تصمیم مستند)؛ عدم تأثیر روی health.
- **پذیرش:** brute-force و abuse پایه محدود شود.

#### T62 — Retry/backoff + DLQ replay + retention

- **وابستگی:** T26، T27
- **کار:** migration اضافه‌کردن `next_attempt_at` به `jobs`؛ retry قابل تنظیم برای `retryable=true` با backoff (بدون BullMQ؛ scheduler Nest)؛ job را `QUEUED` کن، `attempt` را زیاد کن و دوباره publish کن؛ سقف `MAX_ATTEMPTS`؛ DLQ replay script در `apps/api/scripts/requeue-dlq.ts`؛ trim ایمن streamها بعد از ACK.
- **تست:** retry موفق؛ رسیدن به سقف؛ backoff؛ DLQ؛ replay idempotent؛ trim پیام‌های pending را نشکند.
- **پذیرش:** خطای گذرا خودکار جبران شود؛ DLQ قابل بررسی/بازگردانی باشد.

#### T63 — Backup/restore + operations guide

- **وابستگی:** T50
- **کار:** `scripts/db-backup.sh` با `docker compose exec -T postgres pg_dump -Fc`؛ restore در محیط تست؛ runbook کامل `SAAS_OPERATIONS_FA.md`؛ cron پیشنهادی host.
- **تست:** backup → restore → داده job/usage سالم؛ حجم/مدت ثبت؛ اجرای restore روی DB خالی.
- **پذیرش:** بازیابی مستند و تست‌شده باشد.

#### T64 — Retention و نگهداری DB

- **وابستگی:** T21، T25
- **کار:** حذف دوره‌ای `forecast_results` و `jobs` قدیمی (مثلاً ۳۰ روز)؛ `usage_ledger` با `job_id=NULL` حفظ می‌شود (`ON DELETE SET NULL`)؛ indexهای queryهای داشبورد؛ `EXPLAIN` نمونه.
- **تست:** پاک‌سازی فقط قدیمی‌ها؛ usage حفظ شود؛ query list سریع بماند؛ حذف job باعث خطای FK نشود.
- **پذیرش:** رشد DB کنترل شود.

#### T65 — Security review

- **وابستگی:** T22–T27، T50، T51
- **کار:** چک‌لیست IDOR، validation، CSRF/CORS، cookie، headerها، secrets، image non-root/read-only، dependency audit، log redaction، rate limit.
- **تست:** unauthorized/foreign job؛ token expired/revoked؛ body بزرگ؛ headerهای امنیتی؛ `npm audit --omit=dev` و `pip-audit` (اختیاری).
- **پذیرش:** هیچ یافته Critical/High باز نماند.

#### T66 — CI pipeline

- **وابستگی:** T00–T52
- **وضعیت:** CI green on GitHub (۲۰۲۶-۱۱-۱۷) — اولین run کامل `44054436976` با موفقیت تمام شد؛ فقط branch protection روی `main` باقی مانده است. جزئیات: [`../guides/SAAS_CI_FA.md`](../guides/SAAS_CI_FA.md).
- **کار:** GitHub Actions (اگر مخزن GitHub است) با jobهای python/api/web/e2e؛ serviceهای Postgres/Redis؛ cache؛ اجرای gateها؛ artifact trace در شکست.
- **تست:** pipeline روی PR؛ شکست عمدی تست → red.
- **پذیرش:** merge بدون CI سبز ممکن نباشد (branch protection).

#### T67 — OpenAPI docs

- **وابستگی:** T20–T27
- **وضعیت:** DONE (۲۰۲۶-۱۱-۱۷) — OpenAPI فقط با `ENABLE_SWAGGER=true` فعال می‌شود و drift با contract v1 در تست e2e پوشش داده شده است. راهنما: [`../guides/SAAS_API_FA.md`](../guides/SAAS_API_FA.md).
- **کار:** `@nestjs/swagger` فقط با `ENABLE_SWAGGER=true`؛ مثال auth/forecast/error؛ لینک از docs؛ عدم expose در prod پیش‌فرض.
- **تست:** spec تولید شود؛ schemaها با contracts هم‌خوان؛ endpointهای محافظت‌شده مشخص باشند.
- **پذیرش:** مصرف‌کننده API بدون خواندن کد بتواند استفاده کند.

---

### فاز ۶ — بعد از MVP (P2)

| ID | تسک | شرط شروع | یادداشت |
|---|---|---|---|
| **T70** | درگاه پرداخت + webhook + invoice | قیمت‌گذاری تأیید و مشتری واقعی | `PaymentProvider` interface؛ idempotent webhook؛ بدون invoice پیچیده در گام اول |
| **T71** | SSE/WebSocket پیشرفت job | polling ناکافی یا شکایت واقعی | ابتدا SSE ساده؛ auth با توکن کوتاه |
| **T72** | autoscaling worker + queue-depth metric | wait time صف از هدف بیشتر شد | compose scale دستی تا قبل از آن کافی است |
| **T73** | حذف سراسری chart/file legacy + matplotlib/Pillow | inventory ثابت کند هیچ مصرف‌کننده‌ای ندارد | `technicalview`، `candlepattern`، `scalp`، `fast_signal_finder`، `personal_full_run` باید migrate شوند |
| **T74** | cache/dedupe نتیجه forecast | نرخ job تکراری قابل توجه | کلید: hash پارامترها + TTL + invalidation |
| **T75** | observability/admin (Prometheus/Grafana/Sentry) | incident بدون داده کافی | اول structured log + XINFO؛ ابزار سنگین فقط با نیاز |

**T70 — پیاده‌سازی‌شده:** `PaymentProvider` و `ZarinpalPaymentProvider` در `apps/api/src/modules/payments`، checkout و callback/verify سمت سرور، جدول `payments`، idempotency callback و رسید ساده. زرین‌پال webhook ندارد؛ callback تأییدشده معادل idempotent webhook است. قیمت‌ها به تومان شدند (`price_toman`، `pro=190000`، `currency=IRT`) و UI پلن‌ها checkout را شروع می‌کند.

**T80 — پیاده‌سازی‌شده (استراتژی + چارت):** `config/strategy_catalog.json` منبع واحد ۱۵ استراتژی است؛ `GET /api/strategies` و فیلد اختیاری `strategy` در `POST /api/forecast` اضافه شد. `src/signalo/strategy_core.py` استراتژی‌ها را pure و بدون فایل اجرا می‌کند و `strategy_result_builder.py` بلوک‌های اختیاری `strategy`/`chart` را در `forecast.v1` می‌سازد. چارت وب چندپنلی (volume/RSI/MACD) و overlayهای zone/segment/marker/fibonacci/orderBlock را رندر می‌کند. مدل‌های حذف‌شدهٔ legacy با preset/alias واقعی برگشتند و `fasttest_final` مسیر رجیستری اصلاح شد. راهنما: [`../guides/STRATEGY_CHARTS_FA.md`](../guides/STRATEGY_CHARTS_FA.md).

---

## ۹. ترتیب اجرا و مسیر بحرانی

```text
T00 → T01 → T02 → T03 → T04 → T05
T00 → T10 → T20 → T21 → T22 → T23 → T24 → T25 → T26 → T27
T22 → T40 → T41 → T42 → T43 → T44 → T45 → T46
T05 + T27 + T46 → T50 → T51 → T52 → T53
T53 → P1 (T60…T67)
```

- **دو مسیر موازی و یک join:**
  - مسیر قرارداد/worker: T00 → T01 → T02 → T03 → T04 → T05.
  - مسیر پلتفرم/API: T00 → T10 → T20 → T21 → T22 → T24 → T25 → T26 → T27.
  - مسیر وب: T22 → T40 → T41 → T43 → T44 → T46.
  - join: `T05 + T27 + T46` → T50 → T51 → T52 → T53.
- **مسیر بحرانی تقریبی:** T00 → T10 → T20 → T21 → T22 → T24 → T25 → T26 → T27 → T40 → T44 → T50 → T51 → T52 → T53 (T27 و T44 به‌صورت موازی به T50 می‌رسند).
- **موازی‌سازی مجاز:**
  - T10 می‌تواند هم‌زمان با T01–T04 اجرا شود.
  - T05 بعد از T04 و مستقل از Nest.
  - T20 بعد از T10؛ T21 بعد از T20.
  - T23 بعد از T21/T22؛ T24 بعد از T23.
  - T40 بعد از T22؛ T41/T42/T45 بعد از T40؛ T43/T44 بعد از T25/T26.
  - T51 بعد از T50؛ T52 بعد از T51.
- **ممنوع:** شروع P1 قبل از T53؛ شروع P2 قبل از شاهد.

## ۱۰. چک‌لیست پذیرش MVP

- [ ] فقط nginx پورت 80/443 دارد؛ Postgres/Redis/api/worker هیچ published port ندارند.
- [ ] worker با filesystem read-only اجرا می‌شود و هیچ فایل/PNG نمی‌سازد.
- [ ] ثبت‌نام/ورود/refresh/logout کار می‌کند؛ token در localStorage نیست.
- [ ] کاربر free به‌صورت خودکار subscription فعال دارد.
- [ ] `POST /api/forecast` سهمیه daily/monthly/concurrent/max_candles را enforce می‌کند.
- [ ] job در DB قبل از publish ثبت می‌شود؛ Redis down باعث گم‌شدن job نمی‌شود.
- [ ] worker `RUNNING` و سپس `OK/ERROR` را می‌نویسد؛ ACK درست است.
- [ ] نتیجه تکراری/دیررس داده را خراب نمی‌کند؛ job timeout می‌شود.
- [ ] کاربر دیگر نمی‌تواند job دیگری را ببیند (404).
- [ ] UI نتیجه، مدل‌ها، ریسک، سطوح و چارت را از JSON v1 نشان می‌دهد.
- [ ] چارت SSR نمی‌شود و روی resize/dispose درست است.
- [ ] usage بعد از job افزایش می‌یابد و در داشبورد دیده می‌شود.
- [ ] quota/plan limit پیام واضح می‌دهد.
- [ ] malformed job → DLQ + ACK؛ schema drift → DLQ.
- [ ] worker restart → pending claim و ادامه کار.
- [ ] logها JSON، دارای jobId/requestId و بدون secret.
- [ ] `pytest -q`، `pytest src/signalo/strategies -q`، `pytest tests/saas`، API/Web gates و E2E سبزند.
- [ ] docs/README/STRUCTURE/گزارش نهایی به‌روزند.

## ۱۱. ریسک‌ها و تله‌ها

| ریسک | اثر | کاهش |
|---|---|---|
| حذف زودهنگام matplotlib/Pillow | شکستن ۲۱۶ تست strategy و ماژول‌های chart | worker slim requirements؛ حذف سراسری فقط T73 با inventory |
| side effectهای `run_prediction` | worker فایل بنویسد یا CLI بشکند | `forecast_core` pure + wrapper legacy؛ تست no-file |
| داده شبکه کند/قطعی | job طولانی/FAILED | timeout منبع، `DATA_UNAVAILABLE`/`UPSTREAM_TIMEOUT`، fixture mode در تست |
| news sequential با timeout 12s | تأخیر زیاد | timeout قابل تنظیم، حالت off/neutral، عدم بهینه‌سازی زودهنگام core |
| payload بزرگ stream | مصرف حافظه/کندی consumer | series limit 300، حذف features، سقف 512 KiB، `RESULT_TOO_LARGE` |
| race سهمیه | استفاده بیش از پلن | transaction + قفل user + تست `Promise.all` |
| duplicate/late result | داده ناسازگار | upsert، terminal guard، ACK بعد از commit |
| worker crash قبل از ACK | پیام pending | `XAUTOCLAIM` + تست restart |
| timeout نتواند process را kill کند | compute ادامه دارد | سقف candles، sweeper + ignore late result؛ restart container در incident |
| outbox gap | job بدون publish | `published_at` + sweeper + idempotent worker |
| token در localStorage | XSS | access در memory؛ refresh httpOnly؛ rotation |
| secret در image/log | نشت | env-only، redaction، non-root، `.dockerignore` |
| migration در prod | downtime/داده خراب | سرویس migrate جدا، backup قبل، forward-fix |
| single API instance | scheduler/کش ناسازگار در scale | مستندسازی؛ scale API → BullMQ/leader election (P2) |
| ناسازگاری schema | consumer crash | contract tests + version + DLQ |
| NaN/Infinity در JSON | parse error در JS | `allow_inf_nan=False` + sanitizer + تست |
| چارت SSR | crash build | dynamic import `ssr:false` + تست build |
| polling overlap | بار اضافه/race | single in-flight + backoff + abort |
| E2E flaky | اعتماد از دست می‌رود | fixture mode، بدون شبکه، DB جدا، retry=1 در CI |
| paid plan بدون پرداخت | سوءاستفاده | پیش‌فرض 501؛ manual mode فقط تست |

## ۱۲. جمع‌بندی ضد over-engineering

در MVP عمداً این‌ها را نمی‌سازیم:

- صف دوم/BullMQ بدون task داخلی
- cache توزیع‌شده بدون نیاز اندازه‌گیری‌شده
- WebSocket/SSE وقتی polling کافی است
- درگاه پرداخت وقتی pricing/مشتری نهایی نشده
- Kubernetes/autoscaling وقتی یک worker کافی است
- observability stack سنگین وقتی JSON log + `XINFO` کافی است
- shared package/codegen وقتی دو app و شش schema داریم
- حذف بزرگ legacy وقتی worker می‌تواند ایزوله باشد
- داک/ADR برای هر تغییر کوچک
- coverage عددی، snapshot کل UI، chaos/load test زودهنگام

هر مورد P2 فقط با یکی از این شاهدها شروع می‌شود: شکایت کاربر، incident واقعی، عدد صف/تأخیر، نیاز درآمدی، یا بدهی فنی مستند.

## ADM — پنل ادمین و پروفایل کاربر (پس از MVP)

این بخش پس از تحویل MVP اضافه شد و جای «admin/RBAC خارج از محدوده» را در فاز جدید می‌گیرد.

| ID | کار | وضعیت |
|---|---|---|
| ADM-01 | نقش `USER/ADMIN`، `RolesGuard` با DB lookup، `@JwtOnly` برای `/admin` | انجام شد |
| ADM-02 | فیلدهای پروفایل، `AuthToken`، session family، `disabledAt`/`deletionRequestedAt` | انجام شد |
| ADM-03 | CLI `admin:grant`، `admin:revoke`، `admin:list` و bootstrap اولین ادمین | انجام شد |
| ADM-04 | API کاربران/اشتراک/پرداخت/پلن/job/audit ادمین + UI | انجام شد |
| ADM-05 | audit append-only و صفحه‌ی تاریخچه | انجام شد |
| ADM-06 | پروفایل کاربر، تاریخچه اشتراک/پرداخت، تمدید ۳۰ روزه | انجام شد |
| ADM-07 | ایمیل verification/تغییر ایمیل/reset رمز، نشست‌ها، API key UI، درخواست حذف | انجام شد |
| ADM-08 | 2FA ادمین، hard delete/anonymize خودکار، RBAC چندنقشی (Finance/Support)، impersonation | آینده |

نکته: `seed.sql` از `ON CONFLICT DO NOTHING` استفاده می‌کند؛ DB منبع حقیقت پلن‌ها است. برای جزئیات به `docs/guides/SAAS_ADMIN_FA.md` و `docs/guides/SAAS_PROFILE_FA.md` مراجعه کنید.
