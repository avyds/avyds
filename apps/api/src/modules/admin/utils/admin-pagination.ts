import {
  decodeKeysetCursor,
  encodeKeysetCursor,
  keysetCursorWhere,
  toKeysetPage,
  type KeysetCursor,
  type KeysetCursorWhere,
  type KeysetPage,
} from '../../../common/pagination/keyset-pagination';

export type AdminCursor = KeysetCursor;
export type AdminCursorWhere = KeysetCursorWhere;
export type AdminPage<T> = KeysetPage<T>;

/**
 * The admin lists share the generic keyset helpers; these aliases keep the
 * admin-facing names stable while the implementation lives in common.
 */
export function encodeAdminCursor(cursor: AdminCursor): string {
  return encodeKeysetCursor(cursor);
}

export function decodeAdminCursor(raw: string | undefined): AdminCursor | null {
  return decodeKeysetCursor(raw);
}

export function adminCursorWhere(cursor: AdminCursor | null): AdminCursorWhere {
  return keysetCursorWhere(cursor);
}

export function toAdminPage<T extends { createdAt: Date; id: string }>(
  rows: T[],
  limit: number,
): AdminPage<T> {
  return toKeysetPage(rows, limit);
}
