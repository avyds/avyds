# قراردادهای wire سیگنالو — v1

## هدف و مالکیت

`contracts/` تنها منبع حقیقت برای قرارداد بین NestJS، Python worker و Next.js است. هیچ schema یا تعریف فیلد قراردادی نباید در `apps/`، `src/` یا جای دیگری کپی شود؛ مصرف‌کننده‌ها باید به همین فایل‌ها ارجاع دهند.

مالکیت قرارداد مشترک است: هر تغییر باید توسط مالک API، worker و فرانت بررسی و تأیید شود. schemaها با **JSON Schema Draft 2020-12** و نام‌گذاری **camelCase** نوشته می‌شوند. قرارداد v1 در MVP فریز است.

## فهرست schemaها

| فایل | مسئولیت |
|---|---|
| [`v1/forecast-request.schema.json`](v1/forecast-request.schema.json) | ورودی پیش‌بینی؛ اعتبارسنجی اولیه در API و انتقال بدون تغییر به worker |
| [`v1/job-message.schema.json`](v1/job-message.schema.json) | پیام `forecast:jobs` از NestJS به Python worker |
| [`v1/result-envelope.schema.json`](v1/result-envelope.schema.json) | پیام `forecast:results` از worker به NestJS؛ وضعیت `RUNNING`/`OK`/`ERROR` |
| [`v1/forecast-result.schema.json`](v1/forecast-result.schema.json) | نتیجه نهایی ذخیره‌شده در Postgres و مصرف‌شده توسط فرانت |
| [`v1/api-error.schema.json`](v1/api-error.schema.json) | شکل یکسان خطای HTTP API |
| [`v1/dlq-entry.schema.json`](v1/dlq-entry.schema.json) | شکل داخلی DLQ برای replay و عملیات؛ هرگز در API عمومی نمایش داده نمی‌شود |

Fixtureهای معتبر در [`v1/fixtures/`](v1/fixtures/) و fixtureهای نامعتبر در [`v1/invalid/`](v1/invalid/) قرار دارند.

## قواعد مشترک

- همه objectهای قراردادی `additionalProperties: false` دارند. دو استثنای عمدی وجود دارد: `api-error.error.details` برای جزئیات وابسته به کد خطا و `dlq-entry.originalPayload` برای نگهداری payload اصلی خراب. این دو محل داده آزاد هستند و نباید برای انتقال فیلدهای قراردادی جدید استفاده شوند.
- timestampهای متادیتا با `format: date-time` و ISO-8601 UTC (نمونه: `2026-11-12T12:00:00Z`) هستند.
- timestampهای سری‌ها integer و Unix seconds هستند.
- `NaN` و `Infinity` در قرارداد مجاز نیستند؛ validator با `parse_constant` آن‌ها را رد می‌کند.
- سقف **512 KiB** برای JSON نتیجه در worker و consumer اعمال می‌شود، نه در JSON Schema.
- در `ForecastRequest` فیلدهای `raw_csv`، `output_dir`، `futures` و `leverage` ممنوع‌اند. علاوه بر این، هر فیلد ناشناخته دیگری نیز به‌دلیل `additionalProperties: false` رد می‌شود.
- `schemaVersion` هر پیام/نتیجه ثابت و صریح است (`job.v1`، `result.v1`، `forecast.v1`، `dlq.v1`).
- فیلد اختیاری `strategy` در `ForecastRequest` و بلوک‌های اختیاری `strategy`/`chart`/`llm` در `ForecastResult` افزوده شده‌اند؛ کلاینت‌های قدیمی که این فیلدها را نمی‌فرستند/نمی‌خوانند بدون تغییر کار می‌کنند. `12h` نیز به‌عنوان timeframe پشتیبانی‌شده (برای Alireza) اضافه شده است. فیلد `includeLlm` در `ForecastRequest` (پیش‌فرض `false`) بلوک مشاوره‌ای `llm` را فعال می‌کند؛ اعداد سیگنال/تارگت هرگز از LLM نمی‌آیند.
- مقادیر `default` موجود در schema فقط annotation هستند؛ اعمال آن‌ها (مثل `session`) مسئولیت مصرف‌کننده است.

## سیاست نسخه‌دهی

- **تغییر سازگار:** فقط افزودن فیلد optional جدید. نسخه عوض نمی‌شود و مصرف‌کننده‌های قدیمی باید همچنان کار کنند.
- **تغییر ناسازگار:** حذف فیلد، تغییر نام، تغییر type، یا افزودن enum value. در این حالت باید `contracts/v2/` ساخته شود و دوره پشتیبانی هم‌زمان تعریف شود. در MVP فقط v1 پشتیبانی می‌شود. استثنای مستند T80: `12h` برای هم‌راستایی با مدل‌های Alireza به enum timeframeها اضافه شد؛ کلاینت‌های فعلی این مقدار را فقط وقتی دریافت می‌کنند که خودشان آن را درخواست کرده باشند.
- NestJS هنگام consume، `schemaVersion` را validate می‌کند؛ نسخه ناشناخته باید به DLQ برود و پیام ACK شود.
- `ForecastResult` ذخیره‌شده در Postgres نسخه خود را داخل `result_json.schemaVersion` نگه می‌دارد.
- `dlq-entry v1` فقط شکل داخلی DLQ است و بخشی از قرارداد عمومی API نیست.

## اعتبارسنجی

از ریشه مخزن اجرا کنید:

```bash
python3 scripts/validate_contracts.py
```

validator این کارها را انجام می‌دهد:

- همه schemaها را با `Draft202012Validator.check_schema` بررسی می‌کند.
- `$ref`های نسبی را فقط از پوشه محلی `contracts/v1/` resolve می‌کند و هیچ درخواست شبکه‌ای نمی‌فرستد.
- fixtureهای معتبر را validate می‌کند و باید pass شوند.
- fixtureهای نامعتبر را validate می‌کند و باید fail شوند؛ خطای parse (مثل `NaN`) نیز به‌عنوان rejection قابل قبول است.
- در صورت پذیرفته‌شدن یک fixture نامعتبر، با exit code غیرصفر خارج می‌شود.

## روند تغییر قرارداد

1. schema مربوطه در `contracts/v1/` را تغییر دهید.
2. fixture معتبر و در صورت نیاز fixture نامعتبر متناظر را اضافه یا به‌روز کنید.
3. `python3 scripts/validate_contracts.py` را اجرا کنید و خروجی سبز بگیرید.
4. مصرف‌کننده‌ها (NestJS، Python worker، Next.js) و تست‌هایشان را در همان تغییر به‌روز کنید.
5. تغییر را در PR کوچک با خروجی validator ثبت کنید؛ برای تغییر ناسازگار، مسیر v2 را طبق سیاست نسخه‌دهی طی کنید.

هیچ schema‌ای در `apps/` کپی نمی‌شود و در MVP هیچ codegen TypeScript/Python از schema انجام نمی‌شود. مصرف‌کننده‌ها باید مستقیماً به فایل‌های همین پوشه ارجاع دهند.

## ساختار پوشه

```text
contracts/
├── README.md
└── v1/
    ├── api-error.schema.json
    ├── dlq-entry.schema.json
    ├── forecast-request.schema.json
    ├── forecast-result.schema.json
    ├── job-message.schema.json
    ├── result-envelope.schema.json
    ├── fixtures/
    └── invalid/
```
