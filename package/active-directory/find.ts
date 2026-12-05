import type { Context } from './context.js';
import { convertEntry } from './entries.js';
import { groupsContaining, toGroup } from './groups.js';
import {
  normalizeFilter,
  requireString,
  validateFindOptions,
  validateIncludeMembership,
} from './options.js';
import { completeRanges } from './ranges.js';
import type {
  AttributeValue,
  DirectoryEntry,
  FindOptions,
  FindResult,
  UserFindOptions,
} from './types.js';
import {
  BINARY_ATTRIBUTES,
  COMPUTED_UAC,
  toUser,
  userAttributesToRequest,
} from './users.js';

type Kind = 'user' | 'group' | 'other';

/**
 * Sorts an entry by its object classes, the same way the user and group
 * filters do: users and people that aren't computers or groups are users;
 * groups that aren't computers, users or people are groups.
 */
export function kindOf(objectClasses: string[]): Kind {
  const classes = new Set(objectClasses.map((name) => name.toLowerCase()));
  const has = (name: string) => classes.has(name);
  if ((has('user') || has('person')) && !has('computer') && !has('group')) {
    return 'user';
  }
  if (has('group') && !has('computer') && !has('user') && !has('person')) {
    return 'group';
  }
  return 'other';
}

/** The attribute names, without duplicates (compared case-insensitively). */
function unique(names: string[]): string[] {
  const seen = new Set<string>();
  return names.filter((name) => {
    const key = name.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Removes attributes that were only requested for internal use. */
function without(
  entry: Record<string, AttributeValue>,
  names: Set<string>,
): void {
  for (const name of Object.keys(entry)) {
    if (names.has(name.toLowerCase())) delete entry[name];
  }
}

/** Finds every entry matching a filter, sorted into users, groups and other. */
export async function find(
  context: Context,
  filter: string,
  options: UserFindOptions = {},
): Promise<FindResult> {
  const match = normalizeFilter(requireString(filter, 'filter'));
  validateFindOptions(options);
  validateIncludeMembership(options);

  const requested = options.attributes
    ? userAttributesToRequest(options.attributes)
    : unique([...context.userAttributes, ...context.groupAttributes]);
  // objectClass is needed to sort the results; it's removed again unless the
  // caller asked for it.
  const keepObjectClass = requested.some(
    (name) => name.toLowerCase() === 'objectclass',
  );
  const internal = new Set([COMPUTED_UAC.toLowerCase()]);
  if (!keepObjectClass) internal.add('objectclass');

  return context.run(async (connection) => {
    const entries = await connection.search(options.baseDN ?? context.baseDN, {
      filter: match,
      attributes: keepObjectClass ? requested : [...requested, 'objectClass'],
      binaryAttributes: BINARY_ATTRIBUTES,
      ...(options.sizeLimit ? { sizeLimit: options.sizeLimit } : {}),
    });

    const result: FindResult = { users: [], groups: [], other: [] };
    for (const found of entries) {
      const objectClass =
        Object.entries(found.attributes).find(
          ([name]) => name.toLowerCase() === 'objectclass',
        )?.[1] ?? [];
      const kind = kindOf(objectClass);
      const complete = await completeRanges(connection, found);
      const entry = keepObjectClass
        ? complete
        : {
            ...complete,
            attributes: Object.fromEntries(
              Object.entries(complete.attributes).filter(
                ([name]) => name.toLowerCase() !== 'objectclass',
              ),
            ),
          };

      if (kind === 'user') {
        const user = toUser(entry);
        if (options.includeMembership) {
          user.groups = await groupsContaining(connection, context, user.dn);
        }
        result.users.push(user);
      } else if (kind === 'group') {
        const group = toGroup(entry);
        without(group as Record<string, AttributeValue>, internal);
        result.groups.push(group);
      } else {
        const other = convertEntry(entry);
        without(other, internal);
        result.other.push(other as DirectoryEntry);
      }
    }
    return result;
  });
}

/** Finds deleted objects in AD's Deleted Objects container. */
export async function findDeletedObjects(
  context: Context,
  filter?: string,
  options: FindOptions = {},
): Promise<DirectoryEntry[]> {
  const match =
    filter === undefined
      ? undefined
      : normalizeFilter(requireString(filter, 'filter'));
  validateFindOptions(options);

  const entries = await context.run((connection) =>
    connection.search(
      options.baseDN ?? `CN=Deleted Objects,${context.baseDN}`,
      {
        filter: match ? `(&(isDeleted=TRUE)${match})` : '(isDeleted=TRUE)',
        ...(options.attributes ? { attributes: options.attributes } : {}),
        binaryAttributes: BINARY_ATTRIBUTES,
        showDeleted: true,
        ...(options.sizeLimit ? { sizeLimit: options.sizeLimit } : {}),
      },
    ),
  );
  return entries.map((entry) => convertEntry(entry) as DirectoryEntry);
}
