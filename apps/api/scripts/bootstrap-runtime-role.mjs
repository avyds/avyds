// Idempotent least-privilege runtime-role bootstrap (issue #21).
//
// Renders prisma/bootstrap-runtime-role.sql with values taken ONLY from the
// environment and executes it through `prisma db execute` as the owner
// (DIRECT_URL), before every `prisma migrate deploy`. The runtime password
// is written to a short-lived temp SQL file (mode 0600, deleted afterwards)
// and is never printed. Role/database identifiers are validated/escaped
// before substitution; the password is single-quote escaped and rejected
// when it contains control characters.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const apiDir = join(scriptDir, '..');
const templatePath = join(apiDir, 'prisma', 'bootstrap-runtime-role.sql');

const ROLE_RE = /^[a-z_][a-z0-9_]{0,62}$/;

function fail(message) {
  console.error(`bootstrap-runtime-role: ${message}`);
  process.exit(1);
}

function escapeIdent(value) {
  return value.replaceAll('"', '""');
}

function escapeLiteral(value) {
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    fail('RUNTIME_DB_PASSWORD contains control characters');
  }
  return value.replaceAll("'", "''");
}

const runtimeUser = process.env.RUNTIME_DB_USER || 'signalo_runtime';
if (!ROLE_RE.test(runtimeUser)) {
  fail('RUNTIME_DB_USER must match [a-z_][a-z0-9_]* (max 63 chars)');
}

const runtimePassword = process.env.RUNTIME_DB_PASSWORD || '';
if (!runtimePassword) {
  fail(
    'RUNTIME_DB_PASSWORD is required (fresh installs: make env; ' +
      'existing infra/.env: scripts/ensure-runtime-db-env.sh appends it)',
  );
}

const targetUrl = process.env.DIRECT_URL || process.env.DATABASE_URL || '';
if (!targetUrl) {
  fail('DIRECT_URL (owner connection) is required to bootstrap the runtime role');
}

let parsed;
try {
  parsed = new URL(targetUrl);
} catch {
  fail('DIRECT_URL is not a valid URL');
}
const ownerRole = decodeURIComponent(parsed.username || '');
const databaseName = decodeURIComponent((parsed.pathname || '').replace(/^\//, ''));
if (!ownerRole || !databaseName) {
  fail('DIRECT_URL must contain a user and a database name');
}
if (runtimeUser === ownerRole) {
  fail('RUNTIME_DB_USER must differ from the DIRECT_URL owner user');
}

const sql = readFileSync(templatePath, 'utf8')
  .replaceAll('__RUNTIME_ROLE__', escapeIdent(runtimeUser))
  .replaceAll('__RUNTIME_DB_PASSWORD__', escapeLiteral(runtimePassword))
  .replaceAll('__OWNER_ROLE__', escapeIdent(ownerRole))
  .replaceAll('__DATABASE_NAME__', escapeIdent(databaseName));

if (/__[A-Z_]+__/.test(sql)) {
  fail('unsubstituted placeholder remains in bootstrap SQL template');
}

const tmpFile = join(
  tmpdir(),
  `signalo-bootstrap-runtime-role-${process.pid}-${Date.now()}.sql`,
);
writeFileSync(tmpFile, sql, { mode: 0o600 });

const localPrisma = join(apiDir, 'node_modules', '.bin', 'prisma');
const [command, args] = existsSync(localPrisma)
  ? [localPrisma, ['db', 'execute', '--file', tmpFile, '--schema', join(apiDir, 'prisma', 'schema.prisma')]]
  : [
      'npx',
      [
        '--no-install',
        'prisma',
        'db',
        'execute',
        '--file',
        tmpFile,
        '--schema',
        join(apiDir, 'prisma', 'schema.prisma'),
      ],
    ];

let result;
try {
  result = spawnSync(command, args, { stdio: 'inherit', env: process.env });
} finally {
  rmSync(tmpFile, { force: true });
}

if (result.error) {
  fail(`could not run prisma db execute: ${result.error.message}`);
}
if (result.status !== 0) {
  fail('prisma db execute failed; runtime role was not bootstrapped');
}

console.log(
  `bootstrap-runtime-role: role "${runtimeUser}" ensured in database "${databaseName}" ` +
    `(owner "${ownerRole}"); password taken from RUNTIME_DB_PASSWORD (value not printed)`,
);
