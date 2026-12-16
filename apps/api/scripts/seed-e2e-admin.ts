import {
  PrismaClient,
  PaymentStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const ADMIN_EMAIL =
  process.env.E2E_ADMIN_EMAIL?.trim().toLowerCase() ?? 'e2e-admin@example.com';
// Issue #29: no tracked literal passwords. `make test-e2e` generates these
// per run and passes them through the environment (gitignored temp env file
// + shell env); direct runs without them fail fast in main() below.
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? '';
const CUSTOMER_EMAIL =
  process.env.E2E_CUSTOMER_EMAIL?.trim().toLowerCase() ??
  'e2e-customer@example.com';
const CUSTOMER_PASSWORD = process.env.E2E_CUSTOMER_PASSWORD ?? '';
const PAYMENT_AUTHORITY = 'e2e-seeded-paid-payment';

const DAY_MS = 24 * 60 * 60 * 1000;

async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

async function ensureUser(input: {
  email: string;
  password: string;
  role: UserRole;
  displayName: string;
}): Promise<{ id: string; email: string }> {
  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  const user = await prisma.user.upsert({
    where: { email: input.email },
    update: {
      role: input.role,
      displayName: input.displayName,
      emailVerifiedAt: now,
      disabledAt: null,
      deletionRequestedAt: null,
    },
    create: {
      email: input.email,
      passwordHash,
      role: input.role,
      displayName: input.displayName,
      emailVerifiedAt: now,
    },
    select: { id: true, email: true },
  });

  // Re-sync the per-run password even if the user already existed.
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash },
  });

  const active = await prisma.subscription.findFirst({
    where: { userId: user.id, status: SubscriptionStatus.ACTIVE },
    select: { id: true },
  });

  if (!active) {
    const free = await prisma.plan.findUnique({ where: { id: 'free' } });

    if (!free || !free.isActive) {
      throw new Error('FREE_PLAN_MISSING');
    }

    await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: free.id,
        planName: free.name,
        status: SubscriptionStatus.ACTIVE,
        currentPeriodStart: now,
        currentPeriodEnd: new Date(now.getTime() + 30 * DAY_MS),
      },
    });
  }

  return user;
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV !== 'test' || process.env.SEED_E2E_DATA !== 'true') {
    throw new Error('E2E_SEED_FORBIDDEN');
  }

  if (!ADMIN_PASSWORD || !CUSTOMER_PASSWORD) {
    // Coded error only: the catch block in this file prints the code, never
    // a value, so a missing password cannot leak into logs.
    throw new Error('E2E_PASSWORD_REQUIRED');
  }

  const admin = await ensureUser({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    role: UserRole.ADMIN,
    displayName: 'E2E Admin',
  });
  const customer = await ensureUser({
    email: CUSTOMER_EMAIL,
    password: CUSTOMER_PASSWORD,
    role: UserRole.USER,
    displayName: 'E2E Customer',
  });

  const pro = await prisma.plan.findUnique({ where: { id: 'pro' } });

  if (!pro) {
    throw new Error('PRO_PLAN_MISSING');
  }

  await prisma.payment.upsert({
    where: { authority: PAYMENT_AUTHORITY },
    update: {
      status: PaymentStatus.PAID,
      planName: pro.name,
      amountToman: pro.priceToman,
      currency: pro.currency,
      paidAt: new Date(),
      refundedAt: null,
      refundReason: null,
    },
    create: {
      userId: customer.id,
      planId: pro.id,
      planName: pro.name,
      provider: 'zarinpal',
      authority: PAYMENT_AUTHORITY,
      refId: 'e2e-ref',
      amountToman: pro.priceToman,
      currency: pro.currency,
      status: PaymentStatus.PAID,
      paidAt: new Date(),
    },
  });

  process.stdout.write(
    `${JSON.stringify({
      event: 'e2e_seed_complete',
      admin: admin.email,
      customer: customer.email,
      paymentAuthority: PAYMENT_AUTHORITY,
    })}\n`,
  );
}

main()
  .catch((error: unknown) => {
    const code =
      error instanceof Error && /^[A-Z_]+$/.test(error.message)
        ? error.message
        : 'E2E_SEED_FAILED';

    process.stdout.write(
      `${JSON.stringify({ event: 'e2e_seed_failed', error: code })}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
