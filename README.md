<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo.png" />
    <img src="assets/logo-light.png" alt="active directory logo" width="100%" />
  </picture>
</p>

# @mrphilipp7/active-directory

[![npm](https://img.shields.io/npm/v/@mrphilipp7/active-directory)](https://www.npmjs.com/package/@mrphilipp7/active-directory)
[![license](https://img.shields.io/npm/l/@mrphilipp7/active-directory)](./LICENSE)
[![CI](https://github.com/mrphilipp7/active-directory/actions/workflows/ci.yml/badge.svg)](https://github.com/mrphilipp7/active-directory/actions/workflows/ci.yml)

A TypeScript-first Active Directory client for Node.js: log users in, look up users and groups, and check group membership over LDAP.

It is a modern successor to the [`activedirectory`](https://www.npmjs.com/package/activedirectory) package, with the same features, promises instead of callbacks, readable values (dates as `Date`, account flags as booleans), and nested group membership resolved by the server. Coming from `activedirectory`? See [MIGRATING.md](./MIGRATING.md). Full documentation is at [mrphilipp7.github.io/active-directory](https://mrphilipp7.github.io/active-directory).

- Log in with `jdoe`, `jdoe@corp.com`, `CORP\jdoe` or a distinguished name, and learn **why** a login failed (locked out, password expired...)
- Find users, groups, or anything else with an LDAP filter
- Nested group membership in one query
- Automatic paging past AD's 1,000-result limit, and complete `member` lists past its 1,500-value limit
- Deleted object (recycle bin) search and root DSE lookup
- Typed results and errors, one runtime dependency ([ldapts](https://github.com/ldapts/ldapts))

## Install

```sh
npm install @mrphilipp7/active-directory
```

Requires Node.js 22 or later. Works with `import` and `require`.

What's new: [release notes for the latest version](https://github.com/mrphilipp7/active-directory/releases/latest). Earlier versions are on the [releases page](https://github.com/mrphilipp7/active-directory/releases).

## Quick start

```ts
import { createActiveDirectory } from '@mrphilipp7/active-directory';

const ad = createActiveDirectory({
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com', // a service account, used for lookups
  password: process.env.AD_PASSWORD ?? '',
});

const result = await ad.authenticate('jdoe', 'their-password');

if (result.ok) {
  console.log(`Welcome, ${result.user.displayName}`);
} else {
  console.log(result.reason); // e.g. 'invalid_credentials', 'account_locked'
}
```

`createActiveDirectory` doesn't connect. Each method opens its own connection, logs in with the service account, does its work and closes the connection. Call `await ad.testConnection()` at startup to check the config.

## Configuration

| Option       | Type                    | Description                                                                                               |
| ------------ | ----------------------- | --------------------------------------------------------------------------------------------------------- |
| `url`        | `string`                | The server, e.g. `ldaps://dc1.corp.example.com`. Use `ldaps://` in production.                             |
| `baseDN`     | `string`                | Where searches start, e.g. `DC=corp,DC=example,DC=com`.                                                    |
| `username`   | `string`                | The service account: `svc@corp.example.com`, `CORP\svc` or a distinguished name.                           |
| `password`   | `string`                | The service account's password.                                                                           |
| `attributes` | `{ user?, group? }`     | Attributes to return for users and groups, replacing the [defaults](#default-attributes).                 |
| `timeout`    | `number`                | Milliseconds allowed for connecting and for each operation. Default `10000`.                               |
| `tlsOptions` | `tls.ConnectionOptions` | Passed to Node's `tls.connect`. Set `ca` when the server's certificate comes from an internal CA.         |

```ts
import { readFileSync } from 'node:fs';

const ad = createActiveDirectory({
  // ...
  tlsOptions: { ca: readFileSync('corp-root-ca.pem') },
});
```

## Usernames and group names

Every method that takes a username accepts any of:

| Form                | Example                                |
| ------------------- | -------------------------------------- |
| sAMAccountName      | `jdoe`                                 |
| userPrincipalName   | `jdoe@corp.example.com`                |
| Down-level logon    | `CORP\jdoe`                            |
| Distinguished name  | `CN=John Doe,OU=Users,DC=corp,DC=com`  |

Groups are found by common name (`Sales`) or distinguished name. Lookups that must return a single entry throw if the name matches more than one.

## API

### Authentication

#### `ad.authenticate(username, password)`

Checks a username and password. Resolves to `{ ok: true, user }` or `{ ok: false, reason, message }`. A refused login is a result, not an error.

| `reason`               | Meaning                                                    |
| ---------------------- | ---------------------------------------------------------- |
| `invalid_credentials`  | Wrong password, or no such user (the two aren't told apart) |
| `account_locked`       | Locked out after too many failed attempts                  |
| `account_disabled`     | The account is disabled                                    |
| `account_expired`      | The account has expired                                    |
| `password_expired`     | The password has expired                                   |
| `password_must_change` | The password must be changed before the next login         |
| `invalid_logon_hours`  | Logins aren't allowed at this time                         |
| `invalid_workstation`  | Logins aren't allowed from this computer                   |

```ts
const result = await ad.authenticate(username, password);
if (!result.ok && result.reason === 'password_expired') {
  // send the user to the password-change page
}
```

#### `ad.testConnection()`

Connects and logs in with the service account. Resolves if everything works, throws an [`ActiveDirectoryError`](#errors) saying what failed otherwise.

### Users

| Method                                  | Returns                     |
| --------------------------------------- | --------------------------- |
| `ad.findUser(username, options?)`       | `User \| undefined`         |
| `ad.findUsers(filter?, options?)`       | `User[]`                    |
| `ad.userExists(username, options?)`     | `boolean`                   |

```ts
const user = await ad.findUser('jdoe@corp.example.com');
if (user?.locked) console.log('Locked out since', user.lockoutTime);

const sales = await ad.findUsers(`(department=${escapeFilter(input)})`);
const everyone = await ad.findUsers();
```

### Groups

| Method                                  | Returns                     |
| --------------------------------------- | --------------------------- |
| `ad.findGroup(groupName, options?)`     | `Group \| undefined`        |
| `ad.findGroups(filter?, options?)`      | `Group[]`                   |
| `ad.groupExists(groupName, options?)`   | `boolean`                   |

```ts
const group = await ad.findGroup('Sales', { attributes: ['cn', 'member'] });
console.log(group?.member); // every member's DN, even past 1,500
```

### Membership

All of these follow nested groups: a user in `Admins`, which is in `IT`, is a member of both.

| Method                                                | Returns   |
| ----------------------------------------------------- | --------- |
| `ad.isUserMemberOf(username, groupName)`              | `boolean` |
| `ad.getGroupMembershipForUser(username, options?)`    | `Group[]` |
| `ad.getGroupMembershipForGroup(groupName, options?)`  | `Group[]` |
| `ad.getUsersForGroup(groupName, options?)`            | `User[]`  |

```ts
if (await ad.isUserMemberOf('jdoe', 'Admins')) {
  // allow
}

const user = await ad.findUser('jdoe', { includeMembership: true });
const groupNames = user?.groups?.map((group) => group.cn);
```

An unknown user or group gives `false` or `[]`. Membership through a user's primary group (usually "Domain Users") isn't stored as membership in AD, so it isn't seen.

### Everything else

| Method                                       | Returns                          |
| -------------------------------------------- | -------------------------------- |
| `ad.find(filter, options?)`                  | `{ users, groups, other }`       |
| `ad.findDeletedObjects(filter?, options?)`   | `DirectoryEntry[]`               |
| `ad.getRootDSE(options?)`                    | `RootDSE`                        |
| `getRootDSE(url, options?)`                  | `RootDSE` (no config needed)     |

```ts
const { users, groups, other } = await ad.find('cn=*Smith*');

const deleted = await ad.findDeletedObjects('sAMAccountName=jdoe');

import { getRootDSE } from '@mrphilipp7/active-directory';
const { defaultNamingContext } = await getRootDSE('ldaps://dc1.corp.example.com');
```

`findDeletedObjects` searches the domain's Deleted Objects container, whatever the config's `baseDN`. By default only administrators may list deleted objects.

### Options

| Option              | Used by                                       | Description                                        |
| ------------------- | --------------------------------------------- | -------------------------------------------------- |
| `baseDN`            | all lookups                                   | Search below this DN instead of the config's.       |
| `attributes`        | all lookups except `*Exists`                  | Attributes to return, replacing the defaults.       |
| `sizeLimit`         | methods returning arrays                      | Return at most this many entries.                   |
| `includeMembership` | `findUser`, `findUsers`, `find`               | Fill `user.groups` with every group, nested ones included. Costs one search per user. |

In the membership methods, `baseDN` limits where the results are searched for; the named user or group is still looked up from the config's `baseDN`.

### Filters

Filters are LDAP filters, used as written. Outer parentheses are optional (`cn=*Smith*` works). **Escape user input** with `escapeFilter`, or it can change the meaning of the filter:

```ts
import { escapeFilter } from '@mrphilipp7/active-directory';

await ad.findUsers(`(mail=${escapeFilter(input)})`);
```

`escapeDN` does the same for values inside a distinguished name, and `formatDomainUser('jdoe', 'CORP')` returns `CORP\jdoe`.

## Results

Users and groups are plain objects with each attribute directly on the object, under its AD name, with readable values:

| AD value                                                   | Becomes                                       |
| ---------------------------------------------------------- | --------------------------------------------- |
| `whenCreated`, `whenChanged`                               | `Date`                                        |
| `pwdLastSet`, `lockoutTime`, `accountExpires`, `lastLogonTimestamp`... | `Date`, or left out when "never" or "not set" |
| `objectGUID`                                               | `'3f2504e0-4f89-11d3-9a0c-0305e82c3301'`      |
| `objectSid`                                                | `'S-1-5-21-...-1104'`                          |
| `userAccountControl`, `groupType`, ...                     | `number`                                      |
| `memberOf`, `member`, `objectClass`, `proxyAddresses`...   | Always `string[]`, even with one value        |
| Other text attributes                                      | `string`, or `string[]` with several values   |

Users also get readable account flags: `disabled`, `locked`, `passwordExpired`, `passwordNeverExpires`, `passwordNotRequired`, `smartcardRequired`. Every result has `dn`.

```ts
const user = await ad.findUser('jdoe');
user?.whenCreated?.getFullYear();
user?.disabled; // boolean
user?.department; // any requested attribute, under its AD name
```

### Default attributes

- **User:** `distinguishedName`, `userPrincipalName`, `sAMAccountName`, `mail`, `lockoutTime`, `whenCreated`, `pwdLastSet`, `userAccountControl`, `employeeID`, `sn`, `givenName`, `initials`, `cn`, `displayName`, `comment`, `description`, `objectGUID`, `objectSid`
- **Group:** `distinguishedName`, `objectCategory`, `cn`, `description`, `objectGUID`, `objectSid`

Set `attributes.user` / `attributes.group` in the config, or `attributes` per call, to replace them. `['*']` returns every attribute.

## Errors

Methods throw an `ActiveDirectoryError` with a `code` and a message that says what to fix:

| `code`                | When                                                                    |
| --------------------- | ----------------------------------------------------------------------- |
| `invalid_input`       | A bad config, argument or filter. Thrown before connecting.              |
| `unreachable`         | The server can't be reached (wrong host or port, server down).           |
| `timeout`             | The server didn't answer within `timeout`.                               |
| `tls_failed`          | The TLS handshake failed, e.g. an untrusted certificate.                 |
| `service_bind_failed` | The service account in the config couldn't log in.                       |
| `operation_failed`    | The server refused a request, or a name matched several entries.         |

```ts
import { ActiveDirectoryError } from '@mrphilipp7/active-directory';

try {
  await ad.findUser('jdoe');
} catch (error) {
  if (error instanceof ActiveDirectoryError && error.code === 'unreachable') {
    // retry later
  }
  throw error;
}
```

## Documentation

Full documentation: **https://mrphilipp7.github.io/active-directory**

For AI coding assistants: [llms.txt](https://mrphilipp7.github.io/active-directory/llms.txt) summarizes the API and its rules, and [llms-full.txt](https://mrphilipp7.github.io/active-directory/llms-full.txt) has every page in one file. [MIGRATING.md](./MIGRATING.md), which maps every `activedirectory` call to this package, ships in the npm package.

## License

[MIT](./LICENSE)
