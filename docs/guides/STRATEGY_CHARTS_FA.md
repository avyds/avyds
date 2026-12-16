# راهنمای استراتژی‌ها و overlay چارت

این سند قرارداد عملی «اجرای استراتژی موجود + رسم نمودار» در SaaS و legacy را توضیح می‌دهد.

## ۱. منبع واحد کاتالوگ

`config/strategy_catalog.json` تنها منبع شناسه، نام، خانواده، timeframeها، preset و
profile چارت است. هر دو مسیر زیر از همان فایل می‌خوانند:

- Python: `signalo.core.strategy_catalog`
- NestJS: `GET /api/strategies` در `apps/api/src/modules/strategies`

۱۵ شناسهٔ فعلی:

| خانواده | شناسه‌ها |
|---|---|
| technicalview | `technicalview_ai`, `technicalview_no_ai`, `technicalviewsimple_ai`, `technicalviewsimple_no_ai` |
| candlepattern | `candlepattern`, `candlepattern_no_ml` |
| scalp | `scalp_*` و `scalprelaxed_*` برای سه استراتژی VWAP، breakout و S/R rejection |
| alirezastrategy | `alirezastrategy`, `alirezastrategy_shadow`, `alirezastrategy_relaxed` |

مدل‌های `technicalviewsimple_*`، `candlepattern_no_ml`، `scalprelaxed_*` و
`alirezastrategy_shadow/relaxed` به‌صورت preset روی موتورهای موجود پیاده شده‌اند؛
پکیج قدیمی حذف‌شده دوباره کپی نشده است.

## ۲. درخواست SaaS

`POST /api/forecast` همان قرارداد قبلی است و فقط فیلد اختیاری `strategy` دارد:

```json
{
  "market": "crypto",
  "symbol": "BTCUSDT",
  "timeframe": "4h",
  "analysis": ["technical"],
  "method": ["ml"],
  "candles": 500,
  "session": "utc",
  "strategy": "alirezastrategy"
}
```

- `analysis` و `method` برای سازگاری v1 اجباری می‌مانند اما در حالت استراتژی نادیده
  گرفته می‌شوند.
- timeframe باید در `timeframes` همان استراتژی باشد؛ در غیر این صورت job با
  `STRATEGY_TIMEFRAME_UNSUPPORTED` شکست می‌خورد.
- خروجی همچنان `forecast.v1` است و بلوک‌های اختیاری `strategy` و `chart` دارد.
- worker هیچ فایل، PNG، CSV یا JSON روی دیسک نمی‌نویسد. `matplotlib`/`Pillow` در
  image worker وجود ندارند و در مسیر pure import نمی‌شوند.

## ۳. بلوک `strategy`

```json
{
  "id": "alirezastrategy",
  "name": "Alireza Strategy",
  "family": "alirezastrategy",
  "status": "READY",
  "actionability": "ACTIONABLE",
  "direction": "LONG",
  "setupState": "VALIDATED",
  "confidencePct": 72.5,
  "riskReward": 2.1,
  "entryOrders": [{"price": 100.0, "riskFraction": 0.25, "status": "PENDING", "orderType": "LIMIT"}],
  "reasons": ["..."],
  "warnings": ["..."]
}
```

`actionability` برای technicalview/candlepattern معمولاً `OBSERVATION` است چون
Entry/SL کامل ارائه نمی‌دهند. برای Alireza، setup معتبر با TP معلق پس از fill
می‌تواند `ACTIONABLE` باشد.

## ۴. بلوک `chart`

| کلید | کاربرد |
|---|---|
| `priceLines` | خطوط افقی Entry/SL/TP/سطوح/فیبوناچی |
| `levels` | حمایت/مقاومت با touches |
| `zones` | نواحی مستطیلی (setup، LEG، الگو، Golden Fib، Order Block) |
| `segments` | خطوط مورب (LEG، boundary line) |
| `markers` | نقاط سیگنال/سوئینگ/الگو |
| `lines` | سری‌های خطی (کانال، VWAP) |
| `patterns` | الگوهای کندلی/چارتی با keyPoints و boundaryLines |
| `fibonacci` | anchor، levels و goldenZone |
| `orderBlock` | ناحیهٔ OB فعال |
| `prediction` | هدف/زمان پیش‌بینی مدل برای arrow |

همهٔ زمان‌ها Unix seconds هستند. برای نقاط آینده، backend زمان را از timeframe
گزارش‌شده extrapolate می‌کند. سقف payload همان ۵۱۲ KiB است؛ در صورت عبور، overlay
به نسخهٔ سبک‌تر کاهش می‌یابد.

## ۵. چارت وب

`apps/web/src/components/charts/price-chart.tsx`:

- pane اصلی: کندل + EMA12/26 + BB + خطوط استراتژی
- pane volume
- pane RSI14 (در صورت وجود)
- pane MACD (در صورت وجود)
- rectangleها با `ISeriesPrimitive`
- markerها با `createSeriesMarkers`
- legend از price lines/lines/zones/patterns
- دسترس‌پذیری: کانواس با `role="img"` و `aria-describedby` به یک خلاصهٔ متنی
  پنهان (آخرین قیمت بسته‌شدن، ورود/حد ضرر/اهداف سود، مقادیر اخیر اندیکاتورها و
  سطوح فیبوناچی) متصل است؛ متن‌های رسم‌شده روی نمودار از `messages` و
  قالب‌بندی اعداد fa-IR می‌آیند.

## ۶. تفاوت legacy

مسیر CLI/personal runner همچنان PNG می‌سازد؛ این خروجی برای research است و بخشی از
قرارداد SaaS نیست. چارت‌های بک‌تست پنج استراتژی registry نیز با
`signalo.core.strategy_charts` فقط در `fasttest_final`/`fasttest_final2` تولید می‌شوند.
