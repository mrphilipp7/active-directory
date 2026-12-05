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
  /**
   * Every group the user belongs to, directly or through nested groups.
   * Present only when the lookup was made with `includeMembership: true`.
   */
  groups?: Group[];
  [attribute: string]: AttributeValue | Group[] | undefined;
}

/**
 * A group. Like `User`, attributes sit directly on the object under their AD
 * names, with readable values. Only attributes that were requested and are
 * set on the group are present.
 */
export interface Group {
  /** The distinguished name, e.g. `CN=Sales,OU=Groups,DC=corp,DC=com`. */
  dn: string;
  distinguishedName?: string;
  cn?: string;
  description?: string;
  objectCategory?: string;
  sAMAccountName?: string;
  mail?: string;
  /** The group's permanent ID, e.g. `3f2504e0-4f89-11d3-9a0c-0305e82c3301`. */
  objectGUID?: string;
  /** The security identifier, e.g. `S-1-5-21-…-1105`. */
  objectSid?: string;
  /**
   * The DNs of the group's direct members. Not returned by default: add
   * `member` to the attributes to get it. Complete even past AD's
   * 1,500-value limit.
   */
  member?: string[];
  /** The DNs of the groups this group directly belongs to. */
  memberOf?: string[];
  /** The raw group type flags. */
  groupType?: number;
  whenCreated?: Date;
  whenChanged?: Date;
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

/**
 * Any directory entry that is neither a user nor a group, such as a computer,
 * a contact or an organizational unit, or a deleted object. Attributes sit
 * directly on the object with readable values, like `User` and `Group`.
 */
export interface DirectoryEntry {
  /** The distinguished name. */
  dn: string;
  [attribute: string]: AttributeValue | undefined;
}

/** The outcome of `find`: every match, sorted by kind. */
export interface FindResult {
  users: User[];
  groups: Group[];
  /** Matches that are neither users nor groups, e.g. computers and contacts. */
  other: DirectoryEntry[];
}

/**
 * The server's root entry (root DSE): what the server is and what it
 * supports. Readable without logging in.
 */
export interface RootDSE {
  /** The domain's DN, e.g. `DC=corp,DC=example,DC=com`: a good `baseDN`. */
  defaultNamingContext?: string;
  rootDomainNamingContext?: string;
  configurationNamingContext?: string;
  schemaNamingContext?: string;
  namingContexts?: string[];
  /** The server's host name, e.g. `dc1.corp.example.com`. */
  dnsHostName?: string;
  serverName?: string;
  dsServiceName?: string;
  ldapServiceName?: string;
  /** The server's clock. */
  currentTime?: Date;
  domainFunctionality?: number;
  forestFunctionality?: number;
  domainControllerFunctionality?: number;
  supportedLDAPVersion?: string[];
  supportedControl?: string[];
  supportedCapabilities?: string[];
  supportedExtension?: string[];
  supportedSASLMechanisms?: string[];
  supportedLDAPPolicies?: string[];
  isSynchronized?: boolean;
  isGlobalCatalogReady?: boolean;
  highestCommittedUSN?: string;
  [attribute: string]: AttributeValue | undefined;
}

/** Options for the standalone `getRootDSE`. */
export interface RootDSEOptions {
  /** Attributes to return. Default: all. */
  attributes?: string[];
  /** Milliseconds allowed for connecting and for the request. Default: 10000. */
  timeout?: number;
  /** Options for the TLS connection, as in `ActiveDirectoryConfig`. */
  tlsOptions?: ConnectionOptions;
}

/** Options for `findUser`. */
export interface UserLookupOptions extends LookupOptions {
  /**
   * Also fetch every group the user belongs to, directly or through nested
   * groups, into `user.groups`. Costs one more search per user.
   */
  includeMembership?: boolean;
}

/** Options for `findUsers`. */
export interface UserFindOptions extends FindOptions {
  /**
   * Also fetch every group each user belongs to, directly or through nested
   * groups, into `user.groups`. Costs one more search per user.
   */
  includeMembership?: boolean;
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
    options?: UserLookupOptions,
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
  findUsers(filter?: string, options?: UserFindOptions): Promise<User[]>;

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
   * Finds one group by its common name (`cn`), e.g. `Sales`, or its
   * distinguished name. Resolves to `undefined` if there is no such group.
   *
   * Throws an `ActiveDirectoryError`: `invalid_input` for an empty name,
   * `operation_failed` if the name matches more than one group.
   *
   * @example
   * const group = await ad.findGroup('Sales', { attributes: ['cn', 'member'] });
   * console.log(group?.member); // every member's DN
   */
  findGroup(
    groupName: string,
    options?: LookupOptions,
  ): Promise<Group | undefined>;

