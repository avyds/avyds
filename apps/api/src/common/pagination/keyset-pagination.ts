import { BadRequestException } from '@nestjs/common';

const CURSOR_SEPARATOR = '|';

export interface KeysetCursor {
  createdAt: Date;
  id: string;
}

export interface KeysetCursorWhere {
  OR?: Array<
    { createdAt: { lt: Date } } | { createdAt: Date; id: { lt: string } }
  >;
}

export interface KeysetPage<T> {
  items: T[];
  nextCursor: string | null;
}

function invalidCursor(): BadRequestException {
  return new BadRequestException({
    code: 'INVALID_REQUEST',
    message: 'invalid cursor',
  });
}

/**
 * Cursors are opaque to clients and encode the full (createdAt, id) sort key so
 * pages stay stable when rows share a timestamp.
 */
export function encodeKeysetCursor(cursor: KeysetCursor): string {
  return Buffer.from(
    `${cursor.createdAt.toISOString()}${CURSOR_SEPARATOR}${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

export function decodeKeysetCursor(
  raw: string | undefined,
): KeysetCursor | null {
  if (!raw) {
    return null;
  }

  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  const separator = decoded.lastIndexOf(CURSOR_SEPARATOR);

  if (separator <= 0) {
    throw invalidCursor();
  }

  const createdAt = new Date(decoded.slice(0, separator));
  const id = decoded.slice(separator + CURSOR_SEPARATOR.length);

  if (Number.isNaN(createdAt.getTime()) || id.length === 0) {
    throw invalidCursor();
  }

  return { createdAt, id };
}

/**
 * Filters strictly older than the cursor in the (createdAt desc, id desc)
 * order used by every keyset list.
 */
export function keysetCursorWhere(
  cursor: KeysetCursor | null,
): KeysetCursorWhere {
  if (!cursor) {
    return {};
  }

  return {
    OR: [
      { createdAt: { lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, id: { lt: cursor.id } },
    ],
  };
}

/**
 * Expects the caller to fetch `limit + 1` rows. Returns the trimmed page and a
 * cursor pointing at the last returned row.
 */
export function toKeysetPage<T extends { createdAt: Date; id: string }>(
  rows: T[],
  limit: number,
): KeysetPage<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items.at(-1);

  return {
    items,
    nextCursor:
      hasMore && last
        ? encodeKeysetCursor({ createdAt: last.createdAt, id: last.id })
        : null,
  };
}
