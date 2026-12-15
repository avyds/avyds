import { Transform } from 'class-transformer';

export function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export const NormalizeEmail = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => normalizeEmail(value));
