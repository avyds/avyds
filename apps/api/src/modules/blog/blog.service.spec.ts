import { PrismaService } from '../../infra/prisma/prisma.service';
import { BlogService } from './blog.service';

function createPrismaMock() {
  return {
    blogPost: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    blogPostTag: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    blogTag: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
    },
  };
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
});
