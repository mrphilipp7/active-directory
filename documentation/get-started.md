# Getting Started

`@mrphilipp7/active-directory` is a TypeScript client for Microsoft Active Directory over LDAP. It logs users in, finds users and groups, and checks group membership, including nested groups.

It replaces the [`activedirectory`](https://www.npmjs.com/package/activedirectory) package with the same features, promises instead of callbacks, and readable values. Coming from `activedirectory`? See [Migrating](/migrating).

## Installation

::: code-group

```sh [npm]
npm install @mrphilipp7/active-directory@next
```

```sh [bun]
bun add @mrphilipp7/active-directory@next
```

```sh [pnpm]
pnpm add @mrphilipp7/active-directory@next
```

```sh [yarn]
yarn add @mrphilipp7/active-directory@next
```

:::

`@next` installs the 1.0 release candidate. Until 1.0.0 is out, a plain install gets `0.0.2-beta`, an older version with a different API.

Requires Node.js 22 or later. Works with `import` and `require`.

## Basic usage

```ts
import { createActiveDirectory } from '@mrphilipp7/active-directory';

const ad = createActiveDirectory({
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com',
  password: process.env.AD_PASSWORD ?? '',
});

// Check a user's password
const result = await ad.authenticate('jdoe', 'their-password');
if (result.ok) {
  console.log(`Welcome, ${result.user.displayName}`);
} else {
  console.log(result.reason); // e.g. 'invalid_credentials', 'account_locked'
}

// Look things up
const user = await ad.findUser('jdoe');
const isAdmin = await ad.isUserMemberOf('jdoe', 'Admins');
```

`username` and `password` belong to a **service account**: an AD account the app uses to search the directory. Any domain user can usually search; it doesn't need admin rights.

## How connections work

`createActiveDirectory` doesn't connect. Each method call opens its own connection, logs in with the service account, does its work and closes the connection. There is nothing to close, pool or reconnect, and one client can be shared by your whole app.

To check the config at startup, call `testConnection`. It connects and logs in, and throws an [`ActiveDirectoryError`](/errors) saying what's wrong if that fails:

```ts
await ad.testConnection();
```

## Configuration

| Option       | Type                    | Description                                                                                       |
| ------------ | ----------------------- | ------------------------------------------------------------------------------------------------- |
| `url`        | `string`                | The server, e.g. `ldaps://dc1.corp.example.com`. Add a port if it isn't the default (636 for `ldaps`, 389 for `ldap`). |
| `baseDN`     | `string`                | Where searches start, e.g. `DC=corp,DC=example,DC=com`.                                            |
| `username`   | `string`                | The service account: `svc@corp.example.com`, `CORP\svc` or a distinguished name.                   |
| `password`   | `string`                | The service account's password.                                                                   |
| `attributes` | `{ user?, group? }`     | Attributes to return for users and groups, replacing the [defaults](/results#default-attributes). |
| `timeout`    | `number`                | Milliseconds allowed for connecting and for each operation. Default `10000`.                       |
| `tlsOptions` | `tls.ConnectionOptions` | Passed to Node's `tls.connect`.                                                                    |

A missing or invalid setting throws `ActiveDirectoryError` with code `invalid_input` right away, naming the setting.

::: tip Don't know your baseDN?
Ask the server. `getRootDSE` needs no login:

```ts
import { getRootDSE } from '@mrphilipp7/active-directory';

const { defaultNamingContext } = await getRootDSE('ldaps://dc1.corp.example.com');
// 'DC=corp,DC=example,DC=com'
```

:::

### Secure connections

Use `ldaps://` in production. Over plain `ldap://`, passwords cross the network readable, and domain controllers that require signing refuse the login.

If the server's certificate comes from your company's own certificate authority, Node won't trust it by default and the connection fails with `tls_failed`. Pass the authority's certificate:

```ts
import { readFileSync } from 'node:fs';

const ad = createActiveDirectory({
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com',
  password: process.env.AD_PASSWORD ?? '',
  tlsOptions: { ca: readFileSync('corp-root-ca.pem') },
});
```

## Usernames and group names

Every method that takes a username accepts any of these forms:

| Form               | Example                               |
| ------------------ | ------------------------------------- |
| sAMAccountName     | `jdoe`                                |
| userPrincipalName  | `jdoe@corp.example.com`               |
| Down-level logon   | `CORP\jdoe`                           |
| Distinguished name | `CN=John Doe,OU=Users,DC=corp,DC=com` |

Groups are named by their common name (`Sales`) or distinguished name. Names are escaped for you.

## Next steps

- [Authentication](/authentication): login results and failure reasons
- [Users](/users), [Groups](/groups) and [Membership](/membership): every lookup
- [Results and Values](/results): what comes back and in what form
- [Errors](/errors): what can go wrong and how to fix it
