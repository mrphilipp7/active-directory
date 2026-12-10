/**
 * Runs every method once against a real Active Directory server and prints
 * a pass/fail line for each. Read-only: it never changes the directory.
 *
 *   bun run test:live
 *
 * Settings come from environment variables; Bun also reads them from a
 * `.env` file in the project root (gitignored):
 *
 *   AD_URL            required  ldaps://dc1.corp.example.com
 *   AD_BASE_DN        required  DC=corp,DC=example,DC=com
 *   AD_USERNAME       required  the service account, e.g. svc-app@corp.example.com
 *   AD_PASSWORD       required  its password
 *   AD_CA_FILE        optional  PEM file of an internal certificate authority
 *   AD_TLS_SERVERNAME optional  the host name on the server's certificate, when
 *                               AD_URL uses another name or an IP address
 *   AD_TEST_USER      optional  a sAMAccountName to log in as and look up, e.g. jdoe
 *   AD_TEST_PASSWORD  optional  that user's password (enables the login checks)
 *   AD_TEST_GROUP     optional  the cn of a group AD_TEST_USER belongs to;
 *                               best if the membership is through a nested group
 *   AD_NETBIOS_DOMAIN optional  e.g. CORP, to check CORP\jdoe logins
 *   AD_LARGE_GROUP    optional  the cn of a group with more than 1,500 members
 *   AD_INCLUDE_FAILED_LOGINS=1  optional  also try one wrong password for
 *                               AD_TEST_USER and one for the service account.
 *                               Each counts toward the account's lockout
 *                               threshold, so it is off by default.
 */
import { existsSync, readFileSync } from 'node:fs';

import {
  ActiveDirectoryError,
  createActiveDirectory,
  escapeFilter,
  getRootDSE,
  type User,
} from '../package/active-directory/index.js';

type Outcome = 'pass' | 'fail' | 'skip';
const results: { name: string; outcome: Outcome; detail: string }[] = [];

function env(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === '' ? undefined : value;
}

function report(name: string, outcome: Outcome, detail: string): void {
  results.push({ name, outcome, detail });
  const mark = { pass: '✓', fail: '✗', skip: '-' }[outcome];
  console.log(`${mark} ${name}${detail ? ` — ${detail}` : ''}`);
}

/** Runs one check. `run` returns a detail line, or throws to fail. */
async function check(
  name: string,
  run: () => Promise<string>,
  skipReason?: string,
): Promise<void> {
  if (skipReason) {
    report(name, 'skip', skipReason);
    return;
  }
  try {
    report(name, 'pass', await run());
  } catch (error) {
    const detail =
      error instanceof ActiveDirectoryError
        ? `${error.code}: ${error.message}`
        : error instanceof Error
          ? error.message
          : String(error);
    report(name, 'fail', detail);
  }
}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SID = /^S-1-\d+(-\d+)+$/;

// --- Setup -----------------------------------------------------------------

const url = env('AD_URL');
const baseDN = env('AD_BASE_DN');
const username = env('AD_USERNAME');
const password = env('AD_PASSWORD');
if (!url || !baseDN || !username || !password) {
  console.error(
    'Set AD_URL, AD_BASE_DN, AD_USERNAME and AD_PASSWORD (see the top of tests/live-ad.ts).',
  );
  process.exit(2);
}

const caFile = env('AD_CA_FILE');
if (caFile && !existsSync(caFile)) {
  console.error(
    `AD_CA_FILE points to ${caFile}, which doesn't exist. Fix the path, or remove AD_CA_FILE if the server's certificate is publicly trusted.`,
  );
  process.exit(2);
}
const servername = env('AD_TLS_SERVERNAME');
const tlsOptions =
  caFile || servername
    ? {
        ...(caFile ? { ca: readFileSync(caFile) } : {}),
        ...(servername ? { servername } : {}),
      }
    : undefined;
const config = {
  url,
  baseDN,
  username,
  password,
  ...(tlsOptions ? { tlsOptions } : {}),
};
const ad = createActiveDirectory(config);

const testUser = env('AD_TEST_USER');
const testPassword = env('AD_TEST_PASSWORD');
const testGroup = env('AD_TEST_GROUP');
const netbios = env('AD_NETBIOS_DOMAIN');
const largeGroup = env('AD_LARGE_GROUP');
const failedLogins = env('AD_INCLUDE_FAILED_LOGINS') === '1';

const needUser = testUser ? undefined : 'set AD_TEST_USER';
const needLogin =
  testUser && testPassword
    ? undefined
    : 'set AD_TEST_USER and AD_TEST_PASSWORD';
const needGroup =
  testUser && testGroup ? undefined : 'set AD_TEST_USER and AD_TEST_GROUP';
/** For checks that compare against the user `findUser` returned. */
const needFoundUser = () =>
  needUser ?? (user ? undefined : 'needs findUser(sAMAccountName) to pass');
