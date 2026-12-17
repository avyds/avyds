import { PrismaService } from '../../infra/prisma/prisma.service';
import type { AdminAuditService } from '../admin/audit/admin-audit.service';
import { BlogService } from './blog.service';

const ACTOR = { id: 'admin-1', email: 'admin@example.com' };

function createPrismaMock() {
  const store: {
    posts: Array<Record<string, any>>;
    tags: Array<Record<string, any>>;
  } = { posts: [], tags: [] };

  const prisma = {
    store,
    blogPost: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(({ data }: { data: Record<string, any> }) => {
        const post = {
          id: `post-${store.posts.length + 1}`,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          updatedAt: new Date('2026-01-01T00:00:00.000Z'),
          ...data,
          tags: [],
        };
        store.posts.push(post);
        return post;
      }),
      update: jest.fn(({ where, data }: any) => {
        const post = store.posts.find((row) => row.id === where.id);
        if (!post) {
          throw new Error('post not found');
        }
        Object.assign(post, data, { updatedAt: new Date() });
        return post;
      }),
      delete: jest.fn(({ where }: any) => {
        const index = store.posts.findIndex((row) => row.id === where.id);
        if (index < 0) {
          throw new Error('post not found');
        }
        return store.posts.splice(index, 1)[0];
      }),
    },
    blogPostTag: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    blogTag: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(({ data }: { data: Record<string, any> }) => {
        const tag = { id: `tag-${store.tags.length + 1}`, ...data };
        store.tags.push(tag);
        return tag;
      }),
      delete: jest.fn(({ where }: any) => {
        const index = store.tags.findIndex((row) => row.id === where.id);
        return store.tags.splice(index, 1)[0];
      }),
    },
    $transaction: jest.fn(),
  };

  // Interactive transactions run against the same mock client. When the
  // callback throws, the in-memory store is restored, mirroring Postgres
  // rollback so tests can assert that no partial write survives.
  prisma.$transaction.mockImplementation(
    async (fn: (tx: typeof prisma) => Promise<unknown>) => {
      const snapshot = {
        posts: store.posts.map((post) => ({ ...post })),
        tags: store.tags.map((tag) => ({ ...tag })),
      };
      try {
        return await fn(prisma);
      } catch (error) {
        store.posts = snapshot.posts;
        store.tags = snapshot.tags;
        throw error;
      }
    },
  );

  return prisma;
}

type PrismaMock = ReturnType<typeof createPrismaMock>;

function makeListRow() {
  return {
    id: 'post-1',
    slug: 'hello-world',
    title: 'Hello',
    excerpt: 'short excerpt',
    coverImageUrl: null,
    authorId: null,
    authorName: 'Team',
    status: 'PUBLISHED',
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
    seoTitle: null,
    seoDescription: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
    tags: [{ tag: { id: 'tag-1', slug: 'btc', name: 'BTC' } }],
  };
}

