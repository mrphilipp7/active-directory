# Migrating from `activedirectory`

This guide maps every part of the [`activedirectory`](https://www.npmjs.com/package/activedirectory) package (0.7.x) to `@mrphilipp7/active-directory`. It is written so that a developer or a coding agent can convert a codebase file by file without guessing.

## Checklist

1. Install the new package and remove the old one:
   ```sh
   npm uninstall activedirectory
   npm install @mrphilipp7/active-directory
   ```
2. Replace the constructor with `createActiveDirectory` ([Setup](#setup)).
3. Convert each callback call to `await` ([Methods](#methods)). Remove `util.promisify` and hand-written `new Promise` wrappers around the old methods.
4. Replace `authenticate`'s error-or-boolean handling with the result object ([authenticate](#authenticate)).
5. Update code that reads attribute values: dates, numbers and IDs are no longer raw strings ([Values](#values)).
6. Replace `ad.on(...)` listeners with `try`/`catch` ([Events and errors](#events-and-errors)).
7. Check the [behavior changes](#behavior-changes) that apply to your code.

## Setup

```js
// Before
const ActiveDirectory = require('activedirectory');
const ad = new ActiveDirectory({
  url: 'ldap://dc.corp.example.com',
  baseDN: 'dc=corp,dc=example,dc=com',
  username: 'svc@corp.example.com',
  password: 'secret',
});
```

```ts
// After
import { createActiveDirectory } from '@mrphilipp7/active-directory';
// or: const { createActiveDirectory } = require('@mrphilipp7/active-directory');

const ad = createActiveDirectory({
  url: 'ldaps://dc.corp.example.com',
  baseDN: 'dc=corp,dc=example,dc=com',
  username: 'svc@corp.example.com',
  password: 'secret',
});
```

All constructor forms become the same call:

| Before                                                          | After                                                             |
| --------------------------------------------------------------- | ----------------------------------------------------------------- |
| `new ActiveDirectory(config)`                                   | `createActiveDirectory(config)`                                   |
| `ActiveDirectory(config)` (without `new`)                       | `createActiveDirectory(config)`                                   |
| `new ActiveDirectory(url, baseDN, username, password, defaults)` | `createActiveDirectory({ url, baseDN, username, password, ...defaults })`, keeping only the supported keys below |

`createActiveDirectory` throws `ActiveDirectoryError` with code `invalid_input` if `url`, `baseDN`, `username` or `password` is missing or empty. The old package accepted an incomplete config and failed later.

### Config options

| Before                                    | After                                                                                     |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `url`                                     | `url`, unchanged. Must start with `ldap://` or `ldaps://`.                                 |
| `baseDN`                                  | `baseDN`, unchanged. Now required.                                                         |
| `username` / `bindDN`                     | `username`. Also accepts `CORP\svc` now.                                                   |
| `password` / `bindCredentials`            | `password`                                                                                 |
| `attributes: { user, group }`             | `attributes: { user, group }`, unchanged                                                   |
| `tlsOptions`                              | `tlsOptions`, unchanged                                                                    |
| `timeout`                                 | `timeout`, in milliseconds. Default is now `10000` (was no limit). Also covers connecting. |
| `connectTimeout`                          | Remove: `timeout` covers it.                                                               |
| `includeMembership: ['user' \| 'all']`    | Remove: pass `includeMembership: true` per call ([includeMembership](#includemembership)). |
| `host`, `port`, `secure`                  | Remove: put them in `url`, e.g. `ldaps://host:636`.                                        |
| `referrals`                               | Remove: referral chasing is not supported. Point `url` at a server for the domain you search. |
| `entryParser`                             | Remove: transform the returned objects in your own code ([entryParser](#entryparser)).     |
| `logging`, `log`                          | Remove: the package does not log.                                                          |
| `idleTimeout`, `reconnect`, `maxConnections`, `queue*`, `socketPath` | Remove: each call opens and closes its own connection.              |

## Methods

Every method returns a promise. The `opts` argument, which came first in the old package, is now the last argument, and is optional everywhere.

| Before                                                    | After                                                                 |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| `ad.authenticate(username, password, cb)`                 | `await ad.authenticate(username, password)` ([details](#authenticate)) |
| `ad.findUser(opts, username, cb)`                         | `await ad.findUser(username, options)`                                 |
| `ad.findUser(username, true, cb)`                         | `await ad.findUser(username, { includeMembership: true })`             |
| `ad.findUsers(opts, cb)` / `ad.findUsers(filter, cb)`     | `await ad.findUsers(filter, options)`                                  |
| `ad.userExists(opts, username, cb)`                       | `await ad.userExists(username, options)`                               |
| `ad.findGroup(opts, groupName, cb)`                       | `await ad.findGroup(groupName, options)`                               |
| `ad.findGroups(opts, cb)` / `ad.findGroups(filter, cb)`   | `await ad.findGroups(filter, options)`                                 |
| `ad.groupExists(opts, groupName, cb)`                     | `await ad.groupExists(groupName, options)`                             |
| `ad.isUserMemberOf(opts, username, groupName, cb)`        | `await ad.isUserMemberOf(username, groupName)`                         |
| `ad.getGroupMembershipForUser(opts, username, cb)`        | `await ad.getGroupMembershipForUser(username, options)`                |
| `ad.getGroupMembershipForGroup(opts, groupName, cb)`      | `await ad.getGroupMembershipForGroup(groupName, options)`              |
| `ad.getUsersForGroup(opts, groupName, cb)`                | `await ad.getUsersForGroup(groupName, options)`                        |
| `ad.find(opts, cb)` / `ad.find(filter, cb)`               | `await ad.find(filter, options)`                                       |
| `ad.findDeletedObjects(opts, cb)`                         | `await ad.findDeletedObjects(filter, options)`                         |
| `ad.getRootDSE(cb)`                                       | `await ad.getRootDSE()`                                                |
| `ad.getRootDSE(url, attributes, cb)`                      | `await getRootDSE(url, { attributes })`                                |
| `ActiveDirectory.prototype.getRootDSE(url, attributes, cb)` | `await getRootDSE(url, { attributes })`, imported from the package    |
| `user.isMemberOf(groupCn)`                                | `user.groups?.some((g) => g.cn?.toLowerCase() === groupCn.toLowerCase())`, or `await ad.isUserMemberOf(username, groupCn)` |
| `ActiveDirectory.filters`                                 | Remove: write filters as strings and escape values with `escapeFilter` |

### Converting a callback call

```js
// Before
ad.findUser('jdoe', function (err, user) {
  if (err) {
    console.log('ERROR: ' + JSON.stringify(err));
    return;
  }
  if (!user) console.log('User not found.');
  else console.log(user.displayName);
});
```

```ts
// After
try {
  const user = await ad.findUser('jdoe');
  if (!user) console.log('User not found.');
  else console.log(user.displayName);
} catch (error) {
  console.log('ERROR:', error);
}
```

Hand-written promise wrappers disappear:

```js
// Before
const findUser = (name) =>
  new Promise((resolve, reject) =>
    ad.findUser(name, (err, user) => (err ? reject(err) : resolve(user))),
  );
// or: const findUser = util.promisify(ad.findUser.bind(ad));
const user = await findUser('jdoe');
```

```ts
// After
const user = await ad.findUser('jdoe');
```

### authenticate

The old method called back with an error **and** `false` for a wrong password, so code had to treat a normal failed login as an error. The new one resolves to a result and only throws for setup, network or server problems.

```js
// Before
ad.authenticate(username, password, function (err, auth) {
  if (err) {
    // wrong password, locked account, network down... all land here
    return res.status(401).send('Login failed');
  }
  if (auth) res.send('Welcome');
  else res.status(401).send('Login failed');
});
```

```ts
// After
const result = await ad.authenticate(username, password);
if (result.ok) {
  res.send(`Welcome, ${result.user.displayName}`);
} else {
  // result.reason: 'invalid_credentials' | 'account_locked' | 'account_disabled'
  //   | 'account_expired' | 'password_expired' | 'password_must_change'
  //   | 'invalid_logon_hours' | 'invalid_workstation'
  res.status(401).send(result.message);
}
// Network, TLS and config problems still throw an ActiveDirectoryError.
```

Code that inspected the old error to find the reason, such as matching `data 775` or `data 532` in `err.lde_message`, should switch on `result.reason` instead.

Other changes:

- The old method logged in directly with the username as given, so it only worked with a UPN (`jdoe@corp.com`), `CORP\jdoe` or a DN. The new one first looks the user up with the service account, so `jdoe` works too, and returns the user on success (`result.user`).
- Because of that lookup, the service account in the config must be valid even if the app only uses `authenticate`.
- An empty username or password gives `{ ok: false, reason: 'invalid_credentials' }` without contacting the server, as before.

### Options (`opts`)

| Before                    | After                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| `opts.baseDN`             | `options.baseDN`                                                                              |
| `opts.attributes`         | `options.attributes`. `['*']` still returns every attribute.                                  |
| `opts.sizeLimit`          | `options.sizeLimit`                                                                           |
| `opts.filter`             | The `filter` argument of `findUsers`, `findGroups`, `find` and `findDeletedObjects`           |
| `opts.includeMembership`  | `options.includeMembership: true` on `findUser`, `findUsers` and `find`                       |
| `opts.scope`              | Remove: searches always cover the whole subtree below `baseDN`. Use a narrower `baseDN`.      |
| `opts.timeLimit`          | Remove: use the config's `timeout`.                                                           |
| `opts.includeDeleted`     | Remove: use `findDeletedObjects`.                                                             |
| `opts.entryParser`        | Remove: see [entryParser](#entryparser).                                                      |
| `opts.paged`, `opts.controls` | Remove: paging is automatic.                                                              |

When the old code passed a filter string as `opts`, pass it as the first argument instead:

```js
ad.findUsers('cn=*George*', cb);          // before
await ad.findUsers('cn=*George*');        // after
ad.find({ filter: '(mail=*@corp.com)', attributes: ['mail'] }, cb);         // before
await ad.find('(mail=*@corp.com)', { attributes: ['mail'] });               // after
```

### includeMembership

| Before                                                            | After                                                                 |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| Config `includeMembership: ['user']` or `['all']`                 | Pass `{ includeMembership: true }` on each `findUser`/`findUsers`/`find` call that needs `user.groups`. |
| `opts.includeMembership: ['user']`                                | `{ includeMembership: true }`                                         |
| `includeMembership: ['group']` (groups on `findGroup` results)    | `await ad.getGroupMembershipForGroup(groupName)`                       |
| `findUser(username, true, cb)` / `findUsers(opts, true, cb)`      | `{ includeMembership: true }`                                         |

`user.groups` still holds `Group` objects, nested groups included.

### entryParser

There is no per-entry hook. Transform the results after the call:

```js
// Before
const ad = new ActiveDirectory({ ...config, entryParser: (entry, raw, cb) => {
  entry.retrievedAt = new Date();
  cb(entry);
}});
```

```ts
// After
const users = (await ad.findUsers('cn=*')).map((user) => ({
  ...user,
  retrievedAt: new Date(),
}));
```

The most common reason for an `entryParser` was to read `objectGUID` and `objectSid` as binary. They are now returned by default as formatted strings, so those parsers can simply be deleted.

## Values

The old package returned every attribute as the raw string from the directory. The new one converts known attributes. Update code that parsed these values itself:

| Attribute                                                                       | Before                                   | After                                                           |
| ------------------------------------------------------------------------------- | ---------------------------------------- | --------------------------------------------------------------- |
| `whenCreated`, `whenChanged`                                                    | `'20250714093012.0Z'`                    | `Date`                                                          |
| `pwdLastSet`, `lockoutTime`, `accountExpires`, `lastLogon`, `lastLogonTimestamp`, `lastLogoff`, `badPasswordTime` | `'133650000000000000'` (100-ns ticks since 1601) | `Date`. Left out when `0` or "never" (`9223372036854775807`). |
| `userAccountControl`, `groupType`, `primaryGroupID`, `sAMAccountType`, `badPwdCount`, `logonCount` | `'512'`                   | `512` (number)                                                  |
| `objectGUID`                                                                    | Not returned by default; garbled text if requested | `'3f2504e0-4f89-11d3-9a0c-0305e82c3301'`, returned by default   |
| `objectSid`                                                                     | Not returned by default; garbled text if requested | `'S-1-5-21-...-1104'`, returned by default                      |
| `memberOf`, `member`, `objectClass`, `proxyAddresses`, `servicePrincipalName`... | A string with one value, an array with several | Always `string[]`                                               |
| `isDeleted` (deleted objects)                                                   | `'TRUE'`                                 | `true`                                                          |
| Any other attribute                                                             | String, or array with several values     | Unchanged                                                       |

Users also get flags computed for you. Replace bit-mask code with them:

| Before                                                    | After                       |
| --------------------------------------------------------- | --------------------------- |
| `(parseInt(user.userAccountControl) & 2) !== 0`           | `user.disabled`             |
| `(parseInt(user.userAccountControl) & 0x10000) !== 0`     | `user.passwordNeverExpires` |
| `(parseInt(user.userAccountControl) & 0x20) !== 0`        | `user.passwordNotRequired`  |
| `(parseInt(user.userAccountControl) & 0x40000) !== 0`     | `user.smartcardRequired`    |
| `user.lockoutTime && user.lockoutTime !== '0'`            | `user.locked` (reads AD's computed lockout state, so it is also correct after the lockout period ends) |
| Comparing `pwdLastSet` with the domain's max password age | `user.passwordExpired`      |

Examples:

```js
// Before
const created = new Date(user.whenCreated.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d).*$/, '$1-$2-$3T$4:$5:$6Z'));
const groups = [].concat(user.memberOf || []);

// After
const created = user.whenCreated; // already a Date
const groups = user.memberOf ?? []; // already an array
```

`dn` is still on every user and group. The default attribute lists are the same as the old package's documented defaults, plus `objectGUID` and `objectSid`.

## Events and errors

The old client was an `EventEmitter`. The new one has no events.

| Before                                   | After                                                         |
| ---------------------------------------- | ------------------------------------------------------------- |
| `ad.on('error', fn)`                     | `try`/`catch` around the call                                 |
| `ad.on('user' \| 'users' \| 'group' \| 'groups' \| 'other', fn)` | Use the method's return value                 |
| `ad.on('done', fn)`                      | Code after the `await`                                        |
| `ad.on('deleted' \| 'entry:deleted', fn)` | Use `findDeletedObjects`'s return value                      |

Errors are `ActiveDirectoryError` instances with a `code`, instead of raw ldapjs errors:

| Old error                                                  | New `code`            |
| ---------------------------------------------------------- | --------------------- |
| `ECONNREFUSED`, `ENOTFOUND`, ...                           | `unreachable`         |
| Timeouts                                                   | `timeout`             |
| Certificate errors (`DEPTH_ZERO_SELF_SIGNED_CERT`, ...)    | `tls_failed`          |
| `InvalidCredentialsError` for the **service account**      | `service_bind_failed` |
| `InvalidCredentialsError` in `authenticate`                | Not an error: `{ ok: false, reason }` |
| Other LDAP errors                                          | `operation_failed`    |
| Missing or invalid config or arguments                     | `invalid_input`       |

```ts
import { ActiveDirectoryError } from '@mrphilipp7/active-directory';

try {
  await ad.findUser('jdoe');
} catch (error) {
  if (error instanceof ActiveDirectoryError) console.log(error.code, error.message);
  throw error;
}
```

## Behavior changes

- **Empty results are empty arrays.** When nothing matched, the old `findUsers`, `findGroups` and `find` called back with `undefined`. The new methods return `[]`, and `find` returns `{ users: [], groups: [], other: [] }`. Checks like `if (!users || users.length === 0)` keep working; `if (!users)` alone no longer detects "none found".
- **Single lookups no longer pick the first match.** When a username or group name matched several entries, the old `findUser` and `findGroup` returned the first one. The new ones throw `operation_failed`. Use a userPrincipalName or DN, which are unique.
- **Username matching.** The old package matched a plain username against both `sAMAccountName` and `userPrincipalName`. The new one picks by form: a name with `@` matches `userPrincipalName`, `CORP\jdoe` and plain names match `sAMAccountName`, and a DN matches `distinguishedName`.
- **Names are escaped.** Usernames and group names are now escaped before they go into a filter, so names containing `*`, `(` or `)` match literally. Filters you pass in are still used as written: escape user input in them with `escapeFilter`.
- **Filters always keep the type restriction.** The old `findUsers({ filter })` and `findGroups({ filter })` replaced the built-in user or group filter with yours. The new methods always combine your filter with it, so `findUsers` returns only users. Use `find` for unrestricted searches.
- **Nested membership is resolved by the server.** The membership methods give the same answers as before, in one query instead of one per level.
- **`isUserMemberOf` returns `false`** for an unknown user or group (unchanged), and throws `operation_failed` if the group name matches several groups.
- **`findDeletedObjects` location.** The old method looked up the domain's `defaultNamingContext` and searched one level below `CN=Deleted Objects,<that>`. The new one searches `CN=Deleted Objects,<config baseDN>`. If your `baseDN` is an OU, pass the container: `ad.findDeletedObjects(filter, { baseDN: 'CN=Deleted Objects,DC=corp,DC=com' })` (`(await ad.getRootDSE()).defaultNamingContext` gives the domain part). It returns every attribute AD keeps on deleted objects unless `attributes` is set.
- **Each call uses its own connection.** There is no connection pool and nothing to close.

## TypeScript

The package ships its types. Useful imports:

```ts
import type {
  ActiveDirectory,       // the client
  ActiveDirectoryConfig, // createActiveDirectory's argument
  User,
  Group,
  AuthenticateResult,
  FindResult,
} from '@mrphilipp7/active-directory';
```
