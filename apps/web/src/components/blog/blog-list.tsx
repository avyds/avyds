"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { BlogPostListItem, BlogTagView } from "@/lib/blog-contracts";
import { formatBlogDate } from "@/lib/blog-query";
import { blogMessages } from "@/lib/blog-messages";
import {
  BLOG_PAGE_SIZE,
  BLOG_SEARCH_DEBOUNCE_MS,
  buildBlogHref,
  buildBlogQuery,
  parsePage,
  type BlogListSearchParams,
  type BlogQuery,
} from "@/lib/blog-query";

export { formatBlogDate };
export { BLOG_PAGE_SIZE, BLOG_SEARCH_DEBOUNCE_MS, parsePage, buildBlogQuery, buildBlogHref };
export type { BlogListSearchParams, BlogQuery };

export interface BlogListProps {
  initialPosts: BlogPostListItem[];
  initialTotal: number;
  initialTags: BlogTagView[];
  searchParams: BlogListSearchParams;
  loadError?: boolean;
  basePath?: string;
}

export function BlogList({
  initialPosts,
  initialTotal,
  initialTags,
  searchParams,
  loadError = false,
  basePath = "/blog",
}: BlogListProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTag = searchParams.tag;
  // On tag pages the tag is already encoded in basePath (/blog/tag/:tag),
  // so it must not be duplicated into the query string.
  const queryTag = basePath === "/blog" ? activeTag : undefined;
  const initialQuery = searchParams.q ?? "";
  const page = parsePage(searchParams.page);
  const totalPages = Math.max(1, Math.ceil(initialTotal / BLOG_PAGE_SIZE));

  // The input is controlled locally so a debounced router.push (which re-renders
  // this component with new searchParams) never remounts it and never drops
  // focus or the caret. The URL still wins for navigations the user did not
  // type: back/forward and links (see the effects below).
  const [query, setQuery] = useState(initialQuery);
  // Last query we handed to router.push; prop updates equal to it are our own
  // navigation echo and must be ignored.
  const pushedQueryRef = useRef(initialQuery);

  const syncFromUrl = useCallback((nextQuery: string) => {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    pushedQueryRef.current = nextQuery;
    setQuery(nextQuery);
  }, []);

  useEffect(() => {
    function handlePopState(): void {
      syncFromUrl(new URLSearchParams(window.location.search).get("q") ?? "");
    }

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (debounceRef.current !== null) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [syncFromUrl]);

  // Adopt searchParams only when they describe the URL currently shown and did
  // not come from our own push. This covers back/forward and link navigation
  // without overwriting what the user typed (or a stale in-flight prop update).
  useEffect(() => {
    if (initialQuery === pushedQueryRef.current) {
      return;
    }

    const urlQuery = new URLSearchParams(window.location.search).get("q") ?? "";

    if (initialQuery !== urlQuery) {
      return;
    }

    // The URL is an external store; adopting it here is the intended sync.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    syncFromUrl(initialQuery);
  }, [initialQuery, syncFromUrl]);

  function pushSearch(nextQuery: string): void {
    if (debounceRef.current !== null) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      debounceRef.current = null;
      const trimmed = nextQuery.trim();

      pushedQueryRef.current = trimmed;

      startTransition(() => {
        router.push(
          buildBlogHref(basePath, {
            q: trimmed ? trimmed : undefined,
            tag: queryTag,
            page: 1,
          }),
        );
      });
    }, BLOG_SEARCH_DEBOUNCE_MS);
  }

  return (
    <section className="space-y-6" aria-labelledby="blog-heading">
      {/* HERO */}
      <div className="relative overflow-hidden rounded-panel border border-line bg-paper p-6 shadow-card sm:p-8">
        {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-10 -top-10 h-40 w-40 rounded-full bg-mint-100/80"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-12 -right-8 h-44 w-44 rounded-full border border-ink/10"
        />
        <div className="relative">
          <p className="eyebrow">
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-mint-500" />
            آموزش، تحلیل و اخبار محصول
          </p>
          <h1 id="blog-heading" className="mt-2 text-3xl font-black tracking-tight text-ink sm:text-4xl">
            {blogMessages.blogTitle}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-8 text-muted">
            {blogMessages.blogLead}
          </p>
          <p className="max-w-2xl text-xs leading-7 text-muted/90">
            از کندل‌شناسی تا خواندن جدول مدل‌ها — کوتاه، کاربردی و قابل اجرا در داشبورد.
          </p>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-md">
              <label htmlFor="blog-search" className="sr-only">
                {blogMessages.blogSearchLabel}
              </label>
              <input
                id="blog-search"
                type="search"
                value={query}
                placeholder={blogMessages.blogSearchPlaceholder}
                aria-label={blogMessages.blogSearchLabel}
                onChange={(event) => {
                  setQuery(event.target.value);
                  pushSearch(event.target.value);
                }}
                className="w-full rounded-2xl border border-line-strong bg-white/80 py-3 pe-4 ps-11 text-sm text-ink shadow-sm placeholder:text-muted/60 focus:outline-2 focus:outline-mint-700"
              />
              <span aria-hidden="true" className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" className="h-4 w-4">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
              </span>
            </div>
            <p className="text-xs text-muted">
              {initialTotal.toLocaleString("fa-IR")} مقاله
              {activeTag ? ` در برچسب «${activeTag}»` : ""}
            </p>
          </div>
        </div>
      </div>

      {initialTags.length > 0 ? (
        <nav aria-label={blogMessages.blogTagsLabel} className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-paper px-4 py-3 shadow-card">
          <span className="text-caption font-bold text-muted">برچسب‌ها:</span>
          <Link
            href="/blog"
            aria-current={activeTag ? undefined : "page"}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              activeTag
                ? "border border-line bg-paper text-muted hover:border-ink/25 hover:text-ink"
                : "bg-ink text-paper shadow"
            }`}
          >
            {blogMessages.blogTagAll}
          </Link>
          {initialTags.map((tag) => {
            const isActive = tag.slug === activeTag;

            return (
              <Link
                key={tag.slug}
                href={`/blog/tag/${encodeURIComponent(tag.slug)}`}
                aria-current={isActive ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? "bg-ink text-paper shadow"
                    : "border border-line bg-paper text-muted hover:border-ink/25 hover:text-ink"
                }`}
              >
                {tag.name}
                {typeof tag.count === "number" ? (
                  <span
                    aria-hidden="true"
                    dir="ltr"
                    className={`rounded-full px-1.5 text-2xs font-bold ${isActive ? "bg-paper/20 text-paper" : "bg-canvas text-muted"}`}
                  >
                    {tag.count.toLocaleString("fa-IR")}
                  </span>
                ) : null}
              </Link>
            );
          })}
        </nav>
      ) : null}

      {isPending ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-mint-600" />
          {blogMessages.blogLoading}
        </p>
      ) : null}

      {loadError ? (
        <Alert
          className="p-5 shadow-card"
          action={
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                router.refresh();
              }}
            >
              {blogMessages.blogRetry}
            </Button>
          }
        >
          {blogMessages.blogLoadError}
        </Alert>
      ) : null}

      {initialPosts.length === 0 && !loadError && !isPending ? (
        <div className="rounded-2xl border border-dashed border-line-strong bg-paper p-8 text-center shadow-card">
          <p className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas text-xl" aria-hidden="true">📝</p>
          <p className="mt-3 text-sm font-bold text-ink">{blogMessages.blogEmpty}</p>
          <p className="mt-1 text-xs leading-6 text-muted">عبارت دیگری را جست‌وجو کنید یا برچسب دیگری را انتخاب کنید.</p>
          <Link href="/blog" className="btn-secondary mx-auto mt-4 w-fit px-4 py-2 text-xs">
            {blogMessages.blogTagAll}
          </Link>
        </div>
      ) : null}

      <ul className="grid gap-4 md:grid-cols-2">
        {initialPosts.map((post) => (
          <li
            key={post.slug}
            className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-paper shadow-card transition-all hover:-translate-y-0.5 hover:border-mint-300 hover:shadow-float"
          >
            {post.coverImageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={post.coverImageUrl}
                alt=""
                aria-hidden="true"
                loading="lazy"
                className="h-40 w-full object-cover"
              />
            ) : (
              <div aria-hidden="true" className="relative h-28 w-full overflow-hidden bg-gradient-to-bl from-mint-100 via-canvas to-paper">
                {/* Decorative ornament: physical left/right offsets are intentional (visual composition, not layout). */}
                <div className="absolute -left-6 top-1/2 h-24 w-24 -translate-y-1/2 rounded-full bg-mint-200/70" />
                <div className="absolute left-14 top-1/2 h-16 w-16 -translate-y-1/2 rounded-full border border-ink/10" />
                <div className="absolute bottom-3 right-4 font-black italic text-line-strong" dir="ltr">S</div>
              </div>
            )}
            <article className="flex flex-1 flex-col space-y-3 p-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-caption text-muted">
                {post.publishedAt ? (
                  <time dateTime={post.publishedAt} aria-label={blogMessages.blogPublishedAt}>
                    {formatBlogDate(post.publishedAt)}
                  </time>
                ) : null}
                {post.authorName ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-mint-100 text-2xs font-black text-mint-800">
                      {post.authorName.trim().charAt(0)}
                    </span>
                    {post.authorName}
                  </span>
                ) : null}
              </div>
              <h2 className="text-lg font-black leading-8 text-ink">
                <Link href={`/blog/${post.slug}`} className="inline-flex min-h-11 items-center transition-colors group-hover:text-mint-800">
                  {post.title}
                </Link>
              </h2>
              {post.excerpt ? (
                <p className="line-clamp-2 text-body leading-7 text-muted">{post.excerpt}</p>
              ) : null}
              {post.tags.length > 0 ? (
                <span className="inline-flex flex-wrap gap-1.5">
                  {post.tags.map((tag) => (
                    <Link
                      key={tag.slug}
                      href={`/blog/tag/${encodeURIComponent(tag.slug)}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-line bg-canvas/60 px-2.5 py-0.5 text-caption font-semibold text-muted transition-colors hover:border-ink/25 hover:text-ink"
                    >
                      {tag.name}
                    </Link>
                  ))}
                </span>
              ) : null}
              <div className="mt-auto pt-2">
                <Link
                  href={`/blog/${post.slug}`}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-mint-800 transition-colors hover:text-ink"
                >
                  {blogMessages.blogReadMore}
                  <span aria-hidden="true">←</span>
                </Link>
              </div>
            </article>
          </li>
        ))}
      </ul>

      {totalPages > 1 ? (
        <nav
          aria-label={blogMessages.blogTitle}
          className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-paper px-4 py-3 shadow-card"
        >
          {page > 1 ? (
            <Link
              href={buildBlogHref(basePath, {
                q: searchParams.q,
                tag: queryTag,
                page: page - 1,
              })}
              className="btn-secondary px-4 py-2 text-xs"
            >
              {`‹ ${page - 1}`}
            </Link>
          ) : (
            <span />
          )}
          <p className="text-xs font-semibold text-muted">
            {`صفحه ${page.toLocaleString("fa-IR")} از ${totalPages.toLocaleString("fa-IR")}`}
          </p>
          {page < totalPages ? (
            <Link
              href={buildBlogHref(basePath, {
                q: searchParams.q,
                tag: queryTag,
                page: page + 1,
              })}
              className="btn-secondary px-4 py-2 text-xs"
            >
              {`${page + 1} ›`}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </section>
  );
}
