import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BlogList } from "@/components/blog/blog-list";
import { BLOG_PAGE_SIZE, parsePage } from "@/lib/blog-query";
import {
  fallbackBlogList,
  fallbackBlogTags,
  fetchBlogListServer,
  fetchBlogTagsServer,
} from "@/lib/blog-api";
import { blogMessages } from "@/lib/blog-messages";

interface TagSearchParams {
  q?: string | string[];
  page?: string | string[];
}

// Fully dynamic: tags are admin-managed at runtime, so build-time
// generateStaticParams would go stale. Note: combining generateStaticParams
// with searchParams usage breaks the production render (DYNAMIC_SERVER_USAGE).
export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

// Cached per request: metadata + page each resolve the tag name, and the
// page fetches the tag list again — one upstream call total.
const resolveTagName = cache(
  async (slug: string): Promise<string | null> => {
    try {
      const tags = await fetchBlogTagsServer();
      return tags.find((tag) => tag.slug === slug)?.name ?? null;
    } catch {
      return (
        fallbackBlogTags().find((tag) => tag.slug === slug)?.name ?? null
      );
    }
  },
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ tag: string }>;
}): Promise<Metadata> {
  const { tag } = await params;
  const name = await resolveTagName(tag);

  if (!name) {
    return { title: blogMessages.blogTitle };
  }

  return { title: `${blogMessages.blogTitle} — ${name}` };
}

export default async function BlogTagPage({
  params,
  searchParams,
}: {
  params: Promise<{ tag: string }>;
  searchParams: Promise<TagSearchParams>;
}) {
  const { tag } = await params;
  const query = await searchParams;
  const tagName = await resolveTagName(tag);

  if (!tagName) {
    notFound();
  }

  const q = first(query.q)?.trim() || undefined;
  const page = parsePage(first(query.page));

  let posts = fallbackBlogList().posts.filter((post) =>
    post.tags.some((candidate) => candidate.slug === tag),
  );
  let total = posts.length;
  let tags = fallbackBlogTags();
  let loadError = false;

  try {
    const [list, tagList] = await Promise.all([
      fetchBlogListServer({
        limit: BLOG_PAGE_SIZE,
        offset: (page - 1) * BLOG_PAGE_SIZE,
        tag,
        q,
      }),
      fetchBlogTagsServer(),
    ]);

    posts = list.posts;
    total = list.total;
    tags = tagList;
  } catch {
    loadError = true;
  }

  return (
    <BlogList
      initialPosts={posts}
      initialTotal={total}
      initialTags={tags}
      searchParams={{
        ...(q ? { q } : {}),
        tag,
        page: String(page),
      }}
      loadError={loadError}
      basePath={`/blog/tag/${encodeURIComponent(tag)}`}
    />
  );
}
