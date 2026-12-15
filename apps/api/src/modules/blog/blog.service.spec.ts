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
