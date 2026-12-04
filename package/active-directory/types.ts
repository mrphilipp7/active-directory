import type { ConnectionOptions } from 'node:tls';

import type { LoginFailureReason } from './ad-errors.js';

export type { LoginFailureReason };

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

/** Any value an attribute can have once converted. */
export type AttributeValue =
  | string
  | string[]
  | number
  | boolean
  | Date
  | Uint8Array
  | Uint8Array[];

/**
 * A user account. Attributes sit directly on the object under their AD names,
 * like in the original `activedirectory` package, with readable values:
 * dates are `Date`, IDs are strings, and known multi-valued attributes such as
 * `memberOf` are always arrays.
 *
 * Only attributes that were requested and are set on the account are present.
 * Other requested attributes appear under their own names: a single text value
 * as a string, several as an array, binary values as `Uint8Array`.
 */
export interface User {
  /** The distinguished name, e.g. `CN=John Doe,OU=Users,DC=corp,DC=com`. */
  dn: string;
  distinguishedName?: string;
  sAMAccountName?: string;
  userPrincipalName?: string;
  mail?: string;
  cn?: string;
  sn?: string;
  givenName?: string;
  initials?: string;
  displayName?: string;
  employeeID?: string;
  comment?: string;
  description?: string;
  /** The account's permanent ID, e.g. `3f2504e0-4f89-11d3-9a0c-0305e82c3301`. */
  objectGUID?: string;
  /** The security identifier, e.g. `S-1-5-21-…-1104`. */
  objectSid?: string;
  memberOf?: string[];
  whenCreated?: Date;
  whenChanged?: Date;
  /** When the password was last set. Absent if it must be changed at next login. */
  pwdLastSet?: Date;
  /** When the account was last locked out. Use `locked` to know if it still is. */
  lockoutTime?: Date;
  lastLogonTimestamp?: Date;
  /** When the account expires. Absent if it never does. */
  accountExpires?: Date;
  /** The raw account flags. The readable booleans below come from it. */
  userAccountControl?: number;
  /** The account is disabled. Present when `userAccountControl` was returned. */
  disabled?: boolean;
  /** The account is locked out right now. */
  locked?: boolean;
  /** The password has expired. */
  passwordExpired?: boolean;
  /** The password never expires. Present when `userAccountControl` was returned. */
  passwordNeverExpires?: boolean;
  /** The account may have an empty password. Present when `userAccountControl` was returned. */
  passwordNotRequired?: boolean;
  /** Logging in requires a smart card. Present when `userAccountControl` was returned. */
  smartcardRequired?: boolean;
  [attribute: string]: AttributeValue | undefined;
}

/**
 * The outcome of `authenticate`. Check `ok` first.
 *
 * @example
 * const result = await ad.authenticate('jdoe', password);
 * if (result.ok) {
 *   console.log(`Welcome, ${result.user.displayName}`);
 * } else if (result.reason === 'password_expired') {
 *   // send the user to the password-change page
 * } else {
 *   console.log(result.message); // e.g. 'The username or password is incorrect.'
 * }
 */
export type AuthenticateResult =
  | { ok: true; user: User }
  | { ok: false; reason: LoginFailureReason; message: string };

/** Options accepted by every lookup. Same names as the original package. */
export interface LookupOptions {
  /** Search below this DN instead of the config's `baseDN`. */
  baseDN?: string;
  /** Attributes to return, replacing the config's list or the defaults. */
  attributes?: string[];
}

/** Options for lookups that can return many entries. */
export interface FindOptions extends LookupOptions {
  /** Return at most this many entries. Default: no limit. */
  sizeLimit?: number;
}

/** The client returned by `createActiveDirectory`. */
export interface ActiveDirectory {
  /**
   * Checks a user's username and password. Accepts the username as
   * `jdoe`, `jdoe@corp.com`, `CORP\jdoe` or a distinguished name.
   *
   * A login the server refuses is not an error: it returns `ok: false` with
   * the reason. An unknown username reports `invalid_credentials`, the same
   * as a wrong password, so the result doesn't reveal which accounts exist.
   *
   * Throws an `ActiveDirectoryError` only for setup, network or server
   * problems, or when the username matches more than one account.
   */
  authenticate(username: string, password: string): Promise<AuthenticateResult>;

  /**
   * Finds one user by `jdoe`, `jdoe@corp.com`, `CORP\jdoe` or a distinguished
   * name. Resolves to `undefined` if there is no such user.
   *
   * Throws an `ActiveDirectoryError`: `invalid_input` for an empty or
   * malformed username, `operation_failed` if it matches more than one account.
   *
   * @example
   * const user = await ad.findUser('jdoe');
   * if (user) console.log(user.displayName, user.mail);
   */
  findUser(
    username: string,
    options?: LookupOptions,
  ): Promise<User | undefined>;

  /**
   * Finds every user matching an LDAP filter, such as `cn=*George*` or
   * `(department=Sales)`. Only user accounts are returned. Without a filter,
   * returns every user. Searches page automatically past AD's 1,000-result
   * limit; use `sizeLimit` to cap the count.
   *
   * The filter is used as written: escape user input in it with `escapeFilter`.
   *
   * @example
   * const sales = await ad.findUsers(`(department=${escapeFilter(input)})`);
   */
  findUsers(filter?: string, options?: FindOptions): Promise<User[]>;

  /**
   * Whether a user exists, by any username form.
   *
   * @example
   * if (await ad.userExists('jdoe@corp.com')) { ... }
   */
  userExists(
    username: string,
    options?: Pick<LookupOptions, 'baseDN'>,
  ): Promise<boolean>;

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
