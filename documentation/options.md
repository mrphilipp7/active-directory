# Options and Filters

## Options

Options are always the last argument, and always optional.

| Option              | Type       | Used by                                             | Description                                                     |
| ------------------- | ---------- | --------------------------------------------------- | --------------------------------------------------------------- |
| `baseDN`            | `string`   | every lookup                                        | Search below this DN instead of the config's `baseDN`.           |
| `attributes`        | `string[]` | every lookup except `userExists` and `groupExists`  | Attributes to return, replacing the configured or default list.  |
| `sizeLimit`         | `number`   | methods that return arrays                          | Return at most this many entries.                                |
| `includeMembership` | `boolean`  | `findUser`, `findUsers`, `find`                     | Add `groups` to each user, nested groups included.               |

Invalid options throw `invalid_input` before anything connects.

### `attributes`

Replaces the list, so name everything you want back:

```ts
await ad.findUser('jdoe', { attributes: ['displayName', 'mail', 'department'] });
```

`['*']` returns every attribute that has a value. `dn` is always included. To change the lists for every call, set `attributes.user` and `attributes.group` in the config.

### `baseDN`

Limits the search to part of the directory:

```ts
await ad.findUsers('cn=*', { baseDN: 'OU=Contractors,DC=corp,DC=com' });
```

In [membership methods](/membership#options), `baseDN` applies to the results, not to the user or group you name.

## Filters

`findUsers`, `findGroups`, `find` and `findDeletedObjects` take a standard [LDAP filter](https://ldap.com/ldap-filters/):

| Filter                                 | Matches                                      |
| -------------------------------------- | -------------------------------------------- |
| `(department=Sales)`                   | `department` is exactly `Sales`              |
| `(cn=*George*)`                        | `cn` contains `George`                       |
| `(mail=*)`                             | `mail` is set                                |
| `(&(department=Sales)(title=Manager))` | both                                         |
| `(\|(department=Sales)(department=HR))` | either                                      |
| `(!(mail=*))`                          | `mail` is not set                            |

Outer parentheses are optional: `cn=*George*` works. Unbalanced parentheses throw `invalid_input` before anything connects.

`findUsers` and `findGroups` combine your filter with their own, so they only ever return users or groups. `find` uses your filter alone.

### Escaping user input

Filters are used as written. If part of one comes from a user, escape it with `escapeFilter`, or input like `*` or `)(` changes what the filter matches:

```ts
import { escapeFilter } from '@mrphilipp7/active-directory';

await ad.findUsers(`(mail=${escapeFilter(input)})`); // ✅
await ad.findUsers(`(mail=${input})`); // ❌ input "*" matches every user
```

Usernames and group names passed to methods like `findUser` and `isUserMemberOf` are escaped for you.

## Helpers

| Function                           | Returns                                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------- |
| `escapeFilter(value)`              | `value` safe to use inside a filter: `escapeFilter('a*(b)')` → `'a\2a\28b\29'`                       |
| `escapeDN(value)`                  | `value` safe to use as one part of a DN: `escapeDN('Smith, John')` → `'Smith\, John'`                |
| `formatDomainUser(username, domain)` | The `DOMAIN\username` form: `formatDomainUser('jdoe', 'CORP')` → `'CORP\jdoe'`. Unchanged if it already has a domain. |

```ts
import { escapeDN } from '@mrphilipp7/active-directory';

const dn = `CN=${escapeDN(fullName)},OU=Users,DC=corp,DC=com`;
```
