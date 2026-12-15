import Redis from 'ioredis';
import {
  applyDlqReplay,
  parseDlqStreamEntries,
  type DlqReplayResult,
} from '../src/modules/jobs/dlq-replay';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 10_000;
const DEFAULT_JOBS_STREAM = 'forecast:jobs';
const DEFAULT_DLQ_STREAM = 'forecast:dlq';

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
    '  --dry-run        Inspect and report without changing Redis (default)',
    '  --apply          Replay entries to the jobs stream and remove them from the DLQ',
    '  --limit=<n>      Maximum DLQ entries to scan (default 100, max 10000)',
    '  --help           Show this help',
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
    skipped: result.skipped,
    failed: result.failed,
    entries: [...result.skippedEntries, ...result.failedEntries].map(
      (entry) => ({ entryId: entry.entryId, reason: entry.reason }),
    ),
  };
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

  try {
    if (redis.status === 'wait') {
      await redis.connect();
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
      dlqStream,
      apply: options.apply,
    });

    process.stdout.write(`${JSON.stringify(summary(options, result))}\n`);
  } finally {
    try {
      await redis.quit();
    } catch {
      redis.disconnect();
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
