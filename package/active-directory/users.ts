import type { Connection, LdapEntry } from './connection.js';
import type { Context } from './context.js';
import { convertEntry } from './entries.js';
import { ActiveDirectoryError } from './errors.js';
import { USER_FILTER } from './filters.js';
import { groupsContaining } from './groups.js';
import {
  normalizeFilter,
  requireString,
  validateFindOptions,
  validateIncludeMembership,
  validateLookupOptions,
} from './options.js';
import { completeRanges } from './ranges.js';
import type {
  LookupOptions,
  User,
  UserFindOptions,
  UserLookupOptions,
} from './types.js';
import {
  type ParsedUsername,
  parseUsername,
  usernameFilter,
} from './usernames.js';
import { accountFlags, accountState } from './values.js';

/**
 * Attributes returned for a user unless the config sets `attributes.user`.
 * The original `activedirectory` package's defaults, plus `objectGUID` and
 * `objectSid`, which give every user a stable ID.
 */
export const DEFAULT_USER_ATTRIBUTES = [
  'distinguishedName',
  'userPrincipalName',
  'sAMAccountName',
  'mail',
  'lockoutTime',
  'whenCreated',
  'pwdLastSet',
  'userAccountControl',
  'employeeID',
  'sn',
  'givenName',
  'initials',
  'cn',
  'displayName',
  'comment',
  'description',
  'objectGUID',
  'objectSid',
];

/**
 * Requested alongside every user lookup to fill in `locked` and
 * `passwordExpired`. Consumed by `toUser`, not returned as-is.
 */
export const COMPUTED_UAC = 'msDS-User-Account-Control-Computed';

/** Attributes always requested as bytes, so they can be formatted. */
export const BINARY_ATTRIBUTES = ['objectGUID', 'objectSid'];

/** The attributes to request for users: the configured list or the defaults. */
export function userAttributesToRequest(configured?: string[]): string[] {
  return [...(configured ?? DEFAULT_USER_ATTRIBUTES), COMPUTED_UAC];
}

/**
 * Turns a directory entry into a flat `User`: readable values (see
 * `convertEntry`), plus the `userAccountControl` bits as readable flags.
 */
export function toUser(entry: LdapEntry): User {
  const user = convertEntry(entry);
  const computedKey = COMPUTED_UAC.toLowerCase();
  let userAccountControl: number | undefined;
  let computed: number | undefined;

  for (const [name, value] of Object.entries(user)) {
    const key = name.toLowerCase();
    if (key === computedKey) {
      // Only used for the flags below, never returned as-is.
      delete user[name];
      if (typeof value === 'number') computed = value;
    } else if (key === 'useraccountcontrol' && typeof value === 'number') {
      userAccountControl = value;
    }
  }

  if (userAccountControl !== undefined) {
    Object.assign(user, accountFlags(userAccountControl));
  }
  if (computed !== undefined) {
    Object.assign(user, accountState(computed));
  }

  return user as User;
}

/** The error for a username that matches several accounts. */
export function ambiguousUsername(
  username: string,
  count: number,
): ActiveDirectoryError {
  return new ActiveDirectoryError(
    'operation_failed',
    `"${username}" matches ${count} accounts. Use a userPrincipalName or distinguished name, which are unique.`,
  );
}

/**
 * Searches for users matching `match` (a filter) over an open connection,
 * within the lookup options, with every ranged attribute completed.
 */
export async function searchUsers(
  connection: Connection,
  context: Context,
  match: string | undefined,
  options: LookupOptions & { sizeLimit?: number },
  attributes?: string[],
): Promise<LdapEntry[]> {
  const entries = await connection.search(options.baseDN ?? context.baseDN, {
    filter: match ? `(&${USER_FILTER}${match})` : USER_FILTER,
    attributes:
      attributes ??
      (options.attributes
        ? userAttributesToRequest(options.attributes)
        : context.userAttributes),
    binaryAttributes: BINARY_ATTRIBUTES,
    ...(options.sizeLimit ? { sizeLimit: options.sizeLimit } : {}),
  });
  const complete: LdapEntry[] = [];
  for (const entry of entries) {
    complete.push(await completeRanges(connection, entry));
  }
  return complete;
}

/**
 * The single user a username refers to, searched from the config's `baseDN`.
 * Throws if it matches several accounts.
 */
export async function resolveUser(
  connection: Connection,
  context: Context,
  username: string,
  parsed: ParsedUsername,
): Promise<LdapEntry | undefined> {
  const entries = await searchUsers(
    connection,
    context,
    usernameFilter(parsed),
    {},
    ['distinguishedName'],
  );
  const [entry, ...others] = entries;
  if (others.length > 0) throw ambiguousUsername(username, entries.length);
  return entry;
}

/** Converts users, adding `groups` to each when membership was asked for. */
async function toUsers(
  connection: Connection,
  context: Context,
  entries: LdapEntry[],
  includeMembership: boolean | undefined,
): Promise<User[]> {
  const users = entries.map(toUser);
  if (includeMembership) {
    for (const user of users) {
      user.groups = await groupsContaining(connection, context, user.dn);
    }
  }
  return users;
}

/**
 * Finds one user by `jdoe`, `jdoe@corp.com`, `CORP\jdoe` or a distinguished
 * name. Returns `undefined` if there is no such user; throws if the username
 * matches more than one account.
 */
export async function findUser(
  context: Context,
  username: string,
  options: UserLookupOptions = {},
): Promise<User | undefined> {
  const parsed = parseUsername(requireString(username, 'username'));
  validateLookupOptions(options);
  validateIncludeMembership(options);

  return context.run(async (connection) => {
    const entries = await searchUsers(
      connection,
      context,
      usernameFilter(parsed),
      options,
    );
    if (entries.length > 1) throw ambiguousUsername(username, entries.length);
    const [user] = await toUsers(
      connection,
      context,
      entries,
      options.includeMembership,
    );
    return user;
  });
}

/**
 * Finds every user matching an LDAP filter, such as `cn=*George*` or
 * `(department=Sales)`. The filter is combined with the default user filter,
 * so only user accounts are returned. Without a filter, returns every user.
 *
 * The filter is used as written: escape any user input in it with
 * `escapeFilter`.
 */
export async function findUsers(
  context: Context,
  filter?: string,
  options: UserFindOptions = {},
): Promise<User[]> {
  const match =
    filter === undefined
      ? undefined
      : normalizeFilter(requireString(filter, 'filter'));
  validateFindOptions(options);
  validateIncludeMembership(options);

  return context.run(async (connection) => {
    const entries = await searchUsers(connection, context, match, options);
    return toUsers(connection, context, entries, options.includeMembership);
  });
}

/** Whether a user exists, by any username form. */
export async function userExists(
  context: Context,
  username: string,
  options: Pick<LookupOptions, 'baseDN'> = {},
): Promise<boolean> {
  const parsed = parseUsername(requireString(username, 'username'));
  validateLookupOptions(options);

  // Only the DN is needed to know the account exists.
  const entries = await context.run((connection) =>
    searchUsers(connection, context, usernameFilter(parsed), options, [
      'distinguishedName',
    ]),
  );
  return entries.length > 0;
}
