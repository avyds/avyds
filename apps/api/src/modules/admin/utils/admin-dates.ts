import { adminInvalidRequest } from './admin-errors';

export interface AdminDateRange {
  gte?: Date;
  lte?: Date;
}

/**
 * Converts optional ISO-8601 query bounds to a Prisma date filter. Both bounds
 * are inclusive. An inverted range is rejected instead of silently retargeting
 * the query.
 */
export function adminDateRange(
  from?: string,
  to?: string,
): AdminDateRange | undefined {
  const gte = from ? new Date(from) : undefined;
  const lte = to ? new Date(to) : undefined;

  if (gte && Number.isNaN(gte.getTime())) {
    throw adminInvalidRequest('from must be a valid ISO-8601 date');
  }

  if (lte && Number.isNaN(lte.getTime())) {
    throw adminInvalidRequest('to must be a valid ISO-8601 date');
  }

  if (gte && lte && gte.getTime() > lte.getTime()) {
    throw adminInvalidRequest('from must be before to');
  }

  if (!gte && !lte) {
    return undefined;
  }

  return {
    ...(gte ? { gte } : {}),
    ...(lte ? { lte } : {}),
  };
}