  /**
   * Finds every group matching an LDAP filter, such as `cn=Sales*`. Only
   * groups are returned. Without a filter, returns every group.
   *
   * The filter is used as written: escape user input in it with `escapeFilter`.
   *
   * @example
   * const groups = await ad.findGroups('cn=App-*');
   */
  findGroups(filter?: string, options?: FindOptions): Promise<Group[]>;

  /**
   * Whether a group exists, by common name or distinguished name.
   *
   * @example
   * if (await ad.groupExists('Sales')) { ... }
   */
  groupExists(
    groupName: string,
    options?: Pick<LookupOptions, 'baseDN'>,
  ): Promise<boolean>;

  /**
   * Whether a user belongs to a group, directly or through nested groups.
   * Resolves to `false` if the user or the group does not exist.
   *
   * Membership through a user's primary group (usually "Domain Users") is not
   * stored in the directory as membership, so it is not seen.
   *
   * @example
   * if (await ad.isUserMemberOf('jdoe', 'Admins')) { ... }
   */
  isUserMemberOf(username: string, groupName: string): Promise<boolean>;

  /**
   * Every group a user belongs to, directly or through nested groups.
   * Resolves to an empty array if the user does not exist.
   *
   * `options.baseDN` limits where the groups are searched for; the user is
   * looked up from the config's `baseDN`.
   *
   * @example
   * const groups = await ad.getGroupMembershipForUser('jdoe');
   * const names = groups.map((group) => group.cn);
   */
  getGroupMembershipForUser(
    username: string,
    options?: FindOptions,
  ): Promise<Group[]>;

  /**
   * Every group a group belongs to, directly or through nested groups.
   * Resolves to an empty array if the group does not exist.
   *
   * `options.baseDN` limits where the groups are searched for; the named
   * group is looked up from the config's `baseDN`.
   */
  getGroupMembershipForGroup(
    groupName: string,
    options?: FindOptions,
  ): Promise<Group[]>;

  /**
   * Every user in a group, directly or through nested groups. Resolves to an
   * empty array if the group does not exist.
   *
   * `options.baseDN` limits where the users are searched for; the group is
   * looked up from the config's `baseDN`.
   *
   * @example
   * const members = await ad.getUsersForGroup('Sales');
   * const emails = members.map((user) => user.mail);
   */
  getUsersForGroup(groupName: string, options?: FindOptions): Promise<User[]>;

  /**
   * Finds every entry matching an LDAP filter, sorted into users, groups and
   * everything else (computers, contacts, OUs...).
   *
   * Users and groups come back with their configured attributes, or
   * `options.attributes` for all of them. `includeMembership` applies to users.
   * The filter is used as written: escape user input in it with `escapeFilter`.
   *
   * @example
   * const { users, groups, other } = await ad.find('cn=*Smith*');
   */
  find(filter: string, options?: UserFindOptions): Promise<FindResult>;

  /**
   * Finds deleted objects still in AD's Deleted Objects container, optionally
   * narrowed by an LDAP filter, such as `sAMAccountName=jdoe`. Returns every
   * attribute AD keeps on them unless `options.attributes` is set.
   *
   * Searches the domain's `CN=Deleted Objects` container, found from the
   * server's `defaultNamingContext`, so it works even when the config's
   * `baseDN` is an OU. `options.baseDN` names another container instead.
   * The service account needs permission to list deleted objects (by default
   * only administrators have it); otherwise the result is empty.
   *
   * @example
   * const deleted = await ad.findDeletedObjects('sAMAccountName=jdoe');
   * console.log(deleted[0]?.lastKnownParent);
   */
  findDeletedObjects(
    filter?: string,
    options?: FindOptions,
  ): Promise<DirectoryEntry[]>;

  /**
   * Reads the server's root entry (root DSE), without logging in: what the
   * server is and what it supports. To read it before having a config, use
   * the standalone `getRootDSE(url)`.
   *
   * @example
   * const { defaultNamingContext } = await ad.getRootDSE();
   */
  getRootDSE(options?: Pick<LookupOptions, 'attributes'>): Promise<RootDSE>;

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
