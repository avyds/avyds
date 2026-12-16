// Verify the least-privilege contract of the runtime DB role (issue #21).
//
// Connects with DATABASE_URL (which MUST be the runtime role in every
// environment that runs this check) and proves, without mutating real
// tables:
//   1. current_user is the runtime role, not the owner/superuser;
//   2. SELECT works on an application table (plans);
//   3. INSERT/UPDATE/DELETE work (on a TEMP table the runtime role owns
//      for the session; temp objects do not need CREATE on schema public);
//   4. DROP TABLE on an application table is denied with permission
//      denied. The attempt runs inside a transaction that is always
//      rolled back, so even a (hypothetical) successful DROP is undone
//      before this script reports failure.
//
// Exit code 0 means every check passed. Secret values are never printed.
import { PrismaClient } from '@prisma/client';

const expectedUser = process.env.RUNTIME_DB_USER || 'signalo_runtime';
const client = new PrismaClient();

function fail(message) {
  console.error(`verify-runtime-role: FAIL: ${message}`);
  process.exitCode = 1;
}

// Prisma wraps raw-query errors with leading blank lines; surface the
// single postgres `ERROR:` line (or the first non-empty line) instead.
function summarize(error) {
  const message = String(error?.message || error);
  const lines = message.split('\n').map((line) => line.trim()).filter(Boolean);
  return lines.find((line) => line.startsWith('ERROR:')) || lines[0] || 'unknown error';
}

try {
  const rows = await client.$queryRawUnsafe(
    'SELECT current_user::text AS current_user, session_user::text AS session_user',
  );
  const { current_user: currentUser, session_user: sessionUser } = rows[0];
  if (currentUser !== expectedUser || sessionUser !== expectedUser) {
    fail(
      `connected as "${currentUser}"/"${sessionUser}", expected runtime role "${expectedUser}"; ` +
        'refusing to treat an owner connection as proof',
    );
  } else {
    console.log(`verify-runtime-role: connected as runtime role "${currentUser}"`);
  }

  const planCount = await client.$queryRawUnsafe(
    'SELECT count(*)::int AS count FROM plans',
  );
  console.log(`verify-runtime-role: SELECT on plans ok (rows=${planCount[0].count})`);

  await client.$executeRawUnsafe(
    'CREATE TEMP TABLE runtime_probe (id int primary key, note text)',
  );
  await client.$executeRawUnsafe(
    "INSERT INTO runtime_probe (id, note) VALUES (1, 'probe')",
  );
  await client.$executeRawUnsafe(
    "UPDATE runtime_probe SET note = 'probe-updated' WHERE id = 1",
  );
  const probe = await client.$queryRawUnsafe(
    'SELECT note FROM runtime_probe WHERE id = 1',
  );
  await client.$executeRawUnsafe('DELETE FROM runtime_probe WHERE id = 1');
  await client.$executeRawUnsafe('DROP TABLE runtime_probe');
  if (probe[0]?.note !== 'probe-updated') {
    fail('INSERT/UPDATE/SELECT probe on temp table did not round-trip');
  } else {
    console.log('verify-runtime-role: INSERT/UPDATE/SELECT/DELETE on temp probe ok');
  }

  let dropDenied = false;
  try {
    await client.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('DROP TABLE plans');
      // Only reached when the DROP unexpectedly succeeded: throw so the
      // transaction rolls back and the table is restored.
      throw new Error('DROP unexpectedly succeeded');
    });
  } catch (error) {
    const message = String(error?.message || error);
    // PG reports DROP TABLE by a non-owner as "must be owner of table ..."
    // (SQLSTATE 42501); schema DDL by a non-owner is "permission denied".
    // Both prove the runtime role cannot drop application tables.
    if (/permission denied|must be owner of table/i.test(message)) {
      dropDenied = true;
    } else if (/DROP unexpectedly succeeded/.test(message)) {
      fail('DROP TABLE plans succeeded for the runtime role (transaction rolled back)');
    } else {
      fail(`DROP TABLE failed for an unexpected reason: ${summarize(error)}`);
    }
  }
  if (dropDenied) {
    console.log('verify-runtime-role: DROP TABLE denied for runtime role (must be owner/permission denied)');
  }
} catch (error) {
  if (!process.exitCode) {
    fail(summarize(error));
  }
} finally {
  await client.$disconnect().catch(() => {});
}

if (process.exitCode) {
  process.exit(process.exitCode);
}
console.log('verify-runtime-role: OK');
