import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SubscriptionStatus, UserRole } from '@prisma/client';
import * as argon2 from 'argon2';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { BLOG_CONTENT_MAX_LENGTH } from '../src/modules/blog/blog.dto';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import { RedisService } from '../src/infra/redis/redis.service';

const TEST_EMAIL_PREFIX = 'blog-e2e-';
const TEST_SLUG_PREFIX = 'blog-e2e-post';
const PASSWORD = 'CorrectHorse123!';
const DAY_IN_MS = 24 * 60 * 60 * 1000;

describe('Blog (e2e, real Postgres)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const runId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let adminToken: string;
  let userToken: string;
  let postId: string;
  const slug = `${TEST_SLUG_PREFIX}-${runId}`;

  async function login(email: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password: PASSWORD });

    if (response.status !== 200) {
      throw new Error(`login failed: ${JSON.stringify(response.body)}`);
    }

    return response.body.accessToken as string;
  }

  async function createUser(label: string, role: UserRole): Promise<string> {
    const email = `${TEST_EMAIL_PREFIX}${label}-${runId}@example.com`;
    const passwordHash = await argon2.hash(PASSWORD);
    const now = new Date();
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role,
        emailVerifiedAt: new Date(),
      },
    });
    await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: 'free',
        planName: 'Free',
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * DAY_IN_MS),
      },
    });
    return email;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn(() => ({
          xlen: jest.fn().mockResolvedValue(0),
        })),
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    app.useLogger(false);
    await app.init();

    prisma = app.get(PrismaService);

    const adminEmail = await createUser('admin', UserRole.ADMIN);
    const userEmail = await createUser('user', UserRole.USER);
    adminToken = await login(adminEmail);
    userToken = await login(userEmail);
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.blogPostTag.deleteMany({
        where: {
          post: { slug: { startsWith: TEST_SLUG_PREFIX } },
        },
      });
      await prisma.blogPost.deleteMany({
        where: { slug: { startsWith: TEST_SLUG_PREFIX } },
      });
      await prisma.user.deleteMany({
        where: { email: { startsWith: TEST_EMAIL_PREFIX } },
      });
    }
    if (app) {
      await app.close();
    }
  });

  it('serves an empty public list before publishing', async () => {
    const response = await request(app.getHttpServer()).get(
      `/api/blog/posts?q=${runId}-nothing-matches`,
    );

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(0);
    expect(response.body.posts).toEqual([]);
  });

  it('rejects admin creation without credentials', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .send({ title: 'x', slug, content: 'y' });

    expect(response.status).toBe(401);
  });

  it('rejects admin creation for non-admin users', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ title: 'x', slug, content: 'y' });

    expect(response.status).toBe(403);
  });

  it('creates, publishes and serves a post end to end', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'E2E Post',
        slug,
        content: 'hello e2e world',
        excerpt: 'e2e excerpt',
        status: 'PUBLISHED',
      });

    expect(created.status).toBe(201);
    expect(created.body.post.slug).toBe(slug);
    postId = created.body.post.id as string;

    const listed = await request(app.getHttpServer()).get(
      '/api/blog/posts?limit=50',
    );
    expect(listed.status).toBe(200);
    expect(listed.body.total).toBeGreaterThanOrEqual(3);
    expect(
      (listed.body.posts as Array<{ slug: string }>).some(
        (post) => post.slug === slug,
      ),
    ).toBe(true);
    const listedPost = (
      listed.body.posts as Array<{ slug: string; content?: string }>
    ).find((post) => post.slug === slug);
    expect(listedPost).not.toHaveProperty('content');

    const detail = await request(app.getHttpServer()).get(
      `/api/blog/posts/${slug}`,
    );
    expect(detail.status).toBe(200);
    expect(detail.body.post.id).toBe(postId);
    expect(detail.body.post.content).toBe('hello e2e world');

    const missing = await request(app.getHttpServer()).get(
      `/api/blog/posts/${slug}-missing`,
    );
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects duplicate slugs with 409', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Dup', slug, content: 'dup content' });

    expect(response.status).toBe(409);
  });

  it('updates and deletes a post with audit', async () => {
    const oversizedContent = await request(app.getHttpServer())
      .patch(`/api/admin/blog/posts/${postId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ content: 'a'.repeat(BLOG_CONTENT_MAX_LENGTH + 1) });

    expect(oversizedContent.status).toBe(400);

    const updated = await request(app.getHttpServer())
      .patch(`/api/admin/blog/posts/${postId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'E2E Post Updated' });

    expect(updated.status).toBe(200);
    expect(updated.body.post.title).toBe('E2E Post Updated');

    const updateAudit = await prisma.adminAuditLog.findMany({
      where: {
        action: 'BLOG_POST_UPDATED',
        targetType: 'BLOG',
        targetId: postId,
      },
    });
    expect(updateAudit.length).toBeGreaterThanOrEqual(1);

    // Unknown keys are rejected: slug is immutable via PATCH.
    const withSlug = await request(app.getHttpServer())
      .patch(`/api/admin/blog/posts/${postId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'E2E Post Updated', slug: 'other-slug' });

    expect(withSlug.status).toBe(400);

    const deleted = await request(app.getHttpServer())
      .delete(`/api/admin/blog/posts/${postId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(deleted.status).toBe(204);

    const deleteAudit = await prisma.adminAuditLog.findMany({
      where: {
        action: 'BLOG_POST_DELETED',
        targetType: 'BLOG',
        targetId: postId,
      },
    });
    expect(deleteAudit.length).toBeGreaterThanOrEqual(1);

    const gone = await request(app.getHttpServer())
      .patch(`/api/admin/blog/posts/${postId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'gone' });

    expect(gone.status).toBe(404);
  });

  it('rejects unknown tag slugs instead of dropping them', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Bad Tag Post',
        slug: `${TEST_SLUG_PREFIX}-bad-tag-${runId}`,
        content: 'content',
        tags: ['no-such-tag'],
      });

    expect(response.status).toBe(400);
  });

  it('validates slug shape and pagination bounds', async () => {
    const badSlug = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: 'Bad', slug: 'INVALID SLUG!', content: 'x' });

    expect(badSlug.status).toBe(400);

    const badPage = await request(app.getHttpServer()).get(
      '/api/blog/posts?limit=999',
    );
    expect(badPage.status).toBe(400);

    const badOffset = await request(app.getHttpServer()).get(
      '/api/blog/posts?offset=10001',
    );
    expect(badOffset.status).toBe(400);

    const badAdminOffset = await request(app.getHttpServer())
      .get('/api/admin/blog/posts?offset=10001')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(badAdminOffset.status).toBe(400);

    const oversizedContent = await request(app.getHttpServer())
      .post('/api/admin/blog/posts')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        title: 'Too long',
        slug: `${TEST_SLUG_PREFIX}-too-long-${runId}`,
        content: 'a'.repeat(BLOG_CONTENT_MAX_LENGTH + 1),
      });
    expect(oversizedContent.status).toBe(400);
  });
});
