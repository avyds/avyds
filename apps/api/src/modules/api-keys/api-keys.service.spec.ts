import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  decodeKeysetCursor,
  encodeKeysetCursor,
} from '../../common/pagination/keyset-pagination';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { ApiKeysService } from './api-keys.service';
import { ListApiKeysQueryDto } from './dto/list-api-keys-query.dto';
import {
  API_KEY_MAX_PER_USER,
  API_KEY_PATTERN,
  type ApiKeyRecord,
  type CreatedApiKey,
} from './api-keys.types';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
const EMAIL = 't60-service@example.com';
const CREATED_AT = new Date('2026-11-16T10:00:00Z');
const PREFIX = 'a1b2c3d4e5f60718';
const SECRET = '0123456789abcdef'.repeat(4);

interface CreateArgs {
  data: {
    userId: string;
    name: string;
    prefix: string;
    secretHash: string;
  };
  select?: Record<string, boolean>;
}

interface PrismaMock {
  apiKey: {
    create: jest.Mock;
    count: jest.Mock;
    findMany: jest.Mock;
    findFirst: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
    updateMany: jest.Mock;
  };
  $queryRaw: jest.Mock;
  $transaction: jest.Mock;
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function createPrismaMock(): PrismaMock {
  const prisma: PrismaMock = {
    apiKey: {
      create: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    $queryRaw: jest.fn().mockResolvedValue([{ id: USER_ID }]),
    $transaction: jest.fn(),
  };

  prisma.$transaction.mockImplementation(
    (callback: (tx: PrismaMock) => Promise<unknown>) => callback(prisma),
  );

  return prisma;
}

function createService(prisma: PrismaMock): ApiKeysService {
  return new ApiKeysService(prisma as unknown as PrismaService);
}

function listQuery(
  overrides: Partial<ListApiKeysQueryDto> = {},
): ListApiKeysQueryDto {
  return { limit: 50, ...overrides };
}

function uniqueConstraintError(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    'Unique constraint failed on the fields: (`prefix`)',
    {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['prefix'] },
    },
  );
}

function makeRecord(overrides: Partial<ApiKeyRecord> = {}): ApiKeyRecord {
  return {
    id: 'key-1',
    name: 'cli',
    prefix: PREFIX,
    lastUsedAt: null,
    revokedAt: null,
    createdAt: CREATED_AT,
    ...overrides,
  };
}

function mockCreateFromArgs(prisma: PrismaMock): void {
  prisma.apiKey.create.mockImplementation((args: CreateArgs) =>
    Promise.resolve({
      id: 'key-1',
      name: args.data.name,
      prefix: args.data.prefix,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: CREATED_AT,
    }),
  );
}

function parseKey(key: string): { prefix: string; secret: string } {
  const match = API_KEY_PATTERN.exec(key);

  if (!match?.[1] || !match[2]) {
    throw new Error('generated key does not match the public format');
  }

  return { prefix: match[1], secret: match[2] };
}

