import type { Context } from './context.js';
import { inChain } from './filters.js';
import { groupsContaining, resolveGroup } from './groups.js';
import { requireName, requireString, validateFindOptions } from './options.js';
import type { FindOptions, Group, User } from './types.js';
import { parseUsername } from './usernames.js';
import { resolveUser, searchUsers, toUser } from './users.js';

/*
 * Nested membership is followed by AD itself, with the
 * LDAP_MATCHING_RULE_IN_CHAIN filter (see `inChain`): one search answers
 * "every group this user is in, at any depth", instead of walking the groups
 * one level at a time as the original package did.
 */

/** Whether a user belongs to a group, directly or through nested groups. */
export async function isUserMemberOf(
  context: Context,
  username: string,
  groupName: string,
): Promise<boolean> {
  const parsed = parseUsername(requireString(username, 'username'));
  const name = requireName(groupName, 'groupName');

  return context.run(async (connection) => {
    const user = await resolveUser(connection, context, username, parsed);
    if (user === undefined) return false;
    const group = await resolveGroup(connection, context, name);
    if (group === undefined) return false;

    // The user's own entry matches only if it is in the group's chain.
    const matches = await connection.search(user.dn, {
      filter: inChain('memberOf', group.dn),
      scope: 'base',
      attributes: ['distinguishedName'],
    });
    return matches.length > 0;
  });
}

/** Every group a user belongs to, directly or through nested groups. */
export async function getGroupMembershipForUser(
  context: Context,
  username: string,
  options: FindOptions = {},
): Promise<Group[]> {
  const parsed = parseUsername(requireString(username, 'username'));
  validateFindOptions(options);

  return context.run(async (connection) => {
    const user = await resolveUser(connection, context, username, parsed);
    if (user === undefined) return [];
    return groupsContaining(connection, context, user.dn, options);
  });
}

/** Every group a group belongs to, directly or through nested groups. */
export async function getGroupMembershipForGroup(
  context: Context,
  groupName: string,
  options: FindOptions = {},
): Promise<Group[]> {
  const name = requireName(groupName, 'groupName');
  validateFindOptions(options);

  return context.run(async (connection) => {
    const group = await resolveGroup(connection, context, name);
    if (group === undefined) return [];
    return groupsContaining(connection, context, group.dn, options);
  });
}

/** Every user in a group, directly or through nested groups. */
export async function getUsersForGroup(
  context: Context,
  groupName: string,
  options: FindOptions = {},
): Promise<User[]> {
  const name = requireName(groupName, 'groupName');
  validateFindOptions(options);

  return context.run(async (connection) => {
    const group = await resolveGroup(connection, context, name);
    if (group === undefined) return [];
    const entries = await searchUsers(
      connection,
      context,
      inChain('memberOf', group.dn),
      options,
    );
    return entries.map(toUser);
  });
}
