# راهنمای بلاگ سیگنالو (SaaS)

بلاگ هم مسیر عمومی (خواندن پست‌های منتشرشده) دارد و هم مسیر ادمین (مدیریت کامل).
منبع داده Postgres است (`BlogPost`، `BlogTag`، `BlogPostTag` در
`apps/api/prisma/schema.prisma`)؛ فرانت در `apps/web/src/app/(marketing)/blog/`.

## ۱. مسیرهای عمومی (بدون احراز هویت)

| مسیر | توضیح |
|---|---|
| `GET /api/blog/posts?limit=&offset=&tag=&q=` | فقط پست‌های `PUBLISHED`، مرتب بر اساس `publishedAt desc`؛ `limit` بین ۱ تا ۵۰ (پیش‌فرض ۱۰) و `offset` بین ۰ تا ۱۰۰۰۰؛ فیلتر `tag` با slug تگ و `q` روی عنوان/excerpt. خروجی `{posts,total}` و هر آیتم فهرست بدون `content` |
| `GET /api/blog/posts/:slug` | یک پست منتشرشده با slug (شامل `content`)؛ پیش‌نویس‌ها 404 می‌گیرند |
| `GET /api/blog/tags` | لیست تگ‌ها با `count` = تعداد پست‌های **منتشرشده** هر تگ (پیش‌نویس‌ها شمرده نمی‌شوند) |

- سقف‌ها در `apps/api/src/modules/blog/blog.dto.ts` تعریف شده‌اند: `offset` حداکثر ۱۰۰۰۰ (۲۰۰ صفحه با `limit=50` و ۱۰۰۰ صفحه با اندازه پیش‌فرض) و `content` بین ۱ و ۱۰۰۰۰۰ نویسه؛ `offset` یا `content` بزرگ‌تر با `400` رد می‌شود. `excerpt` حداکثر ۵۰۰ و `title` حداکثر ۲۰۰ نویسه است.
- فهرست‌ها (`GET /api/blog/posts` و `GET /api/admin/blog/posts`) فقط متادیتا برمی‌گردانند و `content` را عمداً حذف می‌کنند؛ متن کامل فقط از مسیر جزئیات (`:slug` یا `:id`) خوانده می‌شود.

## ۲. مسیرهای ادمین (`ADMIN` + فقط JWT؛ API key رد می‌شود)

| مسیر | توضیح |
|---|---|
| `GET /api/admin/blog/posts?status=&limit=&offset=` | لیست همه پست‌ها با فیلتر وضعیت اختیاری؛ `limit` بین ۱ تا ۵۰ و `offset` بین ۰ تا ۱۰۰۰۰؛ بدون `content` (فرانت ادمین برای ویرایش، جزئیات را با id می‌خواند) |
| `POST /api/admin/blog/posts` | ساخت پست؛ slug باید با `^[a-z0-9]+(?:-[a-z0-9]+)*$` سازگار و یکتا باشد؛ حداکثر ۱۰ تگ و تگ‌ها باید از قبل ساخته شده باشند |
| `GET /api/admin/blog/posts/:id` | دریافت یک پست با هر وضعیتی |
| `PATCH /api/admin/blog/posts/:id` | ویرایش؛ انتشار (`status=PUBLISHED`) فقط یک بار `publishedAt` را ست می‌کند |
| `DELETE /api/admin/blog/posts/:id` | حذف پست (و لینک‌های تگ آن) |
| `POST /api/admin/blog/tags` | ساخت تگ جدید (slug یکتا) |
| `DELETE /api/admin/blog/tags/:id` | حذف تگ |

همه عملیات‌های مدیریتی در `AdminAuditLog` با اکشن‌های `BLOG_*` ثبت می‌شوند.
ثبت audit در همان `$transaction` تغییر بلاگ انجام می‌شود؛ اگر audit شکست بخورد،
تغییر rollback می‌شود و پاسخ 500 است بدون نوشتن جزئی.
فرانت ادمین: `/admin/blog` در `apps/web` (همچنین `/blog`، `/blog/[slug]`،
`/blog/tag/[tag]` و RSS در `/blog/rss.xml` عمومی‌اند).

## ۳. نمایش در وب

- صفحات بازاریابی ابتدا از API می‌خوانند (`API_INTERNAL_URL` در سرور با
  `revalidate: 60`) و در صورت خطای fetch به محتوای استاتیک داخلی
  (`apps/web/src/lib/blog-data.ts`) برمی‌گردند تا build/outage فرانت را نشکند.
  **هشدار:** تاریخ‌های کپی استاتیک ممکن است از seed دیتابیس عقب بمانند.
- Markdown با `react-markdown` + `remark-gfm` رندر می‌شود؛ HTML خام رندر نمی‌شود
  (`rehype-raw` استفاده نشده است).

## ۴. Seed

`apps/api/prisma/seed.sql` دو تگ و دو پست منتشرشده نمونه اضافه می‌کند (idempotent،
با `ON CONFLICT DO NOTHING`). در استقرار تازه این‌ها تنها محتوای بلاگ‌اند تا ادمین
محتوای واقعی بسازد.

تست‌ها: `apps/api/src/modules/blog/blog.service.spec.ts` (واحد) و
`apps/api/test/blog.e2e-spec.ts` (با دیتابیس واقعی در `make test-api-auth`).