describe('ApiKeysService', () => {
  it('generates a sgk key whose prefix matches the returned record', async () => {
    const prisma = createPrismaMock();
    mockCreateFromArgs(prisma);
    const service = createService(prisma);

    const created = await service.create(USER_ID, 'cli');
    const { prefix, secret } = parseKey(created.key);

    expect(prefix).toMatch(/^[a-f0-9]{16}$/);
    expect(secret).toMatch(/^[a-f0-9]{64}$/);
    expect(created.key).toBe(`sgk_${prefix}_${secret}`);
    expect(created.record.prefix).toBe(prefix);
  });

  it('stores only the SHA-256 hash of the secret and never the raw key', async () => {
    const prisma = createPrismaMock();
    mockCreateFromArgs(prisma);
    const service = createService(prisma);

    const created = await service.create(USER_ID, 'cli');
    const { secret } = parseKey(created.key);
    const args = prisma.apiKey.create.mock.calls[0]?.[0] as CreateArgs;

    expect(args.data).toEqual({
      userId: USER_ID,
      name: 'cli',
      prefix: created.record.prefix,
      secretHash: sha256(secret),
    });
    expect(args.data).not.toHaveProperty('key');
    expect(args.data).not.toHaveProperty('secret');
    expect(JSON.stringify(args.data)).not.toContain(secret);
    expect(args.select).toEqual({
      id: true,
      name: true,
      prefix: true,
      lastUsedAt: true,
      revokedAt: true,
      createdAt: true,
    });
    expect(args.select).not.toHaveProperty('secretHash');
  });

  it('retries with a new prefix after a unique constraint collision', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.create
      .mockRejectedValueOnce(uniqueConstraintError())
      .mockImplementation((args: CreateArgs) =>
        Promise.resolve({
          id: 'key-1',
          name: args.data.name,
          prefix: args.data.prefix,
          lastUsedAt: null,
          revokedAt: null,
          createdAt: CREATED_AT,
        }),
      );
    const service = createService(prisma);

    const created: CreatedApiKey = await service.create(USER_ID, 'cli');

    expect(prisma.apiKey.create).toHaveBeenCalledTimes(2);
    const firstArgs = prisma.apiKey.create.mock.calls[0]?.[0] as CreateArgs;
    const secondArgs = prisma.apiKey.create.mock.calls[1]?.[0] as CreateArgs;
    expect(firstArgs.data.prefix).not.toBe(secondArgs.data.prefix);
    expect(created.record.prefix).toBe(secondArgs.data.prefix);
  });

  it('fails after three prefix collisions without exposing generated material', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.create.mockRejectedValue(uniqueConstraintError());
    const service = createService(prisma);

    let caught: unknown;

    try {
      await service.create(USER_ID, 'cli');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(InternalServerErrorException);
    expect(prisma.apiKey.create).toHaveBeenCalledTimes(3);
    expect(
      JSON.stringify((caught as InternalServerErrorException).getResponse()),
    ).not.toContain('sgk_');
  });

  it('does not retry unrelated database errors', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.create.mockRejectedValue(new Error('database unavailable'));
    const service = createService(prisma);

    await expect(service.create(USER_ID, 'cli')).rejects.toThrow(
      'database unavailable',
    );
    expect(prisma.apiKey.create).toHaveBeenCalledTimes(1);
  });

  it('rejects the create that would exceed the per-user ceiling', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.count.mockResolvedValue(API_KEY_MAX_PER_USER);
    const service = createService(prisma);

    let caught: unknown;

    try {
      await service.create(USER_ID, 'cli');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toMatchObject({
      code: 'API_KEY_LIMIT_REACHED',
      details: { limit: API_KEY_MAX_PER_USER },
    });
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('allows the last slot below the ceiling', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.count.mockResolvedValue(API_KEY_MAX_PER_USER - 1);
    mockCreateFromArgs(prisma);
    const service = createService(prisma);

    await expect(service.create(USER_ID, 'cli')).resolves.toEqual(
      expect.objectContaining({ key: expect.stringMatching(API_KEY_PATTERN) }),
    );
    expect(prisma.apiKey.create).toHaveBeenCalledTimes(1);
  });

  it('counts every key row including revoked ones', async () => {
    const prisma = createPrismaMock();
    mockCreateFromArgs(prisma);
    const service = createService(prisma);

    await service.create(USER_ID, 'cli');

    expect(prisma.apiKey.count).toHaveBeenCalledWith({
      where: { userId: USER_ID },
    });
  });

  it('locks the user row before counting so concurrent creates serialize', async () => {
    const prisma = createPrismaMock();
    mockCreateFromArgs(prisma);
    const service = createService(prisma);

    await service.create(USER_ID, 'cli');

    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = prisma.$queryRaw.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    expect(strings.join('')).toContain('FOR UPDATE');
    expect(values).toEqual([USER_ID]);

    const lockOrder = prisma.$queryRaw.mock.invocationCallOrder[0];
    const countOrder = prisma.apiKey.count.mock.invocationCallOrder[0];
    expect(lockOrder).toBeDefined();
    expect(countOrder).toBeDefined();
    expect(lockOrder).toBeLessThan(countOrder);
  });

  it('rejects when the locked user no longer exists', async () => {
    const prisma = createPrismaMock();
    prisma.$queryRaw.mockResolvedValue([]);
    const service = createService(prisma);

    await expect(service.create(USER_ID, 'cli')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(prisma.apiKey.count).not.toHaveBeenCalled();
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('authenticates a valid key and updates lastUsedAt', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      secretHash: sha256(SECRET),
      revokedAt: null,
      user: {
        id: USER_ID,
        email: EMAIL,
        disabledAt: null,
        deletionRequestedAt: null,
      },
    });
    prisma.apiKey.update.mockResolvedValue({});
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toEqual({
      id: USER_ID,
      email: EMAIL,
    });

    expect(prisma.apiKey.findUnique).toHaveBeenCalledWith({
      where: { prefix: PREFIX },
      select: {
        id: true,
        secretHash: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            disabledAt: true,
            deletionRequestedAt: true,
          },
        },
      },
    });
    expect(prisma.apiKey.update).toHaveBeenCalledWith({
      where: { id: 'key-1' },
      data: { lastUsedAt: expect.any(Date) },
    });
  });

  it('rejects malformed keys without a database lookup', async () => {
    const prisma = createPrismaMock();
    const service = createService(prisma);

    for (const raw of [
      '',
      'sgk_',
      `sgk_${PREFIX}`,
      `sgk_${PREFIX}_${SECRET}extra`,
      `sgk_${PREFIX.toUpperCase()}_${SECRET}`,
      `sgk_${PREFIX}_${SECRET.toUpperCase()}`,
      `Bearer sgk_${PREFIX}_${SECRET}`,
    ]) {
      await expect(service.authenticate(raw)).resolves.toBeNull();
    }

    expect(prisma.apiKey.findUnique).not.toHaveBeenCalled();
  });

  it('rejects an unknown prefix', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue(null);
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toBeNull();
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects a revoked key', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      secretHash: sha256(SECRET),
      revokedAt: CREATED_AT,
      user: {
        id: USER_ID,
        email: EMAIL,
        disabledAt: null,
        deletionRequestedAt: null,
      },
    });
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toBeNull();
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects a key with the wrong secret hash', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      secretHash: sha256('f'.repeat(64)),
      revokedAt: null,
      user: {
        id: USER_ID,
        email: EMAIL,
        disabledAt: null,
        deletionRequestedAt: null,
      },
    });
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toBeNull();
    expect(prisma.apiKey.update).not.toHaveBeenCalled();
  });

  it('rejects a stored hash with an unexpected length', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      secretHash: 'abcd',
      revokedAt: null,
      user: {
        id: USER_ID,
        email: EMAIL,
        disabledAt: null,
        deletionRequestedAt: null,
      },
    });
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toBeNull();
  });

  it('does not fail authentication when lastUsedAt cannot be updated', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findUnique.mockResolvedValue({
      id: 'key-1',
      secretHash: sha256(SECRET),
      revokedAt: null,
      user: {
        id: USER_ID,
        email: EMAIL,
        disabledAt: null,
        deletionRequestedAt: null,
      },
    });
    prisma.apiKey.update.mockRejectedValue(new Error('database unavailable'));
    const service = createService(prisma);

    await expect(
      service.authenticate(`sgk_${PREFIX}_${SECRET}`),
    ).resolves.toEqual({
      id: USER_ID,
      email: EMAIL,
    });
  });

  it('lists only safe fields for the owner, newest first, with a bounded default page', async () => {
    const prisma = createPrismaMock();
    const record = makeRecord();
    prisma.apiKey.findMany.mockResolvedValue([record]);
    const service = createService(prisma);

    const result = await service.list(USER_ID, listQuery());

    expect(result).toEqual({ apiKeys: [record], nextCursor: null });
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith({
      where: { userId: USER_ID },
      select: {
        id: true,
        name: true,
        prefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
    });

    const select = prisma.apiKey.findMany.mock.calls[0]?.[0].select as Record<
      string,
      unknown
    >;
    expect(select).not.toHaveProperty('secretHash');
    expect(JSON.stringify(result)).not.toContain('secretHash');
    expect(JSON.stringify(result)).not.toContain('sgk_');
  });

  it('caps the page at the requested limit and returns a cursor when history is longer', async () => {
    const prisma = createPrismaMock();
    const rows = Array.from({ length: 51 }, (_, index) =>
      makeRecord({
        id: `key-${String(index).padStart(2, '0')}`,
        createdAt: new Date(CREATED_AT.getTime() - index * 1000),
      }),
    );
    prisma.apiKey.findMany.mockResolvedValue(rows);
    const service = createService(prisma);

    const result = await service.list(USER_ID, listQuery({ limit: 50 }));

    expect(result.apiKeys).toHaveLength(50);
    expect(result.nextCursor).not.toBeNull();
    expect(decodeKeysetCursor(result.nextCursor ?? undefined)).toEqual({
      createdAt: rows[49].createdAt,
      id: rows[49].id,
    });
  });

  it('continues after the cursor using the (createdAt, id) keyset', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findMany.mockResolvedValue([]);
    const service = createService(prisma);
    const cursor = encodeKeysetCursor({ createdAt: CREATED_AT, id: 'key-9' });

    const result = await service.list(USER_ID, listQuery({ limit: 2, cursor }));

    expect(result).toEqual({ apiKeys: [], nextCursor: null });
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        OR: [
          { createdAt: { lt: CREATED_AT } },
          { createdAt: CREATED_AT, id: { lt: 'key-9' } },
        ],
      },
      select: {
        id: true,
        name: true,
        prefix: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 3,
    });
  });

  it('rejects a malformed cursor without querying', async () => {
    const prisma = createPrismaMock();
    const service = createService(prisma);

    await expect(
      service.list(USER_ID, listQuery({ cursor: 'not-a-cursor' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.apiKey.findMany).not.toHaveBeenCalled();
  });

  it('revokes an active key owned by the user', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findFirst.mockResolvedValue({
      id: 'key-1',
      revokedAt: null,
    });
    prisma.apiKey.updateMany.mockResolvedValue({ count: 1 });
    const service = createService(prisma);

    await expect(service.revoke(USER_ID, 'key-1')).resolves.toBeUndefined();

    expect(prisma.apiKey.findFirst).toHaveBeenCalledWith({
      where: { id: 'key-1', userId: USER_ID },
      select: { id: true, revokedAt: true },
    });
    expect(prisma.apiKey.updateMany).toHaveBeenCalledWith({
      where: { id: 'key-1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('keeps revoke idempotent for an already revoked key', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findFirst.mockResolvedValue({
      id: 'key-1',
      revokedAt: CREATED_AT,
    });
    const service = createService(prisma);

    await expect(service.revoke(USER_ID, 'key-1')).resolves.toBeUndefined();
    expect(prisma.apiKey.updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 for a key owned by another user', async () => {
    const prisma = createPrismaMock();
    prisma.apiKey.findFirst.mockResolvedValue(null);
    const service = createService(prisma);

    let caught: unknown;

    try {
      await service.revoke(OTHER_USER_ID, 'key-1');
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(NotFoundException);
    expect((caught as NotFoundException).getResponse()).toMatchObject({
      code: 'NOT_FOUND',
      message: 'api key not found',
    });
    expect(prisma.apiKey.findFirst).toHaveBeenCalledWith({
      where: { id: 'key-1', userId: OTHER_USER_ID },
      select: { id: true, revokedAt: true },
    });
    expect(prisma.apiKey.updateMany).not.toHaveBeenCalled();
  });
});
