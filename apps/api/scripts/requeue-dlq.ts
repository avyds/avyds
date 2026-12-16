import type { ConfigService } from '@nestjs/config';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import { AdminAuditService } from '../src/modules/admin/audit/admin-audit.service';
import type { AuditActor } from '../src/modules/admin/audit/admin-audit.service';
import { PrismaService } from '../src/infra/prisma/prisma.service';
import {
  applyDlqReplay,
  parseDlqStreamEntries,
  type DlqReplayAuditEvent,
  type DlqReplayResult,
} from '../src/modules/jobs/dlq-replay';
import { ResultContractValidator } from '../src/modules/jobs/result-contract.validator';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 10_000;
const DEFAULT_JOBS_STREAM = 'forecast:jobs';
const DEFAULT_RESULTS_STREAM = 'forecast:results';
const DEFAULT_DLQ_STREAM = 'forecast:dlq';
const DEFAULT_ACTOR_EMAIL = 'dlq-replay@system.local';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface CliOptions {
  apply: boolean;
  limit: number;
  help: boolean;
}

function safeErrorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

function usage(): string {
  return [
    'Usage: npm run dlq:requeue -- [options]',
    '',
    '  --dry-run        Inspect and report without changing Redis or the database (default)',
    '  --apply          Replay entries to their source stream, remove them from the DLQ,',
    '                   and write one DLQ_REPLAYED audit row per replayed entry.',
    '                   Requires DATABASE_URL. The operator identity comes from',
    '                   DLQ_REPLAY_ACTOR_ID (optional admin user UUID) and',
    '                   DLQ_REPLAY_ACTOR_EMAIL (default dlq-replay@system.local).',
    '  --limit=<n>      Maximum DLQ entries to scan (default 100, max 10000)',
    '  --help           Show this help',
    '',
    'Jobs-source entries (job.v1) replay to FORECAST_JOBS_STREAM. Results-source',
    'entries (result.v1) replay to FORECAST_RESULTS_STREAM only after passing the',
    'same contracts/v1 validation the API result consumer applies; contract-invalid',
    'entries stay in the DLQ.',
  ].join('\n');
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    apply: false,
    limit: DEFAULT_LIMIT,
    help: false,
  };

  for (const argument of argv) {
    if (argument === '--apply') {
      options.apply = true;
      continue;
    }

    if (argument === '--dry-run') {
      options.apply = false;
      continue;
    }

    if (argument === '--help' || argument === '-h') {
      options.help = true;
      continue;
    }

    if (argument.startsWith('--limit=')) {
      const raw = argument.slice('--limit='.length);
      const limit = /^\d+$/.test(raw) ? Number(raw) : Number.NaN;

      if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
        throw new Error('INVALID_LIMIT');
      }

      options.limit = limit;
      continue;
    }

    // Do not echo the argument: it could contain a pasted secret.
    throw new Error('INVALID_ARGUMENT');
  }

  return options;
}

function summary(
  options: CliOptions,
  result: DlqReplayResult,
): Record<string, unknown> {
  return {
    event: 'dlq_requeue',
    mode: options.apply ? 'apply' : 'dry-run',
    scanned: result.scanned,
    replayed: result.replayed,
    audited: result.audited,
    skipped: result.skipped,
    failed: result.failed,
    entries: [...result.skippedEntries, ...result.failedEntries].map(
      (entry) => ({ entryId: entry.entryId, reason: entry.reason }),
    ),
  };
}

/**
 * Lazily builds the same contracts/v1 validator the result consumer uses, so
 * jobs-only runs never depend on the contracts directory and a missing
 * directory degrades results-source entries to
 * `result_validation_unavailable` skips instead of failing the whole scan.
 */
function createResultPayloadValidator(): (payload: unknown) => boolean {
  let validator: ResultContractValidator | undefined;

  return (payload: unknown): boolean => {
    validator ??= new ResultContractValidator({
      get: (key: string) =>
        key === 'CONTRACTS_DIR' ? process.env.CONTRACTS_DIR : undefined,
    } as unknown as ConfigService);

    return validator.validate(payload).ok;
  };
}

