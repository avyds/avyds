import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { ResultContractValidator } from './result-contract.validator';

const CONTRACTS_DIR = resolve(__dirname, '../../../../../contracts/v1');

function readFixture(name: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(resolve(CONTRACTS_DIR, 'fixtures', name), 'utf8'),
  ) as Record<string, unknown>;
}

function createValidator(
  contractsDir = CONTRACTS_DIR,
): ResultContractValidator {
  const config = {
    get: (key: string) => (key === 'CONTRACTS_DIR' ? contractsDir : undefined),
  } as unknown as ConfigService;

  return new ResultContractValidator(config);
}

describe('ResultContractValidator', () => {
  const validator = createValidator();

  it.each([
    'result-envelope.ok.json',
    'result-envelope.error.json',
    'result-envelope.running.json',
  ])('accepts a valid v1 fixture: %s', (fixture) => {
    const result = validator.validate(readFixture(fixture));

    expect(result.ok).toBe(true);
  });

  it('accepts a strategy forecast result with chart overlays', () => {
    const result = validator.validate({
      schemaVersion: 'result.v1',
      jobId: '00000000-0000-4000-8000-000000000001',
      status: 'OK',
      attempt: 0,
      producedAt: '2026-11-12T12:00:10Z',
      durationMs: 10,
      result: readFixture('forecast-result.strategy.json'),
    });

    expect(result.ok).toBe(true);
  });

  it('rejects an unknown schema version', () => {
    const result = validator.validate({
      ...readFixture('result-envelope.running.json'),
      schemaVersion: 'result.v2',
    });

    expect(result).toEqual({
      ok: false,
      errors: expect.arrayContaining([expect.stringContaining('/')]),
    });
  });

  it('rejects an invalid forecast result payload', () => {
    const fixture = readFixture('result-envelope.ok.json');
    const result = validator.validate({
      ...fixture,
      result: { schemaVersion: 'forecast.v1' },
    });

    expect(result.ok).toBe(false);
  });

  it('extracts jobId from valid and invalid payload shapes', () => {
    expect(
      validator.extractJobId(readFixture('result-envelope.running.json')),
    ).toBe('00000000-0000-4000-8000-000000000001');
    expect(
      validator.extractJobId({ schemaVersion: 'result.v2', jobId: 'abc' }),
    ).toBe('abc');
    expect(validator.extractJobId({ jobId: '' })).toBeUndefined();
    expect(validator.extractJobId({ jobId: 123 })).toBeUndefined();
    expect(validator.extractJobId(null)).toBeUndefined();
    expect(validator.extractJobId('not-an-object')).toBeUndefined();
  });

  it('fails startup safely when contract files are missing', () => {
    expect(() => createValidator('/tmp/opencode/missing-contracts')).toThrow(
      'failed to load result contract schemas',
    );
  });
});
