# Users

All user lookups return only user accounts: computers, groups and contacts are left out. Results have [readable values](/results).

## `findUser(username, options?)`

Finds one user by any [username form](/get-started#usernames-and-group-names). Resolves to `User | undefined`.

```ts
const user = await ad.findUser('jdoe@corp.example.com');

if (!user) {
  console.log('No such user');
} else if (user.locked) {
  console.log(`Locked out since ${user.lockoutTime?.toLocaleString()}`);
}
```

| Option              | Description                                                                    |
| ------------------- | ------------------------------------------------------------------------------ |
| `baseDN`            | Search below this DN instead of the config's.                                   |
| `attributes`        | Attributes to return, replacing the configured or default list.                 |
| `includeMembership` | Also fetch every group the user is in, nested ones included, into `user.groups`. |

```ts
const user = await ad.findUser('jdoe', {
  attributes: ['displayName', 'mail', 'department', 'manager'],
  includeMembership: true,
});
user?.groups?.map((group) => group.cn); // ['Sales', 'All Staff', ...]
```

Throws `operation_failed` if the username matches more than one account. A `sAMAccountName` is unique within a domain, but if your `baseDN` covers several domains, use a `userPrincipalName` or distinguished name.

## `findUsers(filter?, options?)`

Finds every user matching an [LDAP filter](/options#filters). Resolves to `User[]`, empty when nothing matches. Without a filter, returns every user.

```ts
const georges = await ad.findUsers('cn=*George*');
const sales = await ad.findUsers(`(department=${escapeFilter(input)})`);
const everyone = await ad.findUsers();
```

| Option              | Description                                                                      |
| ------------------- | -------------------------------------------------------------------------------- |
| `baseDN`            | Search below this DN instead of the config's.                                     |
| `attributes`        | Attributes to return.                                                             |
| `sizeLimit`         | Return at most this many users.                                                   |
| `includeMembership` | Fill `groups` on every user. Costs one extra search per user, so use it with care. |

Results page automatically past AD's 1,000-per-request limit.

## `userExists(username, options?)`

Whether a user exists. Resolves to `boolean`. Accepts `baseDN` as an option.

```ts
if (await ad.userExists('jdoe')) {
  // ...
}
```

Unlike `findUser`, it doesn't throw when the username matches several accounts: they all exist.

## Type

```ts
interface User {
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
  objectGUID?: string;
  objectSid?: string;
  memberOf?: string[];
  whenCreated?: Date;
  whenChanged?: Date;
  pwdLastSet?: Date;
  lockoutTime?: Date;
  lastLogonTimestamp?: Date;
  accountExpires?: Date;
  userAccountControl?: number;
  disabled?: boolean;
  locked?: boolean;
  passwordExpired?: boolean;
  passwordNeverExpires?: boolean;
  passwordNotRequired?: boolean;
  smartcardRequired?: boolean;
  groups?: Group[]; // with includeMembership
  [attribute: string]: AttributeValue | Group[] | undefined; // anything else you request
}
```

Only attributes that were requested and are set on the account are present. See [Results and Values](/results) for how each is converted.
