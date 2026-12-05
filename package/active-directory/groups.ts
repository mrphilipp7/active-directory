import type { Connection, LdapEntry } from './connection.js';
import type { Context } from './context.js';
import { convertEntry } from './entries.js';
import { ActiveDirectoryError } from './errors.js';
import { escapeFilter, GROUP_FILTER, inChain } from './filters.js';
import {
  normalizeFilter,
  requireName,
  requireString,
  validateFindOptions,
  validateLookupOptions,
} from './options.js';
import { completeRanges } from './ranges.js';
import type { FindOptions, Group, LookupOptions } from './types.js';
import { isDistinguishedName } from './usernames.js';

/**
 * Attributes returned for a group unless the config sets `attributes.group`.
 * The original `activedirectory` package's defaults, plus `objectGUID` and
 * `objectSid`, which give every group a stable ID.
 */
export const DEFAULT_GROUP_ATTRIBUTES = [
  'distinguishedName',
  'objectCategory',
  'cn',
  'description',
  'objectGUID',
  'objectSid',
];

/** Attributes always requested as bytes, so they can be formatted. */
const BINARY_ATTRIBUTES = ['objectGUID', 'objectSid'];

/** The attributes to request for groups: the configured list or the defaults. */
export function groupAttributesToRequest(configured?: string[]): string[] {
  return [...(configured ?? DEFAULT_GROUP_ATTRIBUTES)];
}

/** Turns a directory entry into a flat `Group` with readable values. */
export function toGroup(entry: LdapEntry): Group {
  return convertEntry(entry) as Group;
}

/**
 * The filter that finds a group by name: a distinguished name matches on
 * `distinguishedName`, anything else on the common name (`cn`), as in the
 * original package. Values are escaped.
 */
export function groupNameFilter(groupName: string): string {
  return isDistinguishedName(groupName)
    ? `(distinguishedName=${escapeFilter(groupName)})`
    : `(cn=${escapeFilter(groupName)})`;
}

/** The error for a group name that matches several groups. */
export function ambiguousGroupName(
  groupName: string,
  count: number,
): ActiveDirectoryError {
  return new ActiveDirectoryError(
    'operation_failed',
    `"${groupName}" matches ${count} groups. Use the group's distinguished name, which is unique.`,
  );
}

/**
 * Searches for groups matching `match` (a filter) over an open connection,
 * within the lookup options, with every ranged attribute (e.g. a large
 * group's `member`) completed.
 */
export async function searchGroups(
  connection: Connection,
  context: Context,
  match: string | undefined,
  options: LookupOptions & { sizeLimit?: number },
  attributes?: string[],
): Promise<LdapEntry[]> {
  const entries = await connection.search(options.baseDN ?? context.baseDN, {
    filter: match ? `(&${GROUP_FILTER}${match})` : GROUP_FILTER,
    attributes:
      attributes ??
      (options.attributes
        ? groupAttributesToRequest(options.attributes)
        : context.groupAttributes),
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
 * The single group a name refers to, searched from the config's `baseDN`.
 * Throws if it matches several groups.
 */
export async function resolveGroup(
  connection: Connection,
  context: Context,
  groupName: string,
): Promise<LdapEntry | undefined> {
  const entries = await searchGroups(
    connection,
    context,
    groupNameFilter(groupName),
    {},
    ['distinguishedName'],
  );
  const [entry, ...others] = entries;
  if (others.length > 0) throw ambiguousGroupName(groupName, entries.length);
  return entry;
}

/**
 * Every group containing the entry `dn`, directly or through nested groups.
 * AD follows the nesting on the server, so this is one search.
 */
export async function groupsContaining(
  connection: Connection,
  context: Context,
  dn: string,
  options: FindOptions = {},
): Promise<Group[]> {
  const entries = await searchGroups(
    connection,
    context,
    inChain('member', dn),
    options,
  );
  return entries.map(toGroup);
}

/**
 * Finds one group by common name or distinguished name. Returns `undefined`
 * if there is no such group; throws if the name matches more than one group.
 */
export async function findGroup(
  context: Context,
  groupName: string,
  options: LookupOptions = {},
): Promise<Group | undefined> {
  const name = requireName(groupName, 'groupName');
  validateLookupOptions(options);

  const entries = await context.run((connection) =>
    searchGroups(connection, context, groupNameFilter(name), options),
  );
  const [entry, ...others] = entries;
  if (others.length > 0) throw ambiguousGroupName(name, entries.length);
  return entry === undefined ? undefined : toGroup(entry);
}

/**
 * Finds every group matching an LDAP filter, such as `cn=Sales*`. The filter
 * is combined with the default group filter, so only groups are returned.
 * Without a filter, returns every group.
 */
export async function findGroups(
  context: Context,
  filter?: string,
  options: FindOptions = {},
): Promise<Group[]> {
  const match =
    filter === undefined
      ? undefined
      : normalizeFilter(requireString(filter, 'filter'));
  validateFindOptions(options);

  const entries = await context.run((connection) =>
    searchGroups(connection, context, match, options),
  );
  return entries.map(toGroup);
}

/** Whether a group exists, by common name or distinguished name. */
export async function groupExists(
  context: Context,
  groupName: string,
  options: Pick<LookupOptions, 'baseDN'> = {},
): Promise<boolean> {
  const name = requireName(groupName, 'groupName');
  validateLookupOptions(options);

  // Only the DN is needed to know the group exists.
  const entries = await context.run((connection) =>
    searchGroups(connection, context, groupNameFilter(name), options, [
      'distinguishedName',
    ]),
  );
  return entries.length > 0;
}
