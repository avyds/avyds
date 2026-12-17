export interface BlogTagView {
  id: string;
  slug: string;
  name: string;
  count?: number;
}

export interface BlogPostView {
  id: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  coverImageUrl: string | null;
  authorId: string | null;
  authorName: string | null;
  status: string;
  publishedAt: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: string;
  updatedAt: string;
  tags: BlogTagView[];
}

/** List endpoints omit the Markdown body; fetch the post by slug for it. */
export type BlogPostListItem = Omit<BlogPostView, "content">;

export interface BlogListResponse {
  posts: BlogPostListItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface BlogTagsResponse {
  tags: BlogTagView[];
}
