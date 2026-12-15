# راهنمای اجرای `fasttest_final2.py`

برای اجرای تعاملی:

```bash
cd financial_forecast_v2_fixed
python3 fasttest_final2.py
```

برنامه به‌ترتیب بازار، نام کوین/سهم، تایم‌فریم، تعداد کندل، تمرکز تحلیلی، جلسهٔ زمانی و مسیر خروجی را می‌پرسد. تمرکز تحلیلی می‌تواند شامل `technical`، `fundamental`، `candle_pattern` و `indicator` باشد و با comma جدا شود.

برای اجرای غیرتعاملی:

```bash
python3 fasttest_final2.py --non-interactive \
  --market crypto --symbol BTCUSDT --timeframe 1h --candles 1000 \
  --focus technical,fundamental,candle_pattern,indicator
```

در تایم‌فریم‌های کمتر از ۴ ساعت، prior weight بخش fundamental عمداً صفر است. وزن technical و candle pattern از indicator بیشتر است. وزن مدل‌ها پس از pass شدن با direction accuracy و وزن strategyها با مربع win rate نرمال می‌شود. هیچ مدل یا strategy ردشده وارد ensemble نمی‌شود.

خروجی اصلی در `fasttest_final2_output/fasttest_final2_result.json` ذخیره می‌شود. این خروجی شامل مدل‌های اجراشده، accepted models، strategyها، وزن خام و نهایی، prediction برآیند، probability، uncertainty، validation و warningها است.

در صورت خطای provider، فقط `crypto_data.csv` موجود به‌عنوان fallback محلی استفاده می‌شود؛ دادهٔ مصنوعی برای prediction ساخته نمی‌شود. خروجی backtest و ensemble صرفاً شواهد تاریخی/تحلیلی است و تضمین سود آینده نیست.