const needFailed = failedLogins ? needLogin : 'set AD_INCLUDE_FAILED_LOGINS=1';

console.log(`Testing against ${url} (baseDN ${baseDN})\n`);

// --- Server ----------------------------------------------------------------

await check('getRootDSE(url), no login', async () => {
  const rootDSE = await getRootDSE(url, tlsOptions ? { tlsOptions } : {});
  expect(rootDSE.defaultNamingContext, 'no defaultNamingContext');
  expect(rootDSE.currentTime instanceof Date, 'currentTime is not a Date');
  return `domain ${rootDSE.defaultNamingContext}, host ${rootDSE.dnsHostName}`;
});

await check('ad.getRootDSE()', async () => {
  const rootDSE = await ad.getRootDSE({ attributes: ['dnsHostName'] });
  expect(rootDSE.dnsHostName, 'no dnsHostName');
  return rootDSE.dnsHostName as string;
});

await check('testConnection()', async () => {
  await ad.testConnection();
  return 'service account logged in';
});

if (results.at(-1)?.outcome === 'fail') {
  console.log('\nStopping: every other check needs a working connection.');
  process.exit(1);
}

// --- Users -----------------------------------------------------------------

let user: User | undefined;
await check(
  'findUser(sAMAccountName)',
  async () => {
    user = await ad.findUser(testUser as string);
    expect(user, `"${testUser}" not found`);
    expect(user.whenCreated instanceof Date, 'whenCreated is not a Date');
    expect(
      typeof user.userAccountControl === 'number',
      'userAccountControl is not a number',
    );
    expect(typeof user.disabled === 'boolean', 'disabled is not a boolean');
    expect(typeof user.locked === 'boolean', 'locked is not a boolean');
    expect(GUID.test(user.objectGUID ?? ''), `objectGUID "${user.objectGUID}"`);
    expect(SID.test(user.objectSid ?? ''), `objectSid "${user.objectSid}"`);
    return `${user.dn}, guid ${user.objectGUID}, locked ${user.locked}, disabled ${user.disabled}`;
  },
  needUser,
);

await check(
  'findUser(userPrincipalName) and findUser(dn)',
  async () => {
    expect(user?.userPrincipalName, 'the user has no userPrincipalName');
    const byUpn = await ad.findUser(user.userPrincipalName);
    const byDn = await ad.findUser(user.dn);
    expect(byUpn?.dn === user.dn, 'UPN lookup found a different entry');
    expect(byDn?.dn === user.dn, 'DN lookup found a different entry');
    return 'same user by every form';
  },
  needFoundUser(),
);

await check(
  'findUser(DOMAIN\\user)',
  async () => {
    const found = await ad.findUser(`${netbios}\\${testUser}`);
    expect(found?.dn === user?.dn, 'found a different entry');
    return `${netbios}\\${testUser}`;
  },
  needFoundUser() ?? (netbios ? undefined : 'set AD_NETBIOS_DOMAIN'),
);

await check(
  'userExists()',
  async () => {
    expect(await ad.userExists(testUser as string), 'userExists is false');
    const missing = `no-such-user-${Date.now()}`;
    expect(!(await ad.userExists(missing)), 'a made-up user exists');
    return 'true for the user, false for a made-up name';
  },
  needUser,
);

await check(
  'findUsers(filter) and sizeLimit',
  async () => {
    const exact = await ad.findUsers(
      `(sAMAccountName=${escapeFilter(testUser as string)})`,
    );
    expect(exact.length === 1, `expected 1 user, got ${exact.length}`);
    const some = await ad.findUsers('(sAMAccountName=*)', { sizeLimit: 5 });
    expect(some.length <= 5, `sizeLimit 5 returned ${some.length}`);
    return `1 exact match; sizeLimit 5 returned ${some.length}`;
  },
  needUser,
);

await check('findUsers() paging', async () => {
  const everyone = await ad.findUsers(undefined, {
    attributes: ['sAMAccountName'],
  });
  return everyone.length > 1000
    ? `${everyone.length} users: paged past 1,000`
    : `${everyone.length} users (paging is only exercised past 1,000)`;
});

// --- Authentication --------------------------------------------------------

await check(
  'authenticate(), every username form',
  async () => {
    const forms = [testUser as string, user?.userPrincipalName, user?.dn];
    if (netbios) forms.push(`${netbios}\\${testUser}`);
    for (const form of forms.filter((f): f is string => Boolean(f))) {
      const result = await ad.authenticate(form, testPassword as string);
      expect(
        result.ok,
        `"${form}" failed: ${result.ok ? '' : `${result.reason} (${result.message})`}`,
      );
    }
    return `${forms.filter(Boolean).length} forms logged in`;
  },
  needLogin,
);

