# راهنمای docs

- [`STRUCTURE.md`](STRUCTURE.md) — نقشه ساختار پروژه، مسئولیت ماژول‌ها و مسیرهای بحرانی اجرا
- [`plans/`](plans/) — برنامه‌های اجرایی و تسک‌های پروژه؛ شروع از [`SAAS_LAYER_TASKS_FA.md`](plans/SAAS_LAYER_TASKS_FA.md)
- [`guides/`](guides/) — راهنماهای تحلیلی و فنی (تایم‌فریم‌ها، موتور تریدینگ، یافته‌های تحقیق، داک فنی فارسی)
- [`reports/`](reports/) — گزارش‌های فارسی دوره‌های توسعه (فیکس‌ها، بازبینی‌ها، مقایسه‌ها)
- [`KNOWN_ISSUES_FA.md`](KNOWN_ISSUES_FA.md) — مسائل شناخته‌شده و بدهی فنی جاری با اولویت
- تاریخچه ممیزی: [`reports/PROJECT_AUDIT_2026-12-15_FA.md`](reports/PROJECT_AUDIT_2026-12-15_FA.md)
- [`diagrams/`](diagrams/) — دیاگرام معماری SaaS در `architecture_saas.mmd` (جاری)؛
  `architecture`/`dfd_level1`/`uml_classes` دیاگرام‌های legacy پیش از SaaS هستند (سورس `.mmd` + رندر `.png` مربوط به همان دوره)

## لایه SaaS

- [`plans/SAAS_LAYER_TASKS_FA.md`](plans/SAAS_LAYER_TASKS_FA.md) — تنها منبع دامنه، ترتیب، اولویت و معیار پذیرش تسک‌های SaaS
- [`guides/SAAS_LOCAL_DEV_FA.md`](guides/SAAS_LOCAL_DEV_FA.md) — راه‌اندازی محلی data plane، API، وب، Compose، nginx/TLS و E2E
- [`guides/SAAS_API_FA.md`](guides/SAAS_API_FA.md) — راهنمای مصرف‌کننده API، فعال‌سازی OpenAPI/Swagger، auth schemeها، مثال درخواست/پاسخ، envelope خطا و drift با `contracts/v1`
- [`guides/SAAS_OPERATIONS_FA.md`](guides/SAAS_OPERATIONS_FA.md) — runbook عملیاتی deploy، migrate، backup/restore، صف/DLQ، retry/timeout، log، rotate secret و incident
- [`guides/SAAS_ADMIN_FA.md`](guides/SAAS_ADMIN_FA.md) — پنل ادمین: نقش‌ها، bootstrap اولین ادمین، APIهای `/api/admin`، audit و invariantهای اشتراک/پلن/پرداخت/job
- [`guides/SAAS_PROFILE_FA.md`](guides/SAAS_PROFILE_FA.md) — پروفایل کاربر: ویرایش مشخصات، تأیید/تغییر ایمیل، رمز، نشست‌ها، API key، تاریخچه اشتراک/پرداخت و حذف حساب
- [`guides/SAAS_BLOG_FA.md`](guides/SAAS_BLOG_FA.md) — بلاگ: مسیرهای عمومی و ادمین، قواعد slug/تگ، seed و RSS
- [`guides/SAAS_DESIGN_SYSTEM_FA.md`](guides/SAAS_DESIGN_SYSTEM_FA.md) — توکن‌های طراحی وب: `@theme` در `globals.css`، `chartTokens` برای canvas/SVG، مقیاس‌های معنایی و قواعد رنگ/اندازه
- [`guides/SAAS_CI_FA.md`](guides/SAAS_CI_FA.md) — workflow CI، jobها، cache/artifact، secret scan، check `ci-success` و راهنمای branch protection/محدودیت remote
- [`guides/SAAS_STAGING_FA.md`](guides/SAAS_STAGING_FA.md) — استیجینگ `signalo.avyd.ir`: overlay لوپ‌بک + nginx هاست، setup یک‌باره root، certbot، env استیجینگ و CD گیت‌هاب
- [`guides/STRATEGY_CHARTS_FA.md`](guides/STRATEGY_CHARTS_FA.md) — کاتالوگ ۱۵ استراتژی، اجرای pure در worker، overlay چارت و تفاوت مسیر legacy
- [`reports/SAAS_LAYER_REPORT_FA.md`](reports/SAAS_LAYER_REPORT_FA.md) — گزارش پذیرش MVP لایه SaaS، نتایج gate‌ها، چک‌لیست و محدودیت‌ها
- [`reports/SAAS_SECURITY_REVIEW_FA.md`](reports/SAAS_SECURITY_REVIEW_FA.md) — گزارش امنیتی T65: auth/authz، validation، CORS/CSRF، cookie/header، secret/log، image/network، dependency audit و ریسک‌های پذیرفته‌شده
- [`reports/STRATEGY_CHART_COMPLETION_FA.md`](reports/STRATEGY_CHART_COMPLETION_FA.md) — تکمیل ۱۵ استراتژی، اجرای pure در worker و overlay چارت
- [`../contracts/README.md`](../contracts/README.md) — قرارداد wire v1، سیاست نسخه‌دهی و روند تغییر schema‌ها
