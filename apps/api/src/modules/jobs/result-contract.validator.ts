import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Ajv2020, {
  type ErrorObject,
  type ValidateFunction,
} from 'ajv/dist/2020';
import addFormats from 'ajv-formats';

export interface ResultEnvelopePayload {
  schemaVersion: 'result.v1';
  jobId: string;
  status: 'RUNNING' | 'OK' | 'ERROR';
  attempt: number;
  producedAt: string;
  durationMs: number;
  result?: { schemaVersion: string; [key: string]: unknown };
  error?: { code: string; message: string; retryable: boolean };
}

export type ResultValidationResult =
  { ok: true; value: ResultEnvelopePayload } | { ok: false; errors: string[] };

interface JsonSchema extends Record<string, unknown> {
  $id: string;
}

function readSchema(path: string): JsonSchema {
  const schema = JSON.parse(readFileSync(path, 'utf8')) as Record<
    string,
    unknown
  >;

  if (typeof schema.$id !== 'string' || schema.$id.length === 0) {
    throw new Error('schema is missing $id');
  }

  return schema as JsonSchema;
}

function formatValidationError(error: ErrorObject): string {
  const location = error.instancePath.length > 0 ? error.instancePath : '/';
  return `${location} ${error.message ?? 'is invalid'}`;
}

@Injectable()
export class ResultContractValidator {
  private readonly validator: ValidateFunction;

  constructor(config: ConfigService) {
    const configuredDir = config.get<string>('CONTRACTS_DIR');
    const contractsDir =
      configuredDir !== undefined && configuredDir.trim().length > 0
        ? configuredDir
        : resolve(process.cwd(), '../../contracts/v1');

    try {
      const forecastResult = readSchema(
        resolve(contractsDir, 'forecast-result.schema.json'),
      );
      const resultEnvelope = readSchema(
        resolve(contractsDir, 'result-envelope.schema.json'),
      );

      const ajv = new Ajv2020({ allErrors: true, strict: false });
      addFormats(ajv);
      ajv.addSchema(forecastResult, forecastResult.$id);

      this.validator = ajv.compile(resultEnvelope);
    } catch {
      // Never echo schema paths or file contents at startup.
      throw new Error('failed to load result contract schemas');
    }
  }

  validate(payload: unknown): ResultValidationResult {
    const valid = this.validator(payload);

    if (!valid) {
      return {
        ok: false,
        errors: (this.validator.errors ?? []).map(formatValidationError),
      };
    }

    return { ok: true, value: payload as ResultEnvelopePayload };
  }

  extractJobId(payload: unknown): string | undefined {
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload)
    ) {
      return undefined;
    }

    const jobId = (payload as Record<string, unknown>).jobId;

    if (typeof jobId !== 'string' || jobId.length === 0 || jobId.length > 128) {
      return undefined;
    }

    return jobId;
  }
}
