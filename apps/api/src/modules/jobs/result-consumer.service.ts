import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobStatus, Prisma } from '@prisma/client';
import { hostname } from 'node:os';
import type Redis from 'ioredis';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { RedisService } from '../../infra/redis/redis.service';
import { MeteringService } from '../metering/metering.service';
import {
  ResultContractValidator,
  type ResultEnvelopePayload,
} from './result-contract.validator';
import { addToDlq, alertIfDlqNearCapacity } from './dlq-cap';
import { computeRetryDelayMs, shouldScheduleRetry } from './retry-policy';
import { ResultsStreamTrimmer } from './stream-trim';

const CONSUMER_ERROR_BACKOFF_MS = 1000;
const READ_BATCH_SIZE = 10;
const CLAIM_BATCH_SIZE = 10;

/**
 * Upper bound for the JSON-less scan of a payload that could not be parsed.
 * The worker writes `jobId`/`attempt` near the start of the envelope, so a
 * small prefix is enough to fail the matching job promptly without parsing an
 * arbitrarily large payload.
 */
const JOB_HINT_SCAN_BYTES = 8192;
const INT32_MAX = 2_147_483_647;

/** Job.id is a Postgres uuid; other ids must never reach a query. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RAW_JOB_ID_PATTERN =
  /"jobId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i;
const RAW_ATTEMPT_PATTERN = /"attempt"\s*:\s*(\d{1,6})(?=\s*[,}])/;

const TERMINAL_STATUSES: ReadonlySet<JobStatus> = new Set([
  JobStatus.DONE,
  JobStatus.FAILED,
  JobStatus.EXPIRED,
]);

interface JobHint {
  jobId?: string;
  attempt?: number;
}

function attemptHint(value: unknown): number | undefined {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= INT32_MAX
    ? value
    : undefined;
}

function attemptHintFromPayload(payload: unknown): number | undefined {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload)
  ) {
    return undefined;
  }

  return attemptHint((payload as Record<string, unknown>).attempt);
}

/**
 * Best-effort and bounded: scans only the first `JOB_HINT_SCAN_BYTES` of a raw
 * payload with linear patterns. The payload is never JSON-parsed and never
 * copied in full, so hostile input cannot trigger an unbounded parse. A
 * non-uuid jobId is ignored so a hostile payload cannot poison the consumer
 * with an unqueryable uuid.
 */
function extractJobHint(raw: string): JobHint {
  const prefix = raw.slice(0, JOB_HINT_SCAN_BYTES);
  const jobIdMatch = RAW_JOB_ID_PATTERN.exec(prefix);

  if (!jobIdMatch) {
    return {};
  }

  const hint: JobHint = { jobId: jobIdMatch[1] };
  const attemptMatch = RAW_ATTEMPT_PATTERN.exec(prefix);

  if (attemptMatch) {
    hint.attempt = Number.parseInt(attemptMatch[1], 10);
  }

  return hint;
}

export interface StreamMessage {
  id: string;
  payload: string | null;
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

function fieldValue(fields: unknown[], name: string): string | null {
  for (let index = 0; index + 1 < fields.length; index += 2) {
    if (String(fields[index]) === name) {
      const value = fields[index + 1];

      if (value === null || value === undefined) {
        return null;
      }

      if (typeof value === 'string') {
        return value;
      }

      if (Buffer.isBuffer(value)) {
        return value.toString('utf8');
      }

      return null;
    }
  }

  return null;
}

function toStreamMessage(entry: unknown): StreamMessage | null {
  if (!Array.isArray(entry) || entry.length < 2) {
    return null;
  }

  const id = entry[0];
  const fields = entry[1];

  if (typeof id !== 'string' || !Array.isArray(fields)) {
    return null;
  }

  return { id, payload: fieldValue(fields, 'payload') };
}

/**
 * Accepts both nested `[[id, fields], ...]` and flat `[id, fields, ...]`
 * entries produced by different ioredis/Redis response shapes.
 */
function normalizeEntryList(entries: unknown): StreamMessage[] {
  if (!Array.isArray(entries)) {
    return [];
  }

  const messages: StreamMessage[] = [];

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const direct = toStreamMessage(entry);

    if (direct) {
      messages.push(direct);
      continue;
    }

    const next = entries[index + 1];

    if (typeof entry === 'string' && Array.isArray(next)) {
      messages.push({
        id: entry,
        payload: fieldValue(next, 'payload'),
      });
      index += 1;
    }
  }

