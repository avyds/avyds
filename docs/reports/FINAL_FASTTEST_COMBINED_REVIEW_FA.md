# گزارش بازبینی و ارتقای FastTest

## تغییرات اصلی

`fasttest_combined.py` اکنون یک pipeline مرحله‌ای دارد: دریافت ورودی، تحلیل پروفایل مالی، محاسبهٔ هزینه و بدهی، تکمیل صندوق اضطراری، سرمایهٔ قابل سرمایه‌گذاری، انتخاب بازار، ساخت shortlist، اجرای مدل‌ها، اجرای strategyها، محاسبهٔ target/stop-loss/leverage و تولید گزارش نهایی.

برای بازارهای crypto، forex و stocks بین 3 تا 7 دارایی پیشنهاد می‌شود. در اجرای نمونه، پنج دارایی پیشنهاد و هر پنج مورد روی timeframe انتخاب‌شده توسط کد اجرا شدند. برای هر دارایی مبلغ تخصیص، درصد از سرمایهٔ قابل سرمایه‌گذاری، decision، stop-loss، سه target، ATR، risk budget و leverage cap گزارش می‌شود.

## مدل ریسک

Stop-loss بر مبنای ATR و risk profile محاسبه می‌شود. targetها محدودهٔ سناریویی هستند و leverage با سقف وابسته به risk profile محدود می‌شود. اگر capital صفر باشد، leverage عملاً 1x گزارش می‌شود. این اعداد دستور معامله یا تضمین نتیجه نیستند و در گزارش JSON با warning ثبت می‌شوند.

## خروجی‌ها

`FINAL_COMBINED_REPORT.json` شامل `financial_management`، `market_analysis`، `asset_reports`، `pipeline_steps`، مبلغ و درصد allocation، strategyها، مدل‌های پذیرفته‌شده، target، stop-loss و leverage است. گزارش ترمینال به‌صورت خلاصه و مرحله‌بندی‌شده چاپ می‌شود و JSON خام تنها خروجی ترمینال نیست.

## کنترل کیفیت

| کنترل | نتیجه |
|---|---|
| Compile fasttestها و financial_management | PASS |
| اجرای fasttest_final2 با risk plan | PASS |
| اجرای fasttest_combined با shortlist پنج‌دارایی | PASS |
| JSON نهایی combined | PASS |
| اجرای strategyهای موجود | PASS؛ پنج strategy در هر asset report |
| متن‌های کاربری در fasttestها | English |

## محدودیت داده

در صورت نبود provider معتبر، fallback محلی یا `UNKNOWN` استفاده می‌شود و عدد ساختگی تولید نمی‌شود. اگر دادهٔ چنددارایی واقعی در دسترس نباشد، وضعیت منبع در هر asset report باید بررسی شود؛ اجرای موفق pipeline به معنی اعتبار live یا تضمین سود نیست.

بازآرایی نام‌گذاری و متن‌های کد با هدف خوانایی، نگهداری و انسجام مهندسی انجام شده است. دربارهٔ منشأ تولید کد، ادعای خلاف واقع یا پنهان‌سازی عمدی ارائه نمی‌شود.
