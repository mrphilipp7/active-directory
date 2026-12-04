import type { ConnectionOptions } from 'node:tls';

/**
 * Settings for `createActiveDirectory`. `url`, `baseDN`, `username`,
 * `password` and `attributes` have the same names and meaning as in the
 * original `activedirectory` package.
 */
export interface ActiveDirectoryConfig {
  /** The server, e.g. `ldaps://dc1.corp.example.com`. Use `ldaps://` in production. */
  url: string;
  /** Where searches start, e.g. `DC=corp,DC=example,DC=com`. */
  baseDN: string;
  /**
   * The service account used for lookups, in any form AD accepts for a login:
   * `svc-app@corp.example.com`, `CORP\svc-app` or a distinguished name.
   */
  username: string;
  /** The service account's password. */
  password: string;
  /** Attributes to return for users and groups, replacing the defaults. */
  attributes?: {
    user?: string[];
    group?: string[];
  };
  /** Milliseconds allowed for connecting and for each operation. Default: 10000. */
  timeout?: number;
  /**
   * Options for the TLS connection, passed to Node's `tls.connect`. Set `ca`
   * when the server's certificate comes from an internal certificate authority.
   */
  tlsOptions?: ConnectionOptions;
}

/** The client returned by `createActiveDirectory`. */
export interface ActiveDirectory {
  /**
   * Connects and logs in with the service account, then disconnects.
   * Resolves when everything works; throws an `ActiveDirectoryError` saying
   * what failed (`unreachable`, `timeout`, `tls_failed` or `service_bind_failed`).
   *
   * @example
   * await ad.testConnection(); // throws if the setup is wrong
   */
  testConnection(): Promise<void>;
}
