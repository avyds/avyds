import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { MeteringService } from '../metering/metering.service';
import { CreateForecastDto } from './dto/create-forecast.dto';
import { JobPublisherService } from './job-publisher.service';
import {
  normalizeForecastRequest,
  readJobRequestSummary,
  type CreateForecastResponse,
  type JobListResponse,
  type JobResponse,
  type NormalizedForecastRequest,
} from './jobs.types';

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'UnknownError';
}

@Injectable()
export class JobsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly metering: MeteringService,
    private readonly publisher: JobPublisherService,
    private readonly config: ConfigService,
    private readonly logger: Logger,
  ) {}

  async createForecast(
    userId: string,
    dto: CreateForecastDto,
  ): Promise<CreateForecastResponse> {
    const quotaRequest = {
      analysis: dto.analysis,
      method: dto.method,
      candles: dto.candles,
      includeLlm: dto.includeLlm === true,
    };
    const request: NormalizedForecastRequest = normalizeForecastRequest({
      ...dto,
      session: dto.session ?? 'utc',
      includeLlm: dto.includeLlm === true,
    });

    const job = await this.prisma.$transaction(async (tx) => {
      const context = await this.metering.assertQuota(tx, userId, quotaRequest);

      const created = await tx.job.create({
        data: {
          userId,
          status: JobStatus.QUEUED,
          paramsJson: request as unknown as Prisma.InputJsonValue,
        },
      });

      await this.metering.recordUsage(
        tx,
        userId,
        created.id,
        quotaRequest,
        context.periodStart,
      );

      return created;
    });

    try {
      await this.publisher.publish(job);
    } catch (error) {
      // The job is durable in Postgres; the sweeper retries unpublished jobs.
      this.logger.warn(
        `job publish deferred jobId=${job.id} error=${errorName(error)}`,
      );
    }

    return {
      jobId: job.id,
      status: 'QUEUED',
      pollAfterMs: this.config.getOrThrow<number>('FORECAST_POLL_AFTER_MS'),
    };
  }

  async getJob(userId: string, jobId: string): Promise<JobResponse> {
    const job = await this.prisma.job.findFirst({
      where: { id: jobId, userId },
      include: { result: true },
    });

    if (!job) {
      throw new NotFoundException({
        code: 'NOT_FOUND',
        message: 'job not found',
      });
    }

    return {
      job: {
        id: job.id,
        status: job.status,
        request: job.paramsJson,
        createdAt: job.createdAt,
        startedAt: job.startedAt,
        finishedAt: job.finishedAt,
        error: job.errorCode
          ? {
              code: job.errorCode,
              message: job.errorMessage,
              retryable: job.errorRetryable,
            }
          : null,
      },
      result: job.result?.resultJson ?? null,
    };
  }

  async listJobs(userId: string, limit: number): Promise<JobListResponse> {
    const jobs = await this.prisma.job.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return {
      jobs: jobs.map((job) => {
        const { symbol, timeframe, strategy } = readJobRequestSummary(
          job.paramsJson,
        );

        return {
          id: job.id,
          status: job.status,
          symbol,
          timeframe,
          strategy,
          createdAt: job.createdAt,
          finishedAt: job.finishedAt,
          errorCode: job.errorCode,
        };
      }),
    };
  }
}
