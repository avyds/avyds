import { PrismaClient, UserRole } from '@prisma/client';

const prisma = new PrismaClient();

type Mode = 'grant' | 'revoke' | 'list';

function parseEmail(argv: string[]): string {
  const email = argv[0]?.trim().toLowerCase();

  if (
    !email ||
    email.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    argv.length > 1
  ) {
    throw new Error('INVALID_ARGUMENT');
  }

  return email;
}

async function listAdmins(): Promise<void> {
  const admins = await prisma.user.findMany({
    where: { role: UserRole.ADMIN },
    select: { id: true, email: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });

  process.stdout.write(
    `${JSON.stringify({
      event: 'admin_list',
      count: admins.length,
      admins: admins.map((admin) => ({
        id: admin.id,
        email: admin.email,
        createdAt: admin.createdAt.toISOString(),
      })),
    })}\n`,
  );
}

async function changeRole(mode: 'grant' | 'revoke'): Promise<void> {
  const email = parseEmail(process.argv.slice(3));

  const result = await prisma.$transaction(async (tx) => {
    // Match the admin panel: serialize demotions so two concurrent CLI
    // revokes cannot remove the last active administrator.
    await tx.$queryRaw`
      SELECT id FROM "users" WHERE role = 'ADMIN'::"UserRole" FOR UPDATE
    `;

    const user = await tx.user.findUnique({
      where: { email },
      select: { id: true, email: true, role: true, disabledAt: true },
    });

    if (!user) {
      throw new Error('USER_NOT_FOUND');
    }

    if (
      mode === 'revoke' &&
      user.role === UserRole.ADMIN &&
      user.disabledAt === null
    ) {
      const adminCount = await tx.user.count({
        where: { role: UserRole.ADMIN, disabledAt: null },
      });

      if (adminCount <= 1) {
        throw new Error('LAST_ADMIN');
      }
    }

    const nextRole = mode === 'grant' ? UserRole.ADMIN : UserRole.USER;
    const updated = await tx.user.update({
      where: { id: user.id },
      data: { role: nextRole },
      select: { email: true, role: true },
    });

    return { previousRole: user.role, updated };
  });

  process.stdout.write(
    `${JSON.stringify({
      event: mode === 'grant' ? 'admin_grant' : 'admin_revoke',
      email: result.updated.email,
      changed: result.previousRole !== result.updated.role,
      role: result.updated.role,
    })}\n`,
  );
}

async function main(): Promise<void> {
  const command = (process.argv[2] ?? '') as Mode;

  if (command === 'list') {
    await listAdmins();
    return;
  }

  if (command === 'grant' || command === 'revoke') {
    await changeRole(command);
    return;
  }

  throw new Error('INVALID_ARGUMENT');
}

main()
  .catch((error: unknown) => {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message)
        ? error.message
        : 'ADMIN_CLI_FAILED';

    process.stdout.write(
      `${JSON.stringify({ event: 'admin_cli_failed', error: code })}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
