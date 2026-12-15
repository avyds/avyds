# گزارش تکمیل استراتژی‌ها و چارت

## دامنه

- کاتالوگ واحد ۱۵ مدل اجرایی در `config/strategy_catalog.json`
- اجرای pure استراتژی‌ها در worker بدون فایل/PNG
- قرارداد نتیجهٔ توسعه‌یافته با `strategy` و `chart` در `forecast.v1`
- چارت چندپنلی وب با volume/RSI/MACD و overlayهای استراتژی
- بازگرداندن مدل‌های حذف‌شدهٔ legacy به‌صورت preset/alias
- چارت price/equity/drawdown برای پنج استراتژی registry بک‌تست

## مدل‌های بازگردانده‌شده

| مدل | پیاده‌سازی |
|---|---|
| `technicalviewsimple_ai/no_ai` | alias همان `technicalview` با `simple_chart` |
| `candlepattern_no_ml` | همان pipeline با `use_ml=False` و سقف ۴۰ کندل |
| `scalprelaxed_*` | `RELAXED_PARAMS` در سه detector موجود |
| `alirezastrategy_shadow` | preset با `leg_price_basis="wick"` |
| `alirezastrategy_relaxed` | preset با `largest_in_viewport` و preview |

## مسیر SaaS

1. `GET /api/strategies` کاتالوگ را از فایل می‌خواند.
2. `POST /api/forecast` با `strategy` همان job/worker را اجرا می‌کند.
3. `strategy_core` داده را در حافظه تحلیل می‌کند؛ هیچ `Path.write_text`/PNG در مسیر
   worker وجود ندارد.
4. `strategy_result_builder` خروجی `forecast.v1` را با `strategy` و `chart` می‌سازد.
5. `PriceChart` چارت را از JSON رسم می‌کند: کندل، volume، RSI، MACD، خطوط،
   zone/segment/marker، Fibonacci و Order Block.

## شاهدهای تست

- `pytest -q`: ۲۳۵ passed، ۱ skip (full suite؛ شامل تست‌های جدید strategy catalog/matrix/worker).
- `pytest src/signalo/strategies -q`: ۲۱۶ passed.
- `pytest tests/saas -q`: ۱۷۵ passed، ۱ skip.
- `python3 scripts/validate_contracts.py`: ۲۷ بررسی سبز شامل fixture استراتژی.
- `npm --prefix apps/api run lint/test/test:e2e`: ۳۶۸ unit و ۲۶ e2e سبز.
- `npm --prefix apps/web run verify`: lint/typecheck/۱۴۵ test/build سبز.
- `tests/test_legacy_strategy_matrix.py`: همهٔ ۱۵ مدل legacy بدون `ModuleNotFoundError`؛
  چهار خانواده chart PNG معتبر تولید می‌کنند.
- `tests/test_strategy_catalog.py`: ۱۵ مدل روی fixture و بدون نوشتن فایل اجرا می‌شوند و
  مسیر worker وابستگی `matplotlib`/`PIL` وارد نمی‌کند.