/**
 * Resolves the audit actor for `--apply`. The script runs outside an
 * authenticated admin request, so the operator identity is env-supplied:
 * an optional admin user UUID plus an email snapshot (system actor by
 * default). Values are never echoed in errors or output.
 */
function resolveActor(): AuditActor {
  const email =
    process.env.DLQ_REPLAY_ACTOR_EMAIL?.trim() || DEFAULT_ACTOR_EMAIL;

  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('DLQ_REPLAY_ACTOR_EMAIL_INVALID');
  }

  const rawId = process.env.DLQ_REPLAY_ACTOR_ID?.trim();

  if (rawId) {
    if (!UUID_PATTERN.test(rawId)) {
      throw new Error('DLQ_REPLAY_ACTOR_ID_INVALID');
    }

    return { id: rawId, email };
  }

  return { id: null, email };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));

  if (options.help) {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  const redisUrl = process.env.REDIS_URL;

  if (!redisUrl || redisUrl.trim().length === 0) {
    throw new Error('REDIS_URL_MISSING');
  }

  const jobsStream =
    process.env.FORECAST_JOBS_STREAM?.trim() || DEFAULT_JOBS_STREAM;
  const resultsStream =
    process.env.FORECAST_RESULTS_STREAM?.trim() || DEFAULT_RESULTS_STREAM;
  const dlqStream =
    process.env.FORECAST_DLQ_STREAM?.trim() || DEFAULT_DLQ_STREAM;

  const redis = new Redis(redisUrl, {
    lazyConnect: true,
    connectTimeout: 5000,
    maxRetriesPerRequest: 2,
  });

  // ioredis otherwise prints connection errors (host/port) to stderr. Command
  // failures are reported below as a single safe JSON event instead.
  redis.on('error', () => undefined);

  let prisma: PrismaClient | undefined;

  try {
    if (redis.status === 'wait') {
      await redis.connect();
    }

    // In apply mode every successful replay must produce a DLQ_REPLAYED
    // audit row, so fail fast (before any stream mutation) when the audit
    // database or the operator identity is unavailable. Dry-run never
    // touches the database.
    let auditDlqReplayed:
      ((event: DlqReplayAuditEvent) => Promise<void>) | undefined;

    if (options.apply) {
      const databaseUrl = process.env.DATABASE_URL;

      if (!databaseUrl || databaseUrl.trim().length === 0) {
        throw new Error('DATABASE_URL_MISSING');
      }

      const actor = resolveActor();

      prisma = new PrismaClient();
      await prisma.$queryRaw`SELECT 1`;

      const audit = new AdminAuditService(prisma as unknown as PrismaService);

      auditDlqReplayed = async (event: DlqReplayAuditEvent): Promise<void> => {
        await audit.record({
          actor,
          action: 'DLQ_REPLAYED',
          targetType: 'JOB',
          targetId: event.jobId,
          metadata: {
            dlqEntryId: event.entryId,
            sourceId: event.sourceId,
            sourceStream: event.sourceStream,
            targetStream: event.targetStream,
            sourceKind: event.sourceKind,
            reason: event.reason,
          },
        });
      };
    }

    const response = await redis.xrange(
      dlqStream,
      '-',
      '+',
      'COUNT',
      options.limit,
    );
    const entries = parseDlqStreamEntries(response);
    const result = await applyDlqReplay(redis, entries, {
      jobsStream,
      resultsStream,
      dlqStream,
      apply: options.apply,
      validateResultPayload: createResultPayloadValidator(),
      auditDlqReplayed,
    });

    process.stdout.write(`${JSON.stringify(summary(options, result))}\n`);
  } finally {
    try {
      await redis.quit();
    } catch {
      redis.disconnect();
    }

    if (prisma) {
      try {
        await prisma.$disconnect();
      } catch {
        // Disconnect errors must not mask the replay summary.
      }
    }
  }
}

main().catch((error: unknown) => {
  process.stdout.write(
    `${JSON.stringify({
      event: 'dlq_requeue_failed',
      errorName: safeErrorName(error),
    })}\n`,
  );
  process.exitCode = 1;
});
