import {
  type Connection,
  type ConnectionConfig,
  LoginRejectedError,
  type OpenConnection,
  openConnection,
  withConnection,
} from './connection.js';
import { ActiveDirectoryError } from './errors.js';
import type { ActiveDirectory, ActiveDirectoryConfig } from './types.js';

const DEFAULT_TIMEOUT = 10_000;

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

  // Copied so later changes to the caller's object have no effect.
  const { username, password } = config;
  const connectionConfig: ConnectionConfig = {
    url: config.url,
    timeout: config.timeout ?? DEFAULT_TIMEOUT,
    ...(config.tlsOptions ? { tlsOptions: { ...config.tlsOptions } } : {}),
  };

  async function bindServiceAccount(connection: Connection): Promise<void> {
    try {
      await connection.bind(username, password);
    } catch (error) {
      if (error instanceof LoginRejectedError) {
        throw new ActiveDirectoryError(
          'service_bind_failed',
          `The service account "${username}" could not log in. Check \`username\` and \`password\` in the config. Server said: ${error.serverMessage}`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  return {
    async testConnection() {
      await withConnection(open, connectionConfig, bindServiceAccount);
    },
  };
}

function validateConfig(config: ActiveDirectoryConfig): void {
  if (typeof config !== 'object' || config === null) {
    throw invalid('config must be an object.');
  }
  const { url, baseDN, username, password, timeout, attributes } = config;

  if (typeof url !== 'string' || !/^ldaps?:\/\/[^/]+/i.test(url)) {
    throw invalid(
      'config.url must be an ldap:// or ldaps:// url, e.g. "ldaps://dc1.corp.example.com".',
    );
  }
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
  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0)
  ) {
    throw invalid('config.timeout must be a positive number of milliseconds.');
  }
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
