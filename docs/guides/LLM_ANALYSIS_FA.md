# مشاور هوشمند (تحلیل روایی، مشاوره‌ای، Opt-in)

در رابط کاربری این بخش با نام **«مشاور هوشمند»** و زیرعنوان «خوانش روایی داده‌های همین تحلیل»
نمایش داده می‌شود؛ نام فنی/قراردادی آن `llm` است ولی در UI عبارت «LLM» دیده نمی‌شود.

این بلوک **جدا و مشاوره‌ای** کنار تحلیل‌های فعلی (`technical/fundamental/candle/indicator`) است و
هیچ‌وقت `target_price`، `signal`، `stop_loss` یا `risk` را تغییر نمی‌دهد.

## فعال‌سازی

```bash
LLM_ENABLED=true
LLM_BASE_URL=https://api.openai.com/v1   # سازگار با OpenAI؛ هر ارائه‌دهنده سازگار
LLM_API_KEY=...                          # فقط در worker؛ هرگز به API/وب/ریپو ندهید
LLM_MODEL=gpt-4o-mini
LLM_TIMEOUT_SECONDS=60                   # مدل‌های self-hosted می‌توانند ۲۰-۶۰ ثانیه طول بکشند
LLM_MAX_TOKENS=600
```

* پیش‌فرض خاموش است. فقط وقتی کاربر `includeLlm=true` بفرستد (یا `--include-llm` / `--analysis ...,llm`)
  و env کامل باشد، تماس گرفته می‌شود.
* در غیر این صورت بلوک `llm` با `status=disabled` برمی‌گردد و هشدار `LLM_UNAVAILABLE` ثبت می‌شود.
* تایم‌اوت پیش‌فرض `60` ثانیه است؛ اگر مدل شما کندتر است این مقدار را بالا ببرید وگرنه نتیجه
  `status=offline` می‌شود (سیگنال عددی همچنان سالم است).

## تست سریع (بدون اجرای کل پایپ‌لاین)

```bash
# از ریشه‌ی repo؛ کلید فقط از env خوانده می‌شود و چاپ نمی‌شود
LLM_ENABLED=true LLM_BASE_URL=... LLM_API_KEY=... LLM_MODEL=... \
  python3 scripts/llm_smoke.py

# با داده‌ی واقعی:
python3 scripts/llm_smoke.py --raw-csv data/samples/crypto_data.csv --candles 300
```

خروجی `status=ok` یعنی مسیر کامل (کانتکست → فراخوانی → اعتبارسنجی) سالم است؛
exit code صفر همین را تضمین می‌کند.

## ضد توهم

* دما همیشه `0`، `response_format=json_object`، پرامپت نسخه‌دار `llm-prompt-v1`.
* زمینه فقط اعداد محاسبه‌شده است: OHLC tail (۱۲ کندل)، اسنپ‌شات اندیکاتور، امتیاز خبر،
  خلاصه‌ی مدل‌های accepted.
* خروجی JSON سخت‌گیرانه با Pydantic اعتبارسنجی می‌شود؛ پاسخ غیر JSON یا خالی →
  `status=invalid` و نادیده گرفته می‌شود.
* محافظ سطح معاملاتی: اگر مدل در خلاصه/دلایل/ریسک‌ها عددی کنار «هدف/ورود/حد ضرر/استاپ»
  بسازد، کل بلوک رد می‌شود (`status=invalid`) چون این اعداد فقط باید از موتور عددی بیایند.
* پرامپت صراحتاً ساخت قیمت/تارگت/حد ضرر را ممنوع می‌کند و پاسخ را کوتاه نگه می‌دارد
  (خلاصه ≤۴۰۰ کاراکتر، حداکثر ۳ دلیل و ۳ ریسک) تا هم دقیق‌تر باشد هم سریع‌تر.
* `input_hash` (sha256 زمینه) + `latency_ms` + `model` برای ردیابی ثبت می‌شود.

## قرارداد

* درخواست: `includeLlm?: boolean` (اختیاری، پیش‌فرض `false`).
* نتیجه: `llm?: {status, direction, confidencePct, summaryFa, reasons[≤۵], risks[≤۵], model, promptVersion, inputHash, latencyMs}`.
* هشدار: `LLM_UNAVAILABLE` وقتی `status != ok`.

## مثال

```bash
python -m signalo.runners.testfinal --raw-csv data/samples/crypto_data.csv --candles 500 --include-llm
curl -X POST /api/forecast -d '{"market":"crypto","symbol":"BTCUSDT","timeframe":"4h","analysis":["technical"],"method":["ml"],"candles":500,"includeLlm":true}'
```
