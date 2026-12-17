import { apiFetch } from "./api-client";
import { blogPosts } from "./blog-data";
import type {
  BlogListResponse,
  BlogPostListItem,
  BlogPostView,
  BlogTagView,
  BlogTagsResponse,
} from "./blog-contracts";

export type {
  BlogListResponse,
  BlogPostListItem,
  BlogPostView,
  BlogTagView,
};

export interface ListBlogPostsOptions {
  limit?: number;
  offset?: number;
  tag?: string;
  q?: string;
  signal?: AbortSignal;
}

function toQueryString(options: ListBlogPostsOptions): string {
  const params = new URLSearchParams();

  if (options.limit !== undefined) {
    params.set("limit", String(options.limit));
  }

  if (options.offset !== undefined) {
    params.set("offset", String(options.offset));
  }

  if (options.tag) {
    params.set("tag", options.tag);
  }

  if (options.q) {
    params.set("q", options.q);
  }

  return params.toString();
}

function withSignal(signal?: AbortSignal): { signal?: AbortSignal } {
  return signal ? { signal } : {};
}

/**
 * Client-side blog API. Uses the same-origin `/api` proxy from
 * `api-client.ts` (see `next.config.ts` rewrites in development).
 */
export async function listBlogPosts(
  options: ListBlogPostsOptions = {},
): Promise<BlogListResponse> {
  const query = toQueryString(options);
  const path = `/blog/posts${query ? `?${query}` : ""}`;

  return apiFetch<BlogListResponse>(path, withSignal(options.signal));
}

export async function getBlogPost(
  slug: string,
  signal?: AbortSignal,
): Promise<BlogPostView> {
  const response = await apiFetch<{ post: BlogPostView }>(
    `/blog/posts/${encodeURIComponent(slug)}`,
    withSignal(signal),
  );

  return response.post;
}

export async function listBlogTags(
  signal?: AbortSignal,
): Promise<BlogTagView[]> {
  const response = await apiFetch<BlogTagsResponse>(
    "/blog/tags",
    withSignal(signal),
  );

  return response.tags;
}

const SERVER_REVALIDATE_SECONDS = 60;

function serverBaseUrl(): string {
  // Inside the web container the API is reachable as api:3001 over
  // frontend-net; API_PROXY_TARGET is the local-dev default. Plain
  // `localhost` never works from inside the container.
  return (
    process.env.API_INTERNAL_URL ??
    process.env.API_PROXY_TARGET ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
}

async function serverGet<T>(path: string): Promise<T> {
  const response = await fetch(`${serverBaseUrl()}${path}`, {
    next: { revalidate: SERVER_REVALIDATE_SECONDS },
  });

  if (!response.ok) {
    throw new Error(`blog API request failed: ${response.status}`);
  }

  return (await response.json()) as T;
}

/**
 * Server-component blog API. Fetches the NestJS API directly with an
 * absolute URL so it works during SSR/prerendering, cached for 60s.
 */
export async function fetchBlogListServer(
  options: ListBlogPostsOptions = {},
): Promise<BlogListResponse> {
  const query = toQueryString(options);

  return serverGet<BlogListResponse>(
    `/api/blog/posts${query ? `?${query}` : ""}`,
  );
}

export async function fetchBlogPostServer(
  slug: string,
): Promise<BlogPostView | null> {
  const response = await fetch(
    `${serverBaseUrl()}/api/blog/posts/${encodeURIComponent(slug)}`,
    { next: { revalidate: SERVER_REVALIDATE_SECONDS } },
  );

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(`blog API request failed: ${response.status}`);
  }

  const body = (await response.json()) as { post: BlogPostView };

  return body.post;
}

export async function fetchBlogTagsServer(): Promise<BlogTagView[]> {
  const response = await serverGet<BlogTagsResponse>("/api/blog/tags");

  return response.tags;
}

function toFallbackTag(tag: { slug: string; name: string }): BlogTagView {
  return { id: tag.slug, slug: tag.slug, name: tag.name };
}

function toFallbackPostView(
  post: (typeof blogPosts)[number],
): BlogPostView {
  return {
    id: post.slug,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    content: post.content,
    coverImageUrl: null,
    authorId: null,
    authorName: null,
    status: "PUBLISHED",
    publishedAt: post.publishedAt,
    seoTitle: null,
    seoDescription: null,
    createdAt: post.publishedAt,
    updatedAt: post.publishedAt,
    tags: post.tags.map(toFallbackTag),
  };
}

/**
 * Static fallback views so `npm run build` never fails when the API/DB
 * is unreachable. Used only after a server fetch throws.
 */
export function fallbackBlogList(): BlogListResponse {
  const posts = blogPosts.map(toFallbackPostView);

  return { posts, total: posts.length, limit: posts.length, offset: 0 };
}

export function fallbackBlogPost(slug: string): BlogPostView | null {
  const post = blogPosts.find((candidate) => candidate.slug === slug);

  return post ? toFallbackPostView(post) : null;
}

export function fallbackBlogTags(): BlogTagView[] {
  const seen = new Set<string>();
  const tags: BlogTagView[] = [];

  for (const post of blogPosts) {
    for (const tag of post.tags) {
      if (!seen.has(tag.slug)) {
        seen.add(tag.slug);
        tags.push(toFallbackTag(tag));
      }
    }
  }

  return tags;
}
