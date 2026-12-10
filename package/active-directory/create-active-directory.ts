import { authenticate } from './authenticate.js';
import { type OpenConnection, openConnection } from './connection.js';
import { createContext } from './context.js';
import { ActiveDirectoryError } from './errors.js';
import { find, findDeletedObjects } from './find.js';
import { findGroup, findGroups, groupExists } from './groups.js';
import {
  getGroupMembershipForGroup,
  getGroupMembershipForUser,
  getUsersForGroup,
  isUserMemberOf,
} from './membership.js';
import { validateTimeout, validateUrl } from './options.js';
import { getRootDSEFor } from './root-dse.js';
import type { ActiveDirectory, ActiveDirectoryConfig } from './types.js';
import { findUser, findUsers, userExists } from './users.js';

/**
 * Creates an Active Directory client. Nothing connects until a method is
 * called; each call opens its own connection and closes it when done.
 *
 * Throws an `ActiveDirectoryError` with code `invalid_input` if the config is
 * incomplete.
 *
 * @example
 * const ad = createActiveDirectory({
 *   url: 'ldaps://dc1.corp.example.com',
 *   baseDN: 'DC=corp,DC=example,DC=com',
 *   username: 'svc-app@corp.example.com',
 *   password: process.env.AD_PASSWORD ?? '',
 * });
 * await ad.testConnection();
 */
export function createActiveDirectory(
  config: ActiveDirectoryConfig,
): ActiveDirectory {
  return createActiveDirectoryWith(config, openConnection);
}

/**
 * `createActiveDirectory` with the connection factory passed in, so tests can
 * supply a fake one. Not exported from the package.
 */
export function createActiveDirectoryWith(
  config: ActiveDirectoryConfig,
  open: OpenConnection,
): ActiveDirectory {
  validateConfig(config);
  const context = createContext(config, open);

  return {
    authenticate(username, password) {
      return authenticate(context, username, password);
    },
    findUser(username, options) {
      return findUser(context, username, options);
    },
    findUsers(filter, options) {
      return findUsers(context, filter, options);
    },
    userExists(username, options) {
      return userExists(context, username, options);
    },
    findGroup(groupName, options) {
      return findGroup(context, groupName, options);
    },
    findGroups(filter, options) {
      return findGroups(context, filter, options);
    },
    groupExists(groupName, options) {
      return groupExists(context, groupName, options);
    },
    isUserMemberOf(username, groupName) {
      return isUserMemberOf(context, username, groupName);
    },
    getGroupMembershipForUser(username, options) {
      return getGroupMembershipForUser(context, username, options);
    },
    getGroupMembershipForGroup(groupName, options) {
      return getGroupMembershipForGroup(context, groupName, options);
    },
    getUsersForGroup(groupName, options) {
      return getUsersForGroup(context, groupName, options);
    },
    find(filter, options) {
      return find(context, filter, options);
    },
    findDeletedObjects(filter, options) {
      return findDeletedObjects(context, filter, options);
    },
    getRootDSE(options) {
      return getRootDSEFor(context, options);
    },
    async testConnection() {
      await context.run(async () => {});
    },
  };
}

function validateConfig(config: ActiveDirectoryConfig): void {
  if (typeof config !== 'object' || config === null) {
    throw invalid('config must be an object.');
  }
  const { url, baseDN, username, password, timeout, attributes } = config;

  validateUrl(url, 'config.url');
  if (typeof baseDN !== 'string' || baseDN.trim() === '') {
    throw invalid(
      'config.baseDN must be a non-empty string, e.g. "DC=corp,DC=example,DC=com".',
    );
  }
  if (typeof username !== 'string' || username.trim() === '') {
    throw invalid('config.username must be a non-empty string.');
  }
  // An empty password makes many servers treat the login as anonymous and
  // report success, so it is rejected outright.
  if (typeof password !== 'string' || password === '') {
    throw invalid('config.password must be a non-empty string.');
  }
  validateTimeout(timeout, 'config.timeout');
  if (attributes !== undefined) {
    for (const kind of ['user', 'group'] as const) {
      const list = attributes[kind];
      if (
        list !== undefined &&
        (!Array.isArray(list) ||
          !list.every((name) => typeof name === 'string'))
      ) {
        throw invalid(
          `config.attributes.${kind} must be an array of attribute names.`,
        );
      }
    }
  }
}

function invalid(message: string): ActiveDirectoryError {
  return new ActiveDirectoryError('invalid_input', message);
}
