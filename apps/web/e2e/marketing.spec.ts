import { expect, test } from "./fixtures";
import { blogMessages } from "../src/lib/blog-messages";
import { messages } from "../src/lib/messages";

test.describe("marketing and blog", () => {
  test("home page renders public header, hero and footer", async ({
    page,
  }) => {
    await page.goto("/");

    // Header brand + navigation are visible without authentication.
    await expect(
      page.getByRole("banner").getByRole("link", { name: "سیگنالو" }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation").getByRole("link", { name: "بلاگ" }).first(),
    ).toBeVisible();

    // Register/login CTAs for anonymous visitors.
    await expect(
      page.getByRole("link", { name: "ثبت‌نام" }).first(),
    ).toBeVisible();

    // Footer legal links resolve to real pages, not the 404.
    await expect(
      page
        .getByRole("contentinfo")
        .getByRole("link", { name: "شرایط استفاده" }),
    ).toBeVisible();
  });

  test("360px viewport keeps header controls at the 44px touch target", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");

    const menuButton = page.getByRole("button", { name: messages.siteMenu });
    await expect(menuButton).toBeVisible();

    const menuBox = await menuButton.boundingBox();
    expect(menuBox).not.toBeNull();
    expect(menuBox!.width).toBeGreaterThanOrEqual(44);
    expect(menuBox!.height).toBeGreaterThanOrEqual(44);

    // No horizontal overflow at the narrowest supported width.
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth,
    );
    expect(scrollWidth).toBeLessThanOrEqual(360);

    await menuButton.click();
    const mobileNav = page.locator("#site-mobile-nav");
    await expect(mobileNav).toBeVisible();

    for (const link of await mobileNav.getByRole("link").all()) {
      const box = await link.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("360px pricing comparison table scrolls with the keyboard", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/pricing");

    const region = page.getByRole("region", {
      name: messages.pricingComparisonTableLabel,
    });

    await expect(region).toBeVisible();
    await expect(region).toHaveAttribute("tabindex", "0");

    // The table is wider than the viewport, so the region must overflow.
    expect(
      await region.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    ).toBe(true);

    await region.focus();
    await expect(region).toBeFocused();

    const before = await region.evaluate((element) => element.scrollLeft);

    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press("ArrowLeft");
    }

    // The page keeps `scroll-behavior: smooth` (globals.css), so the scroll is
    // animated: sampling scrollLeft right after the key presses races the
    // animation and intermittently reads the pre-scroll value. Poll until the
    // region actually moves; if keyboard scrolling breaks, the value never
    // changes and this still fails.
    await expect
      .poll(() => region.evaluate((element) => element.scrollLeft), {
        message: "ArrowLeft should scroll the comparison table",
        timeout: 5_000,
      })
      .not.toBe(before);
  });

  test("reduced motion neutralises transitions and keeps focus visible", async ({
    page,
  }) => {
    await page.goto("/");

    const blogLink = page
      .getByRole("navigation")
      .getByRole("link", { name: "بلاگ" })
      .first();

    // Baseline: header links animate their colors by default (200ms).
    expect(
      await blogLink.evaluate(
        (element) => getComputedStyle(element).transitionDuration,
      ),
    ).toBe("0.2s");

    await page.emulateMedia({ reducedMotion: "reduce" });

    // Universal rule: no element keeps a transition/animation/delay longer
    // than the imperceptible 0.01ms frame (hover lifts, 500ms usage bars, …).
    const longest = await page.evaluate(() => {
      let longest = 0;
      for (const element of document.querySelectorAll("*")) {
        const style = getComputedStyle(element);
        for (const value of [
          style.transitionDuration,
          style.animationDuration,
          style.transitionDelay,
          style.animationDelay,
        ]) {
          for (const part of value.split(",")) {
            longest = Math.max(longest, Number.parseFloat(part) || 0);
          }
        }
      }
      return longest;
    });
    expect(longest).toBeLessThanOrEqual(0.001);

    // Focus rings are outlines, not transitions, so they stay fully visible.
    await page.keyboard.press("Tab");
    const focus = () =>
      page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement)) return null;
        const style = getComputedStyle(element);
        return {
          focusVisible: element.matches(":focus-visible"),
          outlineStyle: style.outlineStyle,
          outlineWidth: style.outlineWidth,
        };
      });

    // The universal 0.01ms transition settles within a frame; poll instead of
    // sampling the transient interpolation right after the key press.
    await expect.poll(async () => (await focus())?.outlineWidth).toBe("2px");
    const focused = await focus();
    expect(focused).not.toBeNull();
    expect(focused!.focusVisible).toBe(true);
    expect(focused!.outlineStyle).toBe("solid");
  });

  test("all marketing pages load with header and footer", async ({ page }) => {
    for (const path of [
      "/",
      "/features",
      "/pricing",
      "/about",
      "/faq",
      "/contact",
      "/terms",
      "/privacy",
    ]) {
      await page.goto(path);
      await expect(
        page.getByRole("navigation").first(),
      ).toBeVisible();
      await expect(
        page.getByRole("contentinfo"),
      ).toBeVisible();
    }
  });

  test("blog index lists seeded posts and filters by tag", async ({
    page,
  }) => {
    await page.goto("/blog");

    await expect(
      page.getByRole("heading", { name: blogMessages.blogTitle, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "به سیگنالو خوش آمدید" }),
    ).toBeVisible();

    await page.goto("/blog/tag/getting-started");

    await expect(
      page.getByRole("link", { name: "به سیگنالو خوش آمدید" }),
    ).toBeVisible();
  });

  test("blog post renders content, back link and related posts", async ({
    page,
  }) => {
    await page.goto("/blog/welcome-to-signalo");

    await expect(
      page.getByRole("heading", { name: "به سیگنالو خوش آمدید" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: blogMessages.blogBackToBlog }),
    ).toBeVisible();
    await expect(page.locator("article")).toContainText(
      "یادگیری ماشین",
    );
  });

  // NOTE: page-level notFound() in Next 16.4 returns the correct 404 status
  // but the not-found boundary only ships inside the RSC payload (upstream
  // bug vercel/next.js#100596 et al: empty __next_error__ shell). Assert the
  // contract that matters (HTTP status), not the rendered copy.
  test("unknown blog slug and tag return 404 status", async ({
    request,
  }) => {
    const slugRes = await request.get("/blog/no-such-post-exists");
    expect(slugRes.status()).toBe(404);

    const tagRes = await request.get("/blog/tag/no-such-tag");
    expect(tagRes.status()).toBe(404);
  });

  test("rss feed and sitemap expose published posts", async ({ page }) => {
    const rss = await page.request.get("/blog/rss.xml");
    expect(rss.ok()).toBe(true);
    expect(rss.headers()["content-type"]).toContain("xml");
    const rssText = await rss.text();
    expect(rssText).toContain("<rss");
    expect(rssText).toContain("welcome-to-signalo");

    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.ok()).toBe(true);
    const sitemapText = await sitemap.text();
    expect(sitemapText).toContain("/blog");
    expect(sitemapText).toContain("welcome-to-signalo");
  });
});
