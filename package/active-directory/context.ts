import {
  type Connection,
  type ConnectionConfig,
  LoginRejectedError,
  type OpenConnection,
  withConnection,
} from './connection.js';
import { ActiveDirectoryError } from './errors.js';
import { groupAttributesToRequest } from './groups.js';
import type { ActiveDirectoryConfig } from './types.js';
import { userAttributesToRequest } from './users.js';

const DEFAULT_TIMEOUT = 10_000;

/** What every operation needs, built once from the config. */
export interface Context {
  baseDN: string;
  /** User attributes to request, including the internal computed one. */
  userAttributes: string[];
  /** Group attributes to request. */
  groupAttributes: string[];
  /**
   * Opens a connection, logs in as the service account, runs `use`, and
   * always closes the connection afterwards.
   */
  run<T>(use: (connection: Connection) => Promise<T>): Promise<T>;
  /** Like `run`, without logging in. For reading the root DSE. */
  runAnonymous<T>(use: (connection: Connection) => Promise<T>): Promise<T>;
}

/** Builds the context. Expects a config that has already been validated. */
export function createContext(
  config: ActiveDirectoryConfig,
  open: OpenConnection,
): Context {
  // Copied so later changes to the caller's object have no effect.
  const { username, password, baseDN } = config;
  const userAttributes = userAttributesToRequest(
    config.attributes?.user ? [...config.attributes.user] : undefined,
  );
  const groupAttributes = groupAttributesToRequest(
    config.attributes?.group ? [...config.attributes.group] : undefined,
  );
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
    baseDN,
    userAttributes,
    groupAttributes,
    run(use) {
      return withConnection(open, connectionConfig, async (connection) => {
        await bindServiceAccount(connection);
        return use(connection);
      });
    },
    runAnonymous(use) {
      return withConnection(open, connectionConfig, use);
    },
  };
}
