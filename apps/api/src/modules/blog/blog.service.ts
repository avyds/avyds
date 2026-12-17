import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, type BlogPost, type BlogTag } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AdminAuditService } from '../../modules/admin/audit/admin-audit.service';
import type { AuditActor } from '../../modules/admin/audit/admin-audit.service';
import { BLOG_SLUG_PATTERN } from './blog.dto';
import { isUniqueConstraintError } from './blog.errors';
import type {
  CreateBlogPostDto,
  CreateBlogTagDto,
  UpdateBlogPostDto,
} from './blog.dto';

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
  publishedAt: Date | null;
  seoTitle: string | null;
  seoDescription: string | null;
  createdAt: Date;
  updatedAt: Date;
  tags: { id: string; slug: string; name: string }[];
}

/** List responses carry metadata only; the full body is served by detail. */
export type BlogPostListView = Omit<BlogPostView, 'content'>;

function toView(post: BlogPost & { tags: { tag: BlogTag }[] }): BlogPostView {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    content: post.content,
    coverImageUrl: post.coverImageUrl,
    authorId: post.authorId,
    authorName: post.authorName,
    status: post.status,
    publishedAt: post.publishedAt,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    tags: post.tags.map((t) => ({
      id: t.tag.id,
      slug: t.tag.slug,
      name: t.tag.name,
    })),
  };
}

const postInclude = { tags: { include: { tag: true } } };

/**
 * Explicit projection for list endpoints: everything the cards, RSS feed and
 * admin table need, but never the (potentially large) Markdown body.
 */
const postListSelect = {
  id: true,
  slug: true,
  title: true,
  excerpt: true,
  coverImageUrl: true,
  authorId: true,
  authorName: true,
  status: true,
  publishedAt: true,
  seoTitle: true,
  seoDescription: true,
  createdAt: true,
  updatedAt: true,
  tags: { select: { tag: { select: { id: true, slug: true, name: true } } } },
} satisfies Prisma.BlogPostSelect;

type BlogPostListRow = Prisma.BlogPostGetPayload<{
  select: typeof postListSelect;
}>;

function toListView(post: BlogPostListRow): BlogPostListView {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    excerpt: post.excerpt,
    coverImageUrl: post.coverImageUrl,
    authorId: post.authorId,
    authorName: post.authorName,
    status: post.status,
    publishedAt: post.publishedAt,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
    tags: post.tags.map((t) => t.tag),
  };
}

