# راهنمای سیستم مدیریت مالی و تحلیل بازار ترکیبی

## اجرای مدیریت مالی

برای اجرای تعاملی:

```bash
python3 fasttest_managment.py
```

برای اجرای سریع بدون توقف برای ورودی:

```bash
python3 testmanagment.py --non-interactive --budget 500000000 --currency IRR --risk medium --output-dir results
```

## اجرای pipeline ترکیبی

این runner ابتدا profile مالی، هزینه‌ها، بدهی، emergency reserve، سرمایهٔ قابل سرمایه‌گذاری و risk را محاسبه می‌کند؛ سپس تحلیل بازار/دارایی را از `fasttest_final2.py` می‌گیرد و هر دو خروجی را در یک گزارش ادغام می‌کند.

```bash
python3 fasttest_combined.py
```

اجرای نمونهٔ سریع:

```bash
python3 fasttest_combined.py --non-interactive --output-dir results
```

گزارش ترکیبی در `results/FINAL_COMBINED_REPORT.json` ذخیره می‌شود و گزارش‌های جداگانه در `financial_report.json`، `market_report.json` و `audit_log.json` قرار می‌گیرند.

## API

```bash
uvicorn fastapi_managment:app --reload
uvicorn fastapi_combined:app --reload
```

Endpointهای اصلی به‌ترتیب `POST /management/analyze` و `POST /combined/analyze` هستند. هر دو برنامهٔ FastAPI، Swagger، OpenAPI، Pydantic validation و health check دارند.

## سیاست داده و ریسک

داده‌های زنده، اخبار، نرخ ارز، طلا و macro در صورت نبود provider یا credential با مقدار `UNKNOWN` ثبت می‌شوند؛ سیستم دادهٔ ساختگی تولید نمی‌کند. allocation پیش از تکمیل emergency reserve و بررسی بدهی پرهزینه محدود می‌شود. خروجی research و planning است و سود یا target تضمین‌شده ارائه نمی‌کند.
