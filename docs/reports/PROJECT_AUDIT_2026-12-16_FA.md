# گزارش ممیزی جامع پروژه — ۲۰۲۶-۱۲-۱۶

ممیزی شواهد‌مبنا روی کل مخزن (کد، مستندات، زیرساخت، CI، رفتار زندهٔ staging)؛ یافته‌های قابل‌اقدام به Issueهای GitHub در `avyds/avyds` تبدیل شدند. روش: چهار ممیزی موازی (بک‌اند/امنیت SaaS، فرانت/UI-UX، زیرساخت/CI/DB، legacy پایتون) + تأیید مستقیم ممیز (اجرای تست‌ها، curl زنده، GitHub API).

## پوشش و محدودیت‌ها

- خوانده شد: README، AGENTS.md، docs/README، STRUCTURE، KNOWN_ISSUES و گزارش ممیزی ۲۰۲۶-۱۲-۱۵، راهنماهای SaaS، contracts/v1، schema و هر ۷ migration، composeها و overlayها، Dockerfileها، nginxها، workflowهای CI/CD، اسکریپت‌ها و بخش‌های مرتبط کد در هر چهار لایه.
- تست‌های اجراشده در این محیط: `validate_contracts.py` ‏۲۹/۲۹ سبز؛ pytest ‏SaaS ‏unit+contract ‏۱۹۶ سبز؛ API unit ‏۳۸۴/۳۸۴ و e2e mock ‏۲۷/۲۷ و lint سبز؛ web `verify` سبز؛ npm audit رانتایم هر دو اپ ۰ آسیب‌پذیری. سوئیت کامل پایتون (~۸۰۰ ثانیه) و استک Docker/Playwright در این نوبت اجرا نشدند (به گزارش قبلی ارجاع داده شده و به‌عنوان شاهد این نوبت ادعا نمی‌شوند).
- بازبینی بصری مرورگر انجام نشد (ابزار مرورگر در دسترس نبود)؛ UI/UX در سطح سورس ممیزی شد و یافته‌های نیازمند مرورگر (چیدمان حروف فارسی، جهت chevron صفحه‌بندی و…) به‌عنوان مشاهدهٔ حل‌نشده ثبت شدند، نه نقص تأییدشده. در عوض رفتار زندهٔ `signalo.avyd.ir` با curl بررسی شد (هدرها، ‎/api/health، نبود CSP روی HTML وب، وجود CSP هلمت روی API).
- هیچ secret واقعی خوانده/چاپ نشد؛ هیچ فایلی در ریپو تغییر نکرد (به‌جز همین گزارش) و هیچ فیکسی پیاده‌سازی نشد.

## آمار Issueها (شمارش واقعی از GitHub پس از انتشار)