describe('BlogService', () => {
  let prisma: PrismaMock;
  let service: BlogService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new BlogService(prisma as unknown as PrismaService);
  });

  it('lists published posts with pagination', async () => {
    prisma.blogPost.findMany.mockResolvedValue([]);
    prisma.blogPost.count.mockResolvedValue(0);

    await expect(
      service.listPublished({ limit: 10, offset: 0 }),
    ).resolves.toEqual({ posts: [], total: 0 });
    expect(prisma.blogPost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PUBLISHED' },
        take: 10,
        skip: 0,
      }),
    );
  });

  it('projects public list responses without the full content column', async () => {
    prisma.blogPost.findMany.mockResolvedValue([makeListRow()]);
    prisma.blogPost.count.mockResolvedValue(1);

    const result = await service.listPublished({ limit: 10, offset: 0 });

    expect(result.posts).toEqual([
      expect.objectContaining({
        id: 'post-1',
        slug: 'hello-world',
        excerpt: 'short excerpt',
        tags: [{ id: 'tag-1', slug: 'btc', name: 'BTC' }],
      }),
    ]);
    expect(result.posts[0]).not.toHaveProperty('content');
    expect(prisma.blogPost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ excerpt: true, title: true }),
      }),
    );
    const select = prisma.blogPost.findMany.mock.calls[0][0].select;
    expect(select.content).toBeUndefined();
  });

  it('projects admin list responses without the full content column', async () => {
    prisma.blogPost.findMany.mockResolvedValue([makeListRow()]);
    prisma.blogPost.count.mockResolvedValue(1);

    const result = await service.listAll({ limit: 10, offset: 0 });

    expect(result.posts[0]).not.toHaveProperty('content');
    const select = prisma.blogPost.findMany.mock.calls[0][0].select;
    expect(select.content).toBeUndefined();
  });

  it('filters published posts by tag and query', async () => {
    prisma.blogPost.findMany.mockResolvedValue([]);
    prisma.blogPost.count.mockResolvedValue(0);

    await service.listPublished({ limit: 5, offset: 10, tag: 'ta', q: 'btc' });

    expect(prisma.blogPost.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PUBLISHED',
          tags: { some: { tag: { slug: 'ta' } } },
        }),
      }),
    );
  });

  it('returns null for unknown slug', async () => {
    prisma.blogPost.findUnique.mockResolvedValue(null);

    await expect(service.getBySlug('nope')).resolves.toBeNull();
  });

  it('hides drafts from public lookup', async () => {
    prisma.blogPost.findUnique.mockResolvedValue({
      status: 'DRAFT',
      tags: [],
    });

    await expect(service.getBySlug('draft', true)).resolves.toBeNull();
  });

  it('throws NOT_FOUND when updating a missing post', async () => {
    prisma.blogPost.findUnique.mockResolvedValue(null);

    await expect(service.update('missing', {})).rejects.toMatchObject({
      status: 404,
    });
  });

  it('throws NOT_FOUND when deleting a missing post', async () => {
    prisma.blogPost.findUnique.mockResolvedValue(null);

    await expect(service.delete('missing')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('throws NOT_FOUND when deleting a missing tag', async () => {
    prisma.blogTag.findUnique.mockResolvedValue(null);

    await expect(service.deleteTag('missing')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('rejects unknown tag slugs instead of dropping them', async () => {
    prisma.blogTag.findMany.mockResolvedValue([]);

    await expect(
      service.create({ title: 't', slug: 's', content: 'c', tags: ['nope'] }),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.blogPost.create).not.toHaveBeenCalled();
  });

  it('rejects malformed tag slugs', async () => {
    await expect(
      service.create({
        title: 't',
        slug: 's',
        content: 'c',
        tags: ['INVALID SLUG!'],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('counts only published posts in tag counts', async () => {
    prisma.blogTag.findMany.mockResolvedValue([
      { id: 'tag-1', slug: 'btc', name: 'BTC', _count: { posts: 2 } },
    ]);

    await expect(service.listTags()).resolves.toEqual([
      { id: 'tag-1', slug: 'btc', name: 'BTC', count: 2 },
    ]);
    expect(prisma.blogTag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: {
          _count: {
            select: {
              posts: { where: { post: { status: 'PUBLISHED' } } },
            },
          },
        },
      }),
    );
  });

  describe('audit atomicity', () => {
    function makeAudit() {
      return { record: jest.fn().mockResolvedValue(undefined) };
    }

    function createService(audit: ReturnType<typeof makeAudit>) {
      return new BlogService(
        prisma as unknown as PrismaService,
        audit as unknown as AdminAuditService,
      );
    }

    it('commits the created post and its audit row together', async () => {
      const audit = makeAudit();

      const post = await createService(audit).create(
        { title: 'Hello', slug: 'hello', content: 'body' },
        'author-1',
        ACTOR,
        'req-1',
      );

      expect(post.slug).toBe('hello');
      expect(prisma.store.posts).toHaveLength(1);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BLOG_POST_CREATED',
          targetId: post.id,
          metadata: { slug: 'hello', status: 'DRAFT' },
        }),
        prisma,
      );
    });

    it('rolls back the created post when the audit insert fails', async () => {
      const audit = makeAudit();
      audit.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(
        createService(audit).create(
          { title: 'Hello', slug: 'hello', content: 'body' },
          undefined,
          ACTOR,
        ),
      ).rejects.toThrow('audit unavailable');

      expect(prisma.store.posts).toHaveLength(0);
    });

    it('records the update audit inside the same transaction as the edit', async () => {
      prisma.store.posts.push({
        id: 'post-1',
        slug: 'hello',
        title: 'Old',
        status: 'DRAFT',
        publishedAt: null,
        tags: [],
      });
      prisma.blogPost.findUnique.mockResolvedValue({
        id: 'post-1',
        publishedAt: null,
      });
      prisma.blogTag.findMany.mockResolvedValue([{ id: 'tag-1', slug: 'btc' }]);
      const audit = makeAudit();

      const updated = await createService(audit).update(
        'post-1',
        { title: 'New', tags: ['btc'] },
        ACTOR,
        'req-1',
      );

      expect(updated.title).toBe('New');
      expect(prisma.store.posts[0].title).toBe('New');
      expect(prisma.blogPostTag.deleteMany).toHaveBeenCalledWith({
        where: { postId: 'post-1' },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BLOG_POST_UPDATED',
          targetId: 'post-1',
        }),
        prisma,
      );
    });

    it('rolls back the edit and tag replacement when the audit insert fails', async () => {
      prisma.store.posts.push({
        id: 'post-1',
        slug: 'hello',
        title: 'Old',
        status: 'DRAFT',
        publishedAt: null,
        tags: [],
      });
      prisma.blogPost.findUnique.mockResolvedValue({
        id: 'post-1',
        publishedAt: null,
      });
      prisma.blogTag.findMany.mockResolvedValue([{ id: 'tag-1', slug: 'btc' }]);
      const audit = makeAudit();
      audit.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(
        createService(audit).update(
          'post-1',
          { title: 'New', tags: ['btc'] },
          ACTOR,
        ),
      ).rejects.toThrow('audit unavailable');

      expect(prisma.store.posts[0].title).toBe('Old');
    });

    it('rolls back the delete when the audit insert fails', async () => {
      prisma.store.posts.push({ id: 'post-1', slug: 'hello', tags: [] });
      prisma.blogPost.findUnique.mockResolvedValue({ slug: 'hello' });
      const audit = makeAudit();
      audit.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(
        createService(audit).delete('post-1', ACTOR),
      ).rejects.toThrow('audit unavailable');

      expect(prisma.store.posts).toHaveLength(1);
    });

    it('rolls back a created tag when the audit insert fails', async () => {
      const audit = makeAudit();
      audit.record.mockRejectedValue(new Error('audit unavailable'));

      await expect(
        createService(audit).createTag({ slug: 'btc', name: 'BTC' }, ACTOR),
      ).rejects.toThrow('audit unavailable');

      expect(prisma.store.tags).toHaveLength(0);
    });
  });
});
