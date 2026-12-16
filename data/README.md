# داده‌ها

## فایل‌های نگه‌داری‌شده (کامیت می‌شوند)

| فایل | توضیح |
|---|---|
| `samples/crypto_data.csv` | نمونه داده خام برای تست و اجرای آفلاین |
| `leverage_dataset.csv` | دیتاست واقعی لوریج (ورودی `LeverageModel`) |

## خروجی‌ها (کامیت نمی‌شوند)

پیش‌فرض خروجی به مسیر اجرا بستگی دارد و همه خروجی‌ها در `data/outputs/` نیستند: APIها و
سرویس‌های استراتژی معمولاً زیر `data/outputs/<app>` (مثلاً `data/outputs/predict`) می‌نویسند،
اما CLI اصلی (`signalo.cli` / `runners.testfinal`) پیش‌فرض `--output-dir=.` (پوشه جاری) دارد،
runnerهای `fasttest` و `fasttest_final2` پیش‌فرض `fasttest_output/` و `fasttest_final2_output/`
دارند و سه استراتژی `scalp` پیش‌فرض `results/scalp/<setup>` دارند (فهرست پیش‌فرض‌ها در
بخش «داده‌ها و خروجی‌ها»ی [`README.md` ریشه](../README.md)). خروجی‌های تولیدشده در این
مسیرهای پیش‌فرض عموماً در `.gitignore` هستند (`data/outputs/`، `results/`، `*_output/`) و با
اجرای دوباره بازتولید می‌شوند؛ برای CLI مسیر خروجی را صریح بدهید. پوشه قدیمی `results/`
فقط به‌خاطر پیش‌فرض فعلی چند استراتژی scalp (و اسکریپت دستی تعاملی technicalview) هنوز
استفاده می‌شود.
