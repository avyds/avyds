import type { PrismaService } from '../../../infra/prisma/prisma.service';
import { AdminAuditService } from './admin-audit.service';

describe('AdminAuditService', () => {
  it('records a DLQ_REPLAYED row for a system actor with a null user id', async () => {
    const create = jest.fn().mockResolvedValue(undefined);
    const prisma = {
      adminAuditLog: { create },
    } as unknown as PrismaService;
    const service = new AdminAuditService(prisma);

    await service.record({
      actor: { id: null, email: 'dlq-replay@system.local' },
      action: 'DLQ_REPLAYED',
      targetType: 'JOB',
      targetId: '11111111-1111-4111-8111-111111111111',
      metadata: {
        dlqEntryId: '1700000000000-0',
        sourceStream: 'forecast:results',
        targetStream: 'forecast:results',
        sourceKind: 'results',
        reason: 'job_not_found',
      },
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        actorUserId: null,
        actorEmail: 'dlq-replay@system.local',
        action: 'DLQ_REPLAYED',
        targetType: 'JOB',
        targetId: '11111111-1111-4111-8111-111111111111',
        metadata: {
          dlqEntryId: '1700000000000-0',
          sourceStream: 'forecast:results',
          targetStream: 'forecast:results',
          sourceKind: 'results',
          reason: 'job_not_found',
        },
        requestId: null,
      },
    });
  });

  it('keeps the authenticated admin actor unchanged', async () => {
    const create = jest.fn().mockResolvedValue(undefined);
    const prisma = {
      adminAuditLog: { create },
    } as unknown as PrismaService;
    const service = new AdminAuditService(prisma);

    await service.record({
      actor: {
        id: '22222222-2222-4222-8222-222222222222',
        email: 'admin@example.com',
      },
      action: 'JOB_RETRIED',
      targetType: 'JOB',
      targetId: '11111111-1111-4111-8111-111111111111',
      requestId: 'req-1',
    });

    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorUserId: '22222222-2222-4222-8222-222222222222',
        actorEmail: 'admin@example.com',
        action: 'JOB_RETRIED',
        requestId: 'req-1',
      }),
    });
  });
});
