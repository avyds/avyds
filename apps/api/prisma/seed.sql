-- Idempotent SaaS plan seed (T21, pricing updated in T70).
--
-- Apply with:
--   npm --prefix apps/api run prisma:seed
--
-- This file only creates the baseline plans on a fresh database. It never
-- overwrites an existing row: from the admin panel release onward the database
-- is the source of truth for plan quotas, prices and availability. Prices are
-- in Toman (currency IRT); the Pro amount is the sandbox checkout amount used
-- by the Zarinpal gateway.

INSERT INTO "plans" (
  "id",
  "name",
  "monthly_job_quota",
  "daily_job_quota",
  "max_candles",
  "max_concurrent_jobs",
  "allowed_analyses",
  "allowed_methods",
  "price_toman",
  "currency",
  "is_active"
)
VALUES
  (
    'free',
    'Free',
    20,
    5,
    1000,
    2,
    ARRAY['technical', 'fundamental', 'candle', 'indicator'],
    ARRAY['ml', 'dl'],
    0,
    'IRT',
    true
  ),
  (
    'pro',
    'Pro',
    500,
    50,
    5000,
    5,
    ARRAY['technical', 'fundamental', 'candle', 'indicator'],
    ARRAY['ml', 'dl'],
    190000,
    'IRT',
    true
  )
ON CONFLICT ("id") DO NOTHING;

-- Sample blog content (BLG-04). Idempotent: never overwrites existing rows.
INSERT INTO "blog_tags" ("id", "slug", "name")
VALUES
  ('11111111-1111-4111-8111-111111111111', 'getting-started', 'شروع کار'),
  ('22222222-2222-4222-8222-222222222222', 'market-analysis', 'تحلیل بازار')
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "blog_posts" (
  "id",
  "slug",
  "title",
  "excerpt",
  "content",
  "author_name",
  "status",
  "published_at",
  "seo_title",
  "seo_description"
)
VALUES
  (
    '33333333-3333-4333-8333-333333333333',
    'welcome-to-signalo',
    'به سیگنالو خوش آمدید',
    'معرفی پلتفرم تحلیل و پیش‌بینی بازار سیگنالو.',
    'سیگنالو تحلیل تکنیکال، بنیادی و مدل‌های یادگیری ماشین را کنار هم می‌گذارد.

در این بلاگ مقالات آموزشی و تحلیل‌های بازار منتشر می‌شوند.',
    'تیم سیگنالو',
    'PUBLISHED',
    CURRENT_TIMESTAMP,
    'به سیگنالو خوش آمدید | بلاگ سیگنالو',
    'معرفی پلتفرم تحلیل و پیش‌بینی بازار سیگنالو.'
  ),
  (
    '44444444-4444-4444-8444-444444444444',
    'reading-candlesticks',
    'خواندن الگوهای کندلی',
    'چگونه الگوهای کندلی را در تحلیل بازار تشخیص دهیم.',
    'الگوهای کندلی نشانه‌هایی از احساسات بازار هستند.

در سیگنالو این الگوها به صورت خودکار شناسایی می‌شوند.',
    'تیم سیگنالو',
    'PUBLISHED',
    CURRENT_TIMESTAMP,
    'خواندن الگوهای کندلی | بلاگ سیگنالو',
    'چگونه الگوهای کندلی را در تحلیل بازار تشخیص دهیم.'
  )
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "blog_post_tags" ("post_id", "tag_id")
VALUES
  (
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    '44444444-4444-4444-8444-444444444444',
    '22222222-2222-4222-8222-222222222222'
  )
ON CONFLICT ("post_id", "tag_id") DO NOTHING;