- Critical: ۰ · High: ۵ · Medium: ۳۴ · Low: ۲۹ · **جمع جدید: ۶۸** (باز؛ به‌علاوهٔ Issueهای قبلی #۲ و #۳ که باز ماندند)
- دسته‌ها: backend ‏۱۴، ui-ux ‏۱۳، security ‏۱۱، frontend ‏۷، infrastructure ‏۶، devops ‏۵، reliability ‏۴، database ‏۳، testing ‏۲، documentation ‏۲، architecture ‏۱
- برچسب‌های `priority:*` و `category:*` روی ریپو ساخته و روی همهٔ Issueها اعمال شدند؛ یک duplicate (#18) پس از کشف بسته و به #17 ارجاع داده شد.

## ارزیابی UI/UX (خلاصه)

هویت بصری (Vazirmatn، پالت mint/paper/ink، توکن‌های پایه در globals.css) منسجم و قابل حفظ است و نیازی به redesign کامل نیست؛ مشکل، ناقص‌بودن سیستم است: توکن معنایی (success/warning/danger)، ‎--font-mono و مقیاس type/radius وجود ندارد، کامپوننت‌های مشترک (Button/Alert/Dialog/StatusBadge واحد) ساخته نشده‌اند و استایل‌ها در ده‌ها جا کپی شده‌اند. قابلیت دسترسی در فرم‌ها (focus به اولین خطا)، منو/تب‌های ARIA، جایگزین متنی چارت و اهداف لمسی زیر ۴۴px مهم‌ترین خلأهای تأییدشده‌اند. جزئیات و معیار پذیرش در Issueهای #25–#30، #32–#42 و #63–#68 است.

## مشاهدات حل‌نشده (بدون Issue، نیازمند شواهد/تصمیم بیشتر)

- `bfill` در اندیکاتورها در برابر ادعای leakage-safe (KNOWN #6): نیازمند بک‌تست آفلاین مقایسه‌ای؛ بدون آن Issue «تحقیق کنید» ساخته نشد.
- refund فقط دیتابیسی (KNOWN #11): تعیین تکلیف (فراخوانی زرین‌پال در برابر مستندسازی صریح DB-only) تصمیم محصولی است؛ در پنل فعلی صریح نمایش داده نمی‌شود (قابل تبدیل به Issue پس از تصمیم).
- سقف pandas در worker (KNOWN #5): سوئیت روی pandas 3.1.2 سبز گزارش شده اما تأیید worker روی pandas 3 در CI لازم است.
- داشبورد فقط ۲۰ job اخیر بدون دسترسی به قدیمی‌ترها، dark mode، letter-spacing روی متن فارسی و جهت chevronهای بلاگ: نیازمند تصمیم محصول/بازبینی مرورگری.
- Swagger عمومی هنگام فعال‌بودن: طراحی مستند و پیش‌فرض خاموش؛ نقص محسوب نشد.

## نواحی بدون یافته (بازبینی و سالم)

- عدم وجود IDOR در routeهای SaaS (همهٔ job/payment/api-key/sessionها owner-scoped؛ کنترلرهای ادمین همه ‎@Roles(ADMIN)+@JwtOnly‎ دارند).
- ایندکس partial یک اشتراک ACTIVE برای هر کاربر در migration مقداردهی اولیه درست است.
- X-Forwarded-For پشت nginx درست مدیریت می‌شود، خطاهای ۵xx عمومی‌اند، هش‌ها (Argon2id/SHA-256) و timing-safe compare برای API key درست‌اند.
- قراردادهای contracts/v1 و تست‌های آن سبزند؛ audit وابستگی npm رانتایم صفر است؛ پورت‌های overlay تست loopback هستند.
- در فرانت: اسکلت‌های loading/empty/error بیشتر صفحات کامل‌اند، duplicate-submit guardها در فرم‌های اصلی موجودند، Modal ادمین (focus trap/Escape/restore) الگوی خوبی است.

## فهرست Issueها


### priority:high

- #9 [Backend] Serialize Zarinpal payment activation so concurrent duplicate callbacks extend the subscription exactly once — `category:backend` — https://github.com/avyds/avyds/issues/9
- #10 [DevOps] Pin the staging SSH host key and restrict the CD key to a non-root deploy command — `category:devops` — https://github.com/avyds/avyds/issues/10
- #11 [Security] Contain client-supplied filesystem paths in all six legacy FastAPI apps under the outputs/samples roots — `category:security` — https://github.com/avyds/avyds/issues/11
- #12 [Security] Restrict subscription activation and payment checkout to JWT sessions (API keys must not cancel a paid plan) — `category:security` — https://github.com/avyds/avyds/issues/12
- #13 [Security] Split the shared infra/.env into per-service env files so api/worker/migrate only receive the secrets they use — `category:security` — https://github.com/avyds/avyds/issues/13

### priority:medium

- #14 [Backend] Add daily retention sweepers for AuthToken rows (wire deleteStale) and RefreshToken rows — `category:backend` — https://github.com/avyds/avyds/issues/14
- #15 [Backend] Bound numeric/list inputs on legacy endpoints (reject negative/oversized instead of misleading 200s) — `category:backend` — https://github.com/avyds/avyds/issues/15
- #16 [Backend] Make result-source DLQ entries replayable and record DLQ_REPLAYED audit events — `category:backend` — https://github.com/avyds/avyds/issues/16
- #17 [Backend] Remove hardcoded PASS/AVAILABLE health claims in the live intelligence path — `category:backend` — https://github.com/avyds/avyds/issues/17
- #19 [Backend] Reset the new monthly quota period when a paid plan is renewed early — `category:backend` — https://github.com/avyds/avyds/issues/19
- #20 [Backend] Stop fabricating legacy finance confidence/freshness and enforce allocation bounds + input validation — `category:backend` — https://github.com/avyds/avyds/issues/20
- #21 [Database] Give the runtime API a DML-only DB role separate from the migrator superuser — `category:database` — https://github.com/avyds/avyds/issues/21
- #22 [DevOps] Enable branch protection on main requiring the ci-success check — `category:devops` — https://github.com/avyds/avyds/issues/22
- #23 [DevOps] Gate Python dependencies in CI (pip-audit), pin GitHub Actions by SHA, and widen the secret scan — `category:devops` — https://github.com/avyds/avyds/issues/23
- #24 [Documentation] Correct README/AGENTS drift: loopback binds, install command, test duration, output defaults — `category:documentation` — https://github.com/avyds/avyds/issues/24
- #25 [Frontend] Align web contract types with contracts/v1 optionality and expose the forecast `session` field in the form — `category:frontend` — https://github.com/avyds/avyds/issues/25
- #26 [Frontend] Give the forecast strategy list retry/empty/loading-blocked states — `category:frontend` — https://github.com/avyds/avyds/issues/26
- #27 [Frontend] Surface admin-overview audit fetch failures instead of rendering a false 'no recent audit' empty state — `category:frontend` — https://github.com/avyds/avyds/issues/27
- #28 [Infrastructure] Add per-service resource limits and a Redis --maxmemory bound — `category:infrastructure` — https://github.com/avyds/avyds/issues/28
- #29 [Infrastructure] Bind the E2E compose overlay to loopback and stop committing usable E2E passwords — `category:infrastructure` — https://github.com/avyds/avyds/issues/29
- #30 [Infrastructure] Harden container images uniformly: read_only/no-new-privileges, digest pinning, slim API runtime image — `category:infrastructure` — https://github.com/avyds/avyds/issues/30
- #31 [Reliability] Add a reconciliation sweeper for PAID-but-unactivated payments — `category:reliability` — https://github.com/avyds/avyds/issues/31
- #32 [Reliability] Bound the Redis streams forecast:jobs and forecast:dlq (pending-safe trimming + DLQ cap/alert) — `category:reliability` — https://github.com/avyds/avyds/issues/32
- #33 [Reliability] Ship backup scheduling, retention pruning, checksums and deploy locking (stop unbounded per-deploy dumps) — `category:reliability` — https://github.com/avyds/avyds/issues/33
- #34 [Security] Detect refresh-token reuse and revoke the whole session family — `category:security` — https://github.com/avyds/avyds/issues/34
- #35 [Security] Revoke API keys and outstanding auth tokens on password reset / credential change — `category:security` — https://github.com/avyds/avyds/issues/35
- #36 [Security] Send a Content-Security-Policy for the web app at the edge — `category:security` — https://github.com/avyds/avyds/issues/36
- #37 [Security] Stop leaking server paths/tracebacks from legacy APIs and fail loudly on broken router imports — `category:security` — https://github.com/avyds/avyds/issues/37
- #38 [Security] Withhold the initial session on register when REQUIRE_VERIFIED_EMAIL=true — `category:security` — https://github.com/avyds/avyds/issues/38
- #39 [UI/UX] Blogs search input must not lose focus/caret on debounced navigation — `category:ui-ux` — https://github.com/avyds/avyds/issues/39
- #40 [UI/UX] Complete the design-token system (semantic colors, mono font, radius/type scales, single chart/SVG color source) — `category:ui-ux` — https://github.com/avyds/avyds/issues/40
- #41 [UI/UX] Fix keyboard focus and explanation in inline destructive confirms (sessions/API keys) by using the shared ConfirmDialog — `category:ui-ux` — https://github.com/avyds/avyds/issues/41
- #42 [UI/UX] Give the price chart a screen-reader text alternative and localize its canvas labels — `category:ui-ux` — https://github.com/avyds/avyds/issues/42
- #43 [UI/UX] Introduce shared Button/Alert/Badge/Dialog primitives and eliminate copy-pasted danger buttons and error alerts — `category:ui-ux` — https://github.com/avyds/avyds/issues/43
- #44 [UI/UX] Make account menu and admin user-detail tabs actually implement their ARIA patterns (or drop the roles) — `category:ui-ux` — https://github.com/avyds/avyds/issues/44
- #45 [UI/UX] Move focus to the first invalid field on failed submits and stop clearing errors before revalidation — `category:ui-ux` — https://github.com/avyds/avyds/issues/45
- #46 [UI/UX] Raise all interactive targets to the project's own 44px minimum (mobile nav, tabs, chart chips, row actions) — `category:ui-ux` — https://github.com/avyds/avyds/issues/46
- #47 [UI/UX] Replace the three divergent StatusBadge implementations with one shared primitive and tone map — `category:ui-ux` — https://github.com/avyds/avyds/issues/47
- #77 [Testing] Split the ~800s default Python suite: mark slow model/smoke tests and exclude them from the fast gate — `category:testing` — https://github.com/avyds/avyds/issues/77

### priority:low

- #48 [Architecture] Delete verified dead legacy modules (17 intelligence modules + core/strategy_research) with an import-graph guard test — `category:architecture` — https://github.com/avyds/avyds/issues/48
- #49 [Backend] Apply quota/disabled/plan gates (or explicit audited override) to admin job retry — `category:backend` — https://github.com/avyds/avyds/issues/49
- #50 [Backend] Bound blog pagination offset and post content size — `category:backend` — https://github.com/avyds/avyds/issues/50
- #51 [Backend] Cap API keys per user and bound key-list queries — `category:backend` — https://github.com/avyds/avyds/issues/51
- #52 [Backend] Harden scheduler profile loading and cycle loop (lazy legacy load, validation, per-cycle isolation) — `category:backend` — https://github.com/avyds/avyds/issues/52
- #53 [Backend] Make the job timeout sweeper retry-aware (don't expire jobs waiting for scheduled retry) — `category:backend` — https://github.com/avyds/avyds/issues/53
- #54 [Backend] Scope invalid-contract failures to the message attempt and fail oversized results fast — `category:backend` — https://github.com/avyds/avyds/issues/54
- #55 [Backend] Write blog/admin-mail audit records inside the mutation transaction — `category:backend` — https://github.com/avyds/avyds/issues/55
- #56 [Database] Add expand-contract/concurrent-index rules to the migration runbook (no in-place renames on live tables) — `category:database` — https://github.com/avyds/avyds/issues/56
- #57 [Database] Document the hand-made retention index in schema.prisma and bound admin substring searches — `category:database` — https://github.com/avyds/avyds/issues/57
- #58 [DevOps] Add a ruff lint gate for Python in CI with an explicit baseline — `category:devops` — https://github.com/avyds/avyds/issues/58
- #59 [DevOps] Regenerate local dev certificates approaching expiry instead of silently keeping expired ones — `category:devops` — https://github.com/avyds/avyds/issues/59
- #60 [Documentation] Remove or explicitly retire orphan config files that no code reads — `category:documentation` — https://github.com/avyds/avyds/issues/60
- #61 [Frontend] Give marketing-header logout the same pending/disabled state as other shells and use message constants — `category:frontend` — https://github.com/avyds/avyds/issues/61
- #62 [Frontend] Localize/format strategy-card enums and prices and add table header scopes — `category:frontend` — https://github.com/avyds/avyds/issues/62
- #63 [Frontend] Make verify-email success CTA auth-aware instead of linking anonymous users to a protected page — `category:frontend` — https://github.com/avyds/avyds/issues/63
- #64 [Frontend] Standardize RTL alignment on logical utilities (text-start/start/end) instead of mixed physical ones — `category:frontend` — https://github.com/avyds/avyds/issues/64
- #65 [Infrastructure] Add a healthcheck to the mailpit service — `category:infrastructure` — https://github.com/avyds/avyds/issues/65
- #66 [Infrastructure] Pin staging host-nginx TLS explicitly in-repo and generate loopback ports from one source — `category:infrastructure` — https://github.com/avyds/avyds/issues/66
- #67 [Infrastructure] Send nginx access/error logs to stdout/stderr via docker logs and drop query strings from access log — `category:infrastructure` — https://github.com/avyds/avyds/issues/67
- #68 [Reliability] Cache and throttle the public readiness probe — `category:reliability` — https://github.com/avyds/avyds/issues/68
- #69 [Security] Reject THROTTLE_ENABLED=false in production env validation — `category:security` — https://github.com/avyds/avyds/issues/69
- #70 [Security] Remove the login timing oracle for registered emails — `category:security` — https://github.com/avyds/avyds/issues/70
- #71 [Security] Stop passing the Redis password as container argv — `category:security` — https://github.com/avyds/avyds/issues/71
- #72 [Testing] Add missing unit tests for legacy finance, intelligence assistant, scheduler profiles and strategy HTTP APIs — `category:testing` — https://github.com/avyds/avyds/issues/72
- #73 [UI/UX] Darken the muted text token to meet WCAG AA on canvas/paper and raise placeholder contrast — `category:ui-ux` — https://github.com/avyds/avyds/issues/73
- #74 [UI/UX] Fix dangling aria-describedby on plan buttons and flat heading hierarchy on profile security — `category:ui-ux` — https://github.com/avyds/avyds/issues/74
- #75 [UI/UX] Make horizontally scrollable regions keyboard-scrollable with accessible names (or mobile card alternatives) — `category:ui-ux` — https://github.com/avyds/avyds/issues/75
- #76 [UI/UX] Respect prefers-reduced-motion across transitions/transforms, not just two keyframes — `category:ui-ux` — https://github.com/avyds/avyds/issues/76