/**
 * Pure blog-list helpers shared by server components (blog index / tag
 * pages) and the client `BlogList`. Kept in a server-safe module because
 * importing them from a `"use client"` file crashes SSR.
 */
export const BLOG_PAGE_SIZE = 10;
export const BLOG_SEARCH_DEBOUNCE_MS = 400;

export interface BlogListSearchParams {
  q?: string;
  tag?: string;
  page?: string;
}

export interface BlogQuery {
  q?: string;
  tag?: string;
  page?: number;
  limit?: number;
}

export function parsePage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const parsed = Number.parseInt(raw ?? "", 10);

  if (!Number.isFinite(parsed) || parsed < 1) {
    return 1;
  }

  return parsed;
}

export function buildBlogQuery(params: BlogQuery): string {
  const limit = params.limit ?? BLOG_PAGE_SIZE;
  const page = params.page !== undefined && params.page >= 1 ? params.page : 1;
  const search = new URLSearchParams();

  search.set("limit", String(limit));
  search.set("offset", String((page - 1) * limit));

  if (params.tag) {
    search.set("tag", params.tag);
  }

  if (params.q) {
    search.set("q", params.q);
  }

  return `?${search.toString()}`;
}

export function buildBlogHref(basePath: string, params: BlogQuery): string {
  const hasFilter =
    Boolean(params.q) ||
    Boolean(params.tag) ||
    (params.page !== undefined && params.page > 1);

  if (!hasFilter) {
    return basePath;
  }

  return `${basePath}${buildBlogQuery(params)}`;
}

// Pinned to UTC so the server (UTC) and every browser render the same Persian
// date text; an implicit local timezone caused React hydration error #418.
const blogDateFormatter = new Intl.DateTimeFormat("fa-IR", {
  calendar: "persian",
  timeZone: "UTC",
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

export function formatBlogDate(value: string | null): string {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return blogDateFormatter.format(date);
}