@Injectable()
export class BlogService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AdminAuditService,
  ) {}

  async listPublished(params: {
    limit: number;
    offset: number;
    tag?: string;
    q?: string;
  }): Promise<{ posts: BlogPostListView[]; total: number }> {
    const where: Prisma.BlogPostWhereInput = { status: 'PUBLISHED' };
    if (params.tag) {
      where.tags = { some: { tag: { slug: params.tag } } };
    }
    if (params.q) {
      where.OR = [
        { title: { contains: params.q, mode: 'insensitive' } },
        { excerpt: { contains: params.q, mode: 'insensitive' } },
      ];
    }
    const [posts, total] = await Promise.all([
      this.prisma.blogPost.findMany({
        where,
        orderBy: { publishedAt: 'desc' },
        take: params.limit,
        skip: params.offset,
        select: postListSelect,
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { posts: posts.map(toListView), total };
  }

  async getById(id: string): Promise<BlogPostView | null> {
    const post = await this.prisma.blogPost.findUnique({
      where: { id },
      include: postInclude,
    });
    if (!post) return null;
    return toView(post);
  }

  async getBySlug(
    slug: string,
    publishedOnly = true,
  ): Promise<BlogPostView | null> {
    const post = await this.prisma.blogPost.findUnique({
      where: { slug },
      include: postInclude,
    });
    if (!post) return null;
    if (publishedOnly && post.status !== 'PUBLISHED') return null;
    return toView(post);
  }

  async listTags(): Promise<
    { id: string; slug: string; name: string; count: number }[]
  > {
    const tags = await this.prisma.blogTag.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            posts: { where: { post: { status: 'PUBLISHED' } } },
          },
        },
      },
    });
    return tags.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      count: t._count.posts,
    }));
  }

  async listAll(params: {
    limit: number;
    offset: number;
    status?: string;
  }): Promise<{ posts: BlogPostListView[]; total: number }> {
    const where: Prisma.BlogPostWhereInput = {};
    if (params.status) where.status = params.status as any;
    const [posts, total] = await Promise.all([
      this.prisma.blogPost.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: params.limit,
        skip: params.offset,
        select: postListSelect,
      }),
      this.prisma.blogPost.count({ where }),
    ]);
    return { posts: posts.map(toListView), total };
  }

  async create(
    dto: CreateBlogPostDto,
    authorId?: string,
    actor?: AuditActor,
    requestId?: string,
  ): Promise<BlogPostView> {
    const tagIds = await this.resolveTagIds(dto.tags ?? []);
    try {
      // The mutation and its audit row commit or roll back together: a failed
      // audit must never leave an unaudited (or half-applied) post behind.
      const post = await this.prisma.$transaction(async (tx) => {
        const created = await tx.blogPost.create({
          data: {
            title: dto.title,
            slug: dto.slug,
            excerpt: dto.excerpt ?? null,
            content: dto.content,
            coverImageUrl: dto.coverImageUrl ?? null,
            authorId: authorId ?? null,
            authorName: dto.authorName ?? null,
            status: (dto.status ?? 'DRAFT') as any,
            publishedAt: dto.status === 'PUBLISHED' ? new Date() : null,
            seoTitle: dto.seoTitle ?? null,
            seoDescription: dto.seoDescription ?? null,
            tags: {
              create: tagIds.map((tagId) => ({ tagId })),
            },
          },
          include: postInclude,
        });

        if (actor && this.audit) {
          await this.audit.record(
            {
              actor,
              action: 'BLOG_POST_CREATED',
              targetType: 'BLOG',
              targetId: created.id,
              metadata: { slug: created.slug, status: created.status },
              requestId,
            },
            tx,
          );
        }

        return created;
      });
      return toView(post);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'blog post slug already exists',
        });
      }
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateBlogPostDto,
    actor?: AuditActor,
    requestId?: string,
  ): Promise<BlogPostView> {
    const existing = await this.prisma.blogPost.findUnique({
      where: { id },
      select: { id: true, publishedAt: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'blog post not found',
      });
    }
    const data: Prisma.BlogPostUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.excerpt !== undefined) data.excerpt = dto.excerpt;
    if (dto.content !== undefined) data.content = dto.content;
    if (dto.coverImageUrl !== undefined) data.coverImageUrl = dto.coverImageUrl;
    if (dto.authorName !== undefined) data.authorName = dto.authorName;
    if (dto.seoTitle !== undefined) data.seoTitle = dto.seoTitle;
    if (dto.seoDescription !== undefined)
      data.seoDescription = dto.seoDescription;
    if (dto.status !== undefined) {
      data.status = dto.status;
      if (dto.status === 'PUBLISHED' && !existing.publishedAt) {
        data.publishedAt = new Date();
      }
    }

    const tagIds =
      dto.tags !== undefined ? await this.resolveTagIds(dto.tags) : undefined;

    // Tag replacement, the post update and the audit row share one
    // transaction; an audit failure rolls the whole edit back.
    const post = await this.prisma.$transaction(async (tx) => {
      if (tagIds !== undefined) {
        await tx.blogPostTag.deleteMany({ where: { postId: id } });
        if (tagIds.length > 0) {
          await tx.blogPostTag.createMany({
            data: tagIds.map((tagId) => ({ postId: id, tagId })),
            skipDuplicates: true,
          });
        }
      }

      const updated = await tx.blogPost.update({
        where: { id },
        data,
        include: postInclude,
      });

      if (actor && this.audit) {
        await this.audit.record(
          {
            actor,
            action:
              dto.status === 'PUBLISHED'
                ? 'BLOG_POST_PUBLISHED'
                : 'BLOG_POST_UPDATED',
            targetType: 'BLOG',
            targetId: id,
            metadata: { slug: updated.slug, status: updated.status },
            requestId,
          },
          tx,
        );
      }

      return updated;
    });

    return toView(post);
  }

  async delete(
    id: string,
    actor?: AuditActor,
    requestId?: string,
  ): Promise<void> {
    const existing = await this.prisma.blogPost.findUnique({
      where: { id },
      select: { slug: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'blog post not found',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.blogPost.delete({ where: { id } });

      if (actor && this.audit) {
        await this.audit.record(
          {
            actor,
            action: 'BLOG_POST_DELETED',
            targetType: 'BLOG',
            targetId: id,
            metadata: { slug: existing.slug },
            requestId,
          },
          tx,
        );
      }
    });
  }

  async createTag(
    dto: CreateBlogTagDto,
    actor?: AuditActor,
    requestId?: string,
  ): Promise<{ id: string; slug: string; name: string }> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const tag = await tx.blogTag.create({
          data: { slug: dto.slug, name: dto.name },
        });

        if (actor && this.audit) {
          await this.audit.record(
            {
              actor,
              action: 'BLOG_TAG_CREATED',
              targetType: 'BLOG',
              targetId: tag.id,
              metadata: { slug: tag.slug, name: tag.name },
              requestId,
            },
            tx,
          );
        }

        return { id: tag.id, slug: tag.slug, name: tag.name };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'blog tag slug already exists',
        });
      }
      throw error;
    }
  }

  async deleteTag(
    id: string,
    actor?: AuditActor,
    requestId?: string,
  ): Promise<void> {
    const existing = await this.prisma.blogTag.findUnique({
      where: { id },
      select: { slug: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'blog tag not found',
      });
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.blogTag.delete({ where: { id } });

      if (actor && this.audit) {
        await this.audit.record(
          {
            actor,
            action: 'BLOG_TAG_DELETED',
            targetType: 'BLOG',
            targetId: id,
            metadata: { slug: existing.slug },
            requestId,
          },
          tx,
        );
      }
    });
  }

  private async resolveTagIds(slugs: string[]): Promise<string[]> {
    const unique = [...new Set(slugs.map((slug) => slug.trim()))].filter(
      (slug) => slug.length > 0,
    );
    if (unique.length === 0) {
      return [];
    }
    for (const slug of unique) {
      if (!BLOG_SLUG_PATTERN.test(slug)) {
        throw new BadRequestException({
          code: 'INVALID_REQUEST',
          message: `invalid blog tag slug: ${slug}`,
        });
      }
    }
    const tags = await this.prisma.blogTag.findMany({
      where: { slug: { in: unique } },
      select: { id: true, slug: true },
    });
    const found = new Set(tags.map((tag) => tag.slug));
    const missing = unique.filter((slug) => !found.has(slug));
    if (missing.length > 0) {
      throw new BadRequestException({
        code: 'INVALID_REQUEST',
        message: `unknown blog tag: ${missing.join(', ')}`,
      });
    }
    return tags.map((tag) => tag.id);
  }
}
