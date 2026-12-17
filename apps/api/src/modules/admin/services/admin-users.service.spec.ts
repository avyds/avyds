import type { PrismaService } from '../../../infra/prisma/prisma.service';
import type { AuthService } from '../../auth/auth.service';
import type { MeteringService } from '../../metering/metering.service';
import type { SubscriptionsService } from '../../subscriptions/subscriptions.service';
import type { UsersService } from '../../users/users.service';
import type { AdminAuditService } from '../audit/admin-audit.service';
import { encodeAdminCursor } from '../utils/admin-pagination';
import type { AdminJobsService } from './admin-jobs.service';
import type { AdminPaymentsService } from './admin-payments.service';
import { AdminUsersService } from './admin-users.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CREATED_AT = new Date('2026-11-16T10:00:00Z');

function makeKey(id: string, createdAt: Date) {
  return {
    id,
    name: `key-${id}`,
    prefix: 'a1b2c3d4e5f60718',
    lastUsedAt: null,
    revokedAt: null,
    createdAt,
  };
}

describe('AdminUsersService.listApiKeys', () => {
  let prisma: {
    user: { findUnique: jest.Mock };
    apiKey: { findMany: jest.Mock };
  };
  let service: AdminUsersService;

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ id: USER_ID, email: 'user@example.com' }),
      },
      apiKey: { findMany: jest.fn() },
    };
    service = new AdminUsersService(
      prisma as unknown as PrismaService,
      {} as UsersService,
      {} as AuthService,
      {} as SubscriptionsService,
      {} as MeteringService,
      {} as AdminPaymentsService,
      {} as AdminJobsService,
      {} as AdminAuditService,
    );
  });

  it('caps the page and returns a cursor when the user has more keys', async () => {
    const rows = Array.from({ length: 26 }, (_, index) =>
      makeKey(`key-${index}`, new Date(CREATED_AT.getTime() - index * 1000)),
    );
    prisma.apiKey.findMany.mockResolvedValue(rows);

    const page = await service.listApiKeys(USER_ID, { limit: 25 });

    expect(page.items).toHaveLength(25);
    expect(page.nextCursor).not.toBeNull();
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: USER_ID },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 26,
      }),
    );
  });

  it('applies the (createdAt, id) cursor filter', async () => {
    prisma.apiKey.findMany.mockResolvedValue([]);
    const cursor = encodeAdminCursor({ createdAt: CREATED_AT, id: 'key-9' });

    const page = await service.listApiKeys(USER_ID, { limit: 10, cursor });

    expect(page).toEqual({ items: [], nextCursor: null });
    expect(prisma.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: USER_ID,
          OR: [
            { createdAt: { lt: CREATED_AT } },
            { createdAt: CREATED_AT, id: { lt: 'key-9' } },
          ],
        },
        take: 11,
      }),
    );
  });
});