  return messages;
}

function normalizeClaimResponse(response: unknown): StreamMessage[] {
  if (!Array.isArray(response)) {
    return [];
  }

  if (
    response.length >= 2 &&
    typeof response[0] === 'string' &&
    Array.isArray(response[1])
  ) {
    // XAUTOCLAIM: [next-start-id, entries, deleted-ids?]
    return normalizeEntryList(response[1]);
  }

  return normalizeEntryList(response);
}

function normalizeReadResponse(response: unknown): StreamMessage[] {
  if (!Array.isArray(response)) {
    return [];
  }

  const messages: StreamMessage[] = [];

  for (const stream of response) {
    if (!Array.isArray(stream) || stream.length < 2) {
      continue;
    }

    messages.push(...normalizeEntryList(stream[1]));
  }

  return messages;
}

@Injectable()
export class ForecastResultConsumer implements OnModuleInit, OnModuleDestroy {
  private reader?: Redis;
  private loopPromise?: Promise<void>;
  private running = false;

  private readonly resultsStream: string;
  private readonly dlqStream: string;
  private readonly consumerGroup: string;
  private readonly consumerName: string;
  private readonly enabled: boolean;
  private readonly blockMs: number;
  private readonly claimIdleMs: number;
  private readonly maxResultBytes: number;
  private readonly retryEnabled: boolean;
  private readonly maxAttempts: number;
  private readonly retryBaseSeconds: number;
  private readonly retryMaxSeconds: number;
  private readonly dlqMaxlen: number;
  private readonly dlqAlertAt: number;
  private readonly trimmer: ResultsStreamTrimmer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
    private readonly config: ConfigService,
    private readonly validator: ResultContractValidator,
    private readonly metering: MeteringService,
    private readonly logger: Logger,
  ) {
    this.resultsStream = config.getOrThrow<string>('FORECAST_RESULTS_STREAM');
    this.dlqStream = config.getOrThrow<string>('FORECAST_DLQ_STREAM');
    this.consumerGroup = config.getOrThrow<string>(
      'FORECAST_RESULTS_CONSUMER_GROUP',
    );
    this.enabled = config.getOrThrow<boolean>(
      'FORECAST_RESULTS_CONSUMER_ENABLED',
    );
    this.blockMs = config.getOrThrow<number>('FORECAST_RESULTS_BLOCK_MS');
    this.claimIdleMs = config.getOrThrow<number>(
      'FORECAST_RESULTS_CLAIM_IDLE_MS',
    );
    this.maxResultBytes = config.getOrThrow<number>(
      'FORECAST_MAX_RESULT_BYTES',
    );
    this.retryEnabled = config.getOrThrow<boolean>('FORECAST_RETRY_ENABLED');
    this.maxAttempts = config.getOrThrow<number>('FORECAST_MAX_ATTEMPTS');
    this.retryBaseSeconds = config.getOrThrow<number>(
      'FORECAST_RETRY_BASE_SECONDS',
    );
    this.retryMaxSeconds = config.getOrThrow<number>(
      'FORECAST_RETRY_MAX_SECONDS',
    );
    this.dlqMaxlen = config.getOrThrow<number>('FORECAST_DLQ_MAXLEN');
    this.dlqAlertAt = config.getOrThrow<number>('FORECAST_DLQ_ALERT_AT');
    this.trimmer = new ResultsStreamTrimmer(
      () => redisService.getClient(),
      {
        stream: this.resultsStream,
        group: this.consumerGroup,
        enabled: config.getOrThrow<boolean>('FORECAST_RESULTS_TRIM_ENABLED'),
        every: config.getOrThrow<number>('FORECAST_RESULTS_TRIM_EVERY'),
      },
      logger,
    );

    const configuredName = config.get<string>('FORECAST_RESULTS_CONSUMER_NAME');
    this.consumerName =
      configuredName !== undefined && configuredName.trim().length > 0
        ? configuredName
        : `api-${hostname()}`;
  }

  async onModuleInit(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    await this.ensureReader();
    this.running = true;
    this.loopPromise = this.consumeLoop();
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    this.reader?.disconnect();

    if (this.loopPromise) {
      try {
        await this.loopPromise;
      } catch {
        // Consumer errors are logged inside the loop.
      }
    }
  }

  async consumeOnce(blockMs = 1): Promise<number> {
    await this.ensureReader();

    const claimed = await this.claimPending();
    const fresh = await this.readMessages(blockMs);
    const messages = [...claimed, ...fresh];

    for (const message of messages) {
      await this.processMessage(message);
    }

    return messages.length;
  }

  async claimPending(): Promise<StreamMessage[]> {
    const response = await this.requireReader().xautoclaim(
      this.resultsStream,
      this.consumerGroup,
      this.consumerName,
      this.claimIdleMs,
      '0-0',
      'COUNT',
      CLAIM_BATCH_SIZE,
    );

    return normalizeClaimResponse(response);
  }

  async readMessages(blockMs: number): Promise<StreamMessage[]> {
    const response = await this.requireReader().xreadgroup(
      'GROUP',
      this.consumerGroup,
      this.consumerName,
      'COUNT',
      READ_BATCH_SIZE,
      'BLOCK',
      blockMs,
      'STREAMS',
      this.resultsStream,
      '>',
    );

    return normalizeReadResponse(response);
  }

  async processMessage(message: StreamMessage): Promise<boolean> {
    const raw = message.payload;

    if (raw === null || raw.length === 0) {
      // Nothing to identify a job with: the job, if any, is left to the
      // timeout sweeper (EXPIRED) as before.
      await this.sendToDlq(message.id, 'missing_payload', raw);
      await this.ack(message.id);
      return true;
    }

    if (Buffer.byteLength(raw, 'utf8') > this.maxResultBytes) {
      await this.failInvalidContractFromRaw(raw);
      await this.sendToDlq(message.id, 'payload_too_large', raw);
      await this.ack(message.id);
      return true;
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      await this.failInvalidContractFromRaw(raw);
      await this.sendToDlq(message.id, 'invalid_json', raw);
      await this.ack(message.id);
      return true;
    }

    const validation = this.validator.validate(parsed);

    if (!validation.ok) {
      const jobId = this.validator.extractJobId(parsed);

      if (jobId !== undefined) {
        await this.failInvalidContract(jobId, attemptHintFromPayload(parsed));
      }

      await this.sendToDlq(message.id, 'invalid_contract', parsed);
      await this.ack(message.id);
      return true;
    }

    const envelope = validation.value;

    switch (envelope.status) {
      case 'RUNNING':
        await this.applyRunning(envelope, message.id);
        return true;
      case 'OK':
        await this.applyResult(envelope, message.id, 'OK');
        return true;
      case 'ERROR':
        await this.applyResult(envelope, message.id, 'ERROR');
        return true;
    }
  }

  private async applyRunning(
    envelope: ResultEnvelopePayload,
    messageId: string,
  ): Promise<void> {
    const updated = await this.prisma.job.updateMany({
      where: {
        id: envelope.jobId,
        status: JobStatus.QUEUED,
        attempt: envelope.attempt,
      },
      data: {
        status: JobStatus.RUNNING,
        startedAt: new Date(envelope.producedAt),
      },
    });

    if (updated.count === 0) {
      const existing = await this.prisma.job.findUnique({
        where: { id: envelope.jobId },
        select: { id: true },
      });

      if (!existing) {
        await this.sendToDlq(messageId, 'job_not_found', envelope);
        await this.ack(messageId);
        return;
      }
    }

    await this.ack(messageId);
  }

  private async applyResult(
    envelope: ResultEnvelopePayload,
    messageId: string,
    status: 'OK' | 'ERROR',
  ): Promise<void> {
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const job = await tx.job.findUnique({
        where: { id: envelope.jobId },
        select: {
          id: true,
          status: true,
          startedAt: true,
          attempt: true,
        },
      });

      if (!job) {
        return { kind: 'missing' as const };
      }

      // A late or duplicate outcome from a previous attempt must never
      // overwrite the state of the retried attempt.
      if (job.attempt !== envelope.attempt) {
        return { kind: 'stale_attempt' as const };
      }

      if (TERMINAL_STATUSES.has(job.status)) {
        return { kind: 'ignored' as const };
      }

      if (status === 'OK') {
        const result = envelope.result;

        if (!result) {
          return { kind: 'invalid_result' as const };
        }

        const resultJson = result as Prisma.InputJsonValue;

        // Re-check the active status and attempt so a concurrent timeout or
        // retry cannot be overwritten by a late result.
        const updated = await tx.job.updateMany({
          where: {
            id: envelope.jobId,
            status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
            attempt: job.attempt,
          },
          data: {
            status: JobStatus.DONE,
            startedAt: job.startedAt ?? new Date(envelope.producedAt),
            finishedAt: now,
            nextAttemptAt: null,
            errorCode: null,
            errorMessage: null,
            errorRetryable: false,
          },
        });

        if (updated.count === 0) {
          return { kind: 'ignored' as const };
        }

        await tx.forecastResult.upsert({
          where: { jobId: envelope.jobId },
          create: {
            jobId: envelope.jobId,
            schemaVersion: result.schemaVersion,
            resultJson,
          },
          update: {
            schemaVersion: result.schemaVersion,
            resultJson,
          },
        });

        return { kind: 'done' as const };
      }

      const error = envelope.error;

      if (!error) {
        return { kind: 'invalid_result' as const };
      }

      if (
        shouldScheduleRetry({
          enabled: this.retryEnabled,
          retryable: error.retryable,
          attempt: job.attempt,
          maxAttempts: this.maxAttempts,
        })
      ) {
        const nextAttemptAt = new Date(
          now.getTime() +
            computeRetryDelayMs(
              job.attempt,
              this.retryBaseSeconds,
              this.retryMaxSeconds,
            ),
        );

        const updated = await tx.job.updateMany({
          where: {
            id: envelope.jobId,
            status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
            attempt: job.attempt,
          },
          data: {
            status: JobStatus.QUEUED,
            attempt: job.attempt + 1,
            nextAttemptAt,
            publishedAt: null,
            startedAt: null,
            finishedAt: null,
            errorCode: error.code,
            errorMessage: error.message,
            errorRetryable: error.retryable,
          },
        });

        if (updated.count === 0) {
          return { kind: 'ignored' as const };
        }

        return {
          kind: 'retry_scheduled' as const,
          attempt: job.attempt + 1,
          nextAttemptAt,
          errorCode: error.code,
        };
      }

      const updated = await tx.job.updateMany({
        where: {
          id: envelope.jobId,
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          attempt: job.attempt,
        },
        data: {
          status: JobStatus.FAILED,
          errorCode: error.code,
          errorMessage: error.message,
          errorRetryable: error.retryable,
          startedAt: job.startedAt ?? new Date(envelope.producedAt),
          finishedAt: now,
          nextAttemptAt: null,
        },
      });

      if (updated.count === 0) {
        return { kind: 'ignored' as const };
      }

      await this.metering.releaseUsage(tx, envelope.jobId);

      return {
        kind: 'failed' as const,
        attempt: job.attempt,
        errorCode: error.code,
      };
    });

    if (outcome.kind === 'missing') {
      await this.sendToDlq(messageId, 'job_not_found', envelope);
      await this.ack(messageId);
      return;
    }

    if (outcome.kind === 'invalid_result') {
      await this.sendToDlq(messageId, 'invalid_contract', envelope);
      await this.ack(messageId);
      return;
    }

    if (outcome.kind === 'retry_scheduled') {
      this.logger.warn(
        `job retry scheduled jobId=${envelope.jobId} attempt=${outcome.attempt} nextAttemptAt=${outcome.nextAttemptAt.toISOString()} errorCode=${outcome.errorCode}`,
      );
    } else if (outcome.kind === 'failed') {
      this.logger.warn(
        `job failed jobId=${envelope.jobId} attempt=${outcome.attempt} errorCode=${outcome.errorCode}`,
      );
    }

    await this.ack(messageId);
  }

  private async failInvalidContractFromRaw(raw: string): Promise<void> {
    const hint = extractJobHint(raw);

    if (hint.jobId === undefined) {
      return;
    }

    await this.failInvalidContract(hint.jobId, hint.attempt);
  }

  /**
   * Terminally fails a job whose result payload violated the contract. When
   * the payload carried a numeric attempt, the update requires attempt
   * equality (same guard as applyResult): a stale or duplicate envelope from
   * a previous attempt must never fail the retried attempt or release its
   * usage reservation.
   */
  private async failInvalidContract(
    jobId: string,
    attempt?: number,
  ): Promise<void> {
    if (!UUID_PATTERN.test(jobId)) {
      return;
    }

    const failed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.job.updateMany({
        where: {
          id: jobId,
          status: { in: [JobStatus.QUEUED, JobStatus.RUNNING] },
          ...(attempt !== undefined ? { attempt } : {}),
        },
        data: {
          status: JobStatus.FAILED,
          errorCode: 'CONTRACT_ERROR',
          errorMessage: 'invalid result contract',
          errorRetryable: false,
          finishedAt: new Date(),
        },
      });

      if (updated.count === 1) {
        await this.metering.releaseUsage(tx, jobId);
        return true;
      }

      return false;
    });

    if (failed) {
      this.logger.warn(
        `job failed jobId=${jobId} attempt=${attempt ?? 'unknown'} errorCode=CONTRACT_ERROR`,
      );
    }
  }

  private async sendToDlq(
    sourceId: string,
    reason: string,
    originalPayload: unknown,
  ): Promise<void> {
    const entry = {
      schemaVersion: 'dlq.v1',
      sourceStream: this.resultsStream,
      sourceId,
      reason,
      originalPayload,
      failedAt: new Date().toISOString(),
    };

    const client = this.redisService.getClient();

    await addToDlq(
      client,
      { stream: this.dlqStream, maxlen: this.dlqMaxlen },
      JSON.stringify(entry),
    );
    await alertIfDlqNearCapacity(
      client,
      {
        stream: this.dlqStream,
        maxlen: this.dlqMaxlen,
        alertAt: this.dlqAlertAt,
      },
      this.logger,
    );
  }

  private async ack(messageId: string): Promise<void> {
    const acked = await this.redisService
      .getClient()
      .xack(this.resultsStream, this.consumerGroup, messageId);

    if (acked > 0) {
      await this.trimmer.recordAck(messageId);
    }
  }

  private async ensureReader(): Promise<Redis> {
    if (this.reader) {
      return this.reader;
    }

    const reader = this.redisService.getClient().duplicate();

    if (reader.status === 'wait') {
      await reader.connect();
    }

    this.reader = reader;

    try {
      await this.ensureGroup();
    } catch (error) {
      this.reader = undefined;
      reader.disconnect();
      throw error;
    }

    return reader;
  }

  private async ensureGroup(): Promise<void> {
    try {
      await this.requireReader().xgroup(
        'CREATE',
        this.resultsStream,
        this.consumerGroup,
        '0',
        'MKSTREAM',
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes('BUSYGROUP')) {
        return;
      }

      throw error;
    }
  }

  private requireReader(): Redis {
    if (!this.reader) {
      throw new Error('result consumer reader is not initialized');
    }

    return this.reader;
  }

  private async consumeLoop(): Promise<void> {
    while (this.running) {
      try {
        await this.consumeOnce(this.blockMs);
      } catch (error) {
        this.logger.warn(`result consumer error=${errorName(error)}`);
        await this.sleep(CONSUMER_ERROR_BACKOFF_MS);
      }
    }
  }

  private async sleep(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
