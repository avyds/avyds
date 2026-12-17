import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  BLOG_CONTENT_MAX_LENGTH,
  BLOG_OFFSET_MAX,
  BlogAdminListQueryDto,
  BlogListQueryDto,
  CreateBlogPostDto,
  UpdateBlogPostDto,
} from './blog.dto';

async function invalidProperties<T extends object>(
  dtoClass: new () => T,
  payload: Record<string, unknown>,
): Promise<string[]> {
  const errors = await validate(plainToInstance(dtoClass, payload));
  return errors.map((error) => error.property);
}

const validCreate = {
  title: 'Hello',
  slug: 'hello-world',
  content: 'body',
};

describe('blog DTO bounds', () => {
  describe('offset', () => {
    it('accepts the maximum offset on the public list DTO', async () => {
      await expect(
        invalidProperties(BlogListQueryDto, { offset: BLOG_OFFSET_MAX }),
      ).resolves.toEqual([]);
    });

    it.each([
      ['the public list DTO', BlogListQueryDto],
      ['the admin list DTO', BlogAdminListQueryDto],
    ])('rejects oversized and negative offsets on %s', async (_name, dto) => {
      await expect(
        invalidProperties(dto, { offset: BLOG_OFFSET_MAX + 1 }),
      ).resolves.toContain('offset');
      await expect(invalidProperties(dto, { offset: -1 })).resolves.toContain(
        'offset',
      );
    });

    it('accepts the maximum offset on the admin list DTO', async () => {
      await expect(
        invalidProperties(BlogAdminListQueryDto, { offset: BLOG_OFFSET_MAX }),
      ).resolves.toEqual([]);
    });
  });

  describe('content', () => {
    it('accepts content at the maximum length on create and update', async () => {
      const content = 'a'.repeat(BLOG_CONTENT_MAX_LENGTH);

      await expect(
        invalidProperties(CreateBlogPostDto, { ...validCreate, content }),
      ).resolves.toEqual([]);
      await expect(
        invalidProperties(UpdateBlogPostDto, { content }),
      ).resolves.toEqual([]);
    });

    it('rejects content over the maximum length on create and update', async () => {
      const content = 'a'.repeat(BLOG_CONTENT_MAX_LENGTH + 1);

      await expect(
        invalidProperties(CreateBlogPostDto, { ...validCreate, content }),
      ).resolves.toContain('content');
      await expect(
        invalidProperties(UpdateBlogPostDto, { content }),
      ).resolves.toContain('content');
    });

    it('rejects empty content on create and update', async () => {
      await expect(
        invalidProperties(CreateBlogPostDto, { ...validCreate, content: '' }),
      ).resolves.toContain('content');
      await expect(
        invalidProperties(UpdateBlogPostDto, { content: '' }),
      ).resolves.toContain('content');
    });
  });

  it('keeps title, excerpt and slug bounds', async () => {
    await expect(
      invalidProperties(CreateBlogPostDto, {
        ...validCreate,
        title: 't'.repeat(201),
      }),
    ).resolves.toContain('title');
    await expect(
      invalidProperties(CreateBlogPostDto, {
        ...validCreate,
        excerpt: 'e'.repeat(501),
      }),
    ).resolves.toContain('excerpt');
    await expect(
      invalidProperties(CreateBlogPostDto, {
        ...validCreate,
        slug: 'Bad Slug',
      }),
    ).resolves.toContain('slug');
    await expect(
      invalidProperties(UpdateBlogPostDto, { excerpt: 'e'.repeat(501) }),
    ).resolves.toContain('excerpt');
  });
});
