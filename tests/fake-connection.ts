import type {
  Connection,
  ConnectionConfig,
  LdapEntry,
  OpenConnection,
  SearchOptions,
} from '../package/active-directory/connection.js';

type Call =
  | { method: 'bind'; dn: string; password: string }
  | { method: 'search'; baseDN: string; options: SearchOptions }
  | { method: 'close' };

export interface FakeServer {
  /** Pass to `createActiveDirectoryWith` in place of the real factory. */
  open: OpenConnection;
  /** Every call made, across all connections, in order. */
  calls: Call[];
  /** The config each connection was opened with. */
  configs: ConnectionConfig[];
}

/**
 * A stand-in for the LDAP server. `bind` and `search` behave as the handlers
 * say; by default every bind succeeds and every search finds nothing.
 */
export function fakeServer(
  handlers: {
    bind?: (dn: string, password: string) => Promise<void> | void;
    search?: (
      baseDN: string,
      options: SearchOptions,
    ) => Promise<LdapEntry[]> | LdapEntry[];
  } = {},
): FakeServer {
  const calls: Call[] = [];
  const configs: ConnectionConfig[] = [];

  const open: OpenConnection = (config) => {
    configs.push(config);
    const connection: Connection = {
      async bind(dn, password) {
        calls.push({ method: 'bind', dn, password });
        await handlers.bind?.(dn, password);
      },
      async search(baseDN, options) {
        calls.push({ method: 'search', baseDN, options });
        return (await handlers.search?.(baseDN, options)) ?? [];
      },
      async close() {
        calls.push({ method: 'close' });
      },
    };
    return connection;
  };

  return { open, calls, configs };
}
