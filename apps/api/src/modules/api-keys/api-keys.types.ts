export const API_KEY_PREFIX_BYTES = 8;
export const API_KEY_SECRET_BYTES = 32;
export const API_KEY_CREATE_ATTEMPTS = 3;

/**
 * Hard ceiling on API key rows per user. Every minted key counts, including
 * revoked ones: the cap bounds credential history and minting, and revoked
 * rows stay in the table for audit and last-used history.
 */
export const API_KEY_MAX_PER_USER = 100;

/**
 * Full key format: sgk_<16 hex prefix>_<64 hex secret>.
 * Only the prefix and a SHA-256 hash of the secret are persisted.
 */
export const API_KEY_PATTERN = /^sgk_([a-f0-9]{16})_([a-f0-9]{64})$/;

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
}

export interface CreatedApiKey {
  record: ApiKeyRecord;
  key: string;
}