await check('authenticate() unknown user', async () => {
  const result = await ad.authenticate(`no-such-user-${Date.now()}`, 'x');
  expect(
    !result.ok && result.reason === 'invalid_credentials',
    JSON.stringify(result),
  );
  return 'invalid_credentials, without a login attempt';
});

await check(
  'authenticate() wrong password',
  async () => {
    const result = await ad.authenticate(
      testUser as string,
      `${testPassword}-wrong`,
    );
    expect(!result.ok, 'a wrong password logged in');
    expect(result.reason === 'invalid_credentials', `reason ${result.reason}`);
    return 'invalid_credentials (1 failed login recorded on the account)';
  },
  needFailed,
);

await check(
  'testConnection() with a wrong service password',
  async () => {
    const wrong = createActiveDirectory({
      ...config,
      password: `${password}-wrong`,
    });
    try {
      await wrong.testConnection();
    } catch (error) {
      expect(
        error instanceof ActiveDirectoryError &&
          error.code === 'service_bind_failed',
        `expected service_bind_failed, got ${String(error)}`,
      );
      return 'service_bind_failed (1 failed login recorded on the service account)';
    }
    throw new Error('a wrong service password logged in');
  },
  failedLogins ? undefined : 'set AD_INCLUDE_FAILED_LOGINS=1',
);

// --- Groups and membership -------------------------------------------------

await check(
  'findGroup(), groupExists(), findGroups()',
  async () => {
    const group = await ad.findGroup(testGroup as string);
    expect(group, `group "${testGroup}" not found`);
    expect(await ad.groupExists(testGroup as string), 'groupExists is false');
    const groups = await ad.findGroups(
      `(cn=${escapeFilter(testGroup as string)})`,
    );
    expect(groups.length >= 1, 'findGroups found nothing');
    return `${group.dn}, guid ${group.objectGUID}`;
  },
  testGroup ? undefined : 'set AD_TEST_GROUP',
);

await check(
  'isUserMemberOf()',
  async () => {
    expect(
      await ad.isUserMemberOf(testUser as string, testGroup as string),
      `${testUser} is not reported as a member of ${testGroup}`,
    );
    return 'true';
  },
  needGroup,
);

await check(
  'getGroupMembershipForUser() and includeMembership',
  async () => {
    const groups = await ad.getGroupMembershipForUser(testUser as string);
    const names = groups.map((group) => group.cn?.toLowerCase());
    expect(
      names.includes(testGroup?.toLowerCase()),
      `${testGroup} is not in the list`,
    );
    const withGroups = await ad.findUser(testUser as string, {
      includeMembership: true,
    });
    expect(
      withGroups?.groups?.length === groups.length,
      'includeMembership gave a different count',
    );
    const direct =
      (await ad.findUser(testUser as string, { attributes: ['memberOf'] }))
        ?.memberOf?.length ?? 0;
    return `${groups.length} groups (${direct} direct, so ${groups.length - direct} through nesting)`;
  },
  needGroup,
);

await check(
  'getUsersForGroup()',
  async () => {
    const members = await ad.getUsersForGroup(testGroup as string);
    expect(
      members.some((member) => member.dn === user?.dn),
      `${testUser} is not among ${members.length} members`,
    );
    return `${members.length} users`;
  },
  needGroup,
);

await check(
  'getGroupMembershipForGroup()',
  async () => {
    const parents = await ad.getGroupMembershipForGroup(testGroup as string);
    return `${parents.length} parent groups`;
  },
  testGroup ? undefined : 'set AD_TEST_GROUP',
);

await check(
  'findGroup() member list past 1,500',
  async () => {
    const group = await ad.findGroup(largeGroup as string, {
      attributes: ['member'],
    });
    const count = group?.member?.length ?? 0;
    expect(count > 1500, `only ${count} members came back`);
    return `${count} members`;
  },
  largeGroup ? undefined : 'set AD_LARGE_GROUP',
);

// --- Search ----------------------------------------------------------------

await check(
  'find()',
  async () => {
    const result = await ad.find(
      `(sAMAccountName=${escapeFilter(testUser as string)})`,
    );
    expect(
      result.users.length === 1,
      `expected 1 user, got ${result.users.length}`,
    );
    return `${result.users.length} user, ${result.groups.length} groups, ${result.other.length} other`;
  },
  needUser,
);

await check('findDeletedObjects()', async () => {
  const deleted = await ad.findDeletedObjects(undefined, { sizeLimit: 5 });
  return deleted.length > 0
    ? `${deleted.length} found, e.g. ${deleted[0]?.dn}`
    : '0 found (empty is normal without permission to list deleted objects)';
});

// --- Summary ---------------------------------------------------------------

const count = (outcome: Outcome) =>
  results.filter((result) => result.outcome === outcome).length;
console.log(
  `\n${count('pass')} passed, ${count('fail')} failed, ${count('skip')} skipped`,
);
process.exit(count('fail') > 0 ? 1 : 0);
