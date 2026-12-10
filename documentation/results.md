# Results and Values

Users, groups and other entries are plain objects. Each attribute sits directly on the object under its AD name, and every result has a `dn`:

```ts
const user = await ad.findUser('jdoe');
user?.dn; // 'CN=John Doe,OU=Users,DC=corp,DC=com'
user?.mail; // 'jdoe@corp.example.com'
user?.department; // any attribute you request, under its AD name
```

Only attributes that were requested **and** have a value are present. A missing attribute is `undefined`, never an empty string.

## Value conversions

AD stores many values in formats that are awkward to use. They are converted for you:

| Attribute                                                                                                              | Raw AD value              | Returned as                                               |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------------------------------------------------- |
| `whenCreated`, `whenChanged`                                                                                           | `'20250714093012.0Z'`     | `Date`                                                    |
| `pwdLastSet`, `lockoutTime`, `accountExpires`, `lastLogon`, `lastLogonTimestamp`, `lastLogoff`, `badPasswordTime`       | `'133650000000000000'`    | `Date`; left out when not set or "never"                  |
| `userAccountControl`, `groupType`, `primaryGroupID`, `sAMAccountType`, `badPwdCount`, `logonCount`                      | `'512'`                   | `number`                                                  |
| `objectGUID`                                                                                                           | 16 bytes                  | `'3f2504e0-4f89-11d3-9a0c-0305e82c3301'`                  |
| `objectSid`                                                                                                            | bytes                     | `'S-1-5-21-1004336348-1177238915-682003330-512'`          |
| `memberOf`, `member`, `objectClass`, `proxyAddresses`, `servicePrincipalName`, `url`, `otherTelephone`, `otherMobile`, `otherHomePhone`, `otherMailbox` | one or more values | Always `string[]`, even with one value |
| `isDeleted`                                                                                                            | `'TRUE'`                  | `boolean`                                                 |
| Any other text attribute                                                                                               |                           | `string`, or `string[]` if it has several values          |
| Any other binary attribute, e.g. `thumbnailPhoto`                                                                      | bytes                     | `Uint8Array`, or `Uint8Array[]`                           |

Attribute names match case-insensitively, as in LDAP, and keep the spelling the server returned.

Some values are left out rather than shown as odd dates: a `pwdLastSet` of `0` (the user must change their password at next login), a `lockoutTime` of `0` (not locked), and an `accountExpires` of `0` or "never".

## Account flags

Users also get booleans for the most-checked account states:

| Flag                   | `true` when                                     | Comes from                              |
| ---------------------- | ----------------------------------------------- | --------------------------------------- |
| `disabled`             | The account is disabled                         | `userAccountControl`                    |
| `passwordNeverExpires` | The password never expires                      | `userAccountControl`                    |
| `passwordNotRequired`  | The account may have an empty password          | `userAccountControl`                    |
| `smartcardRequired`    | Logging in needs a smart card                   | `userAccountControl`                    |
| `locked`               | The account is locked out right now             | AD's computed account state             |
| `passwordExpired`      | The password has expired                        | AD's computed account state             |

The first four are present when `userAccountControl` is among the requested attributes (it is by default). `locked` and `passwordExpired` are always computed by AD for the current moment, so `locked` is correct even after a lockout has timed out, which `lockoutTime` alone can't tell you.

## Default attributes

Returned unless the config or the call sets `attributes`:

- **Users:** `distinguishedName`, `userPrincipalName`, `sAMAccountName`, `mail`, `lockoutTime`, `whenCreated`, `pwdLastSet`, `userAccountControl`, `employeeID`, `sn`, `givenName`, `initials`, `cn`, `displayName`, `comment`, `description`, `objectGUID`, `objectSid`
- **Groups:** `distinguishedName`, `objectCategory`, `cn`, `description`, `objectGUID`, `objectSid`

These are the `activedirectory` package's defaults, plus `objectGUID` and `objectSid`, which give every result a permanent ID that survives renames and moves.

## Types

All result types are exported:

```ts
import type {
  User,
  Group,
  DirectoryEntry,
  FindResult,
  RootDSE,
  AuthenticateResult,
  AttributeValue,
} from '@mrphilipp7/active-directory';
```
