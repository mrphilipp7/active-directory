# Membership

Every membership method follows **nested groups**. If `jdoe` is in `Admins`, and `Admins` is in `IT`, then `jdoe` is a member of both.

AD does the nesting on the server (with its `LDAP_MATCHING_RULE_IN_CHAIN` rule), so each answer takes one search however deep the groups go.

## `isUserMemberOf(username, groupName)`

Whether a user is in a group, directly or through nested groups. Resolves to `boolean`.

```ts
if (await ad.isUserMemberOf('jdoe', 'App Admins')) {
  // allow
}
```

Resolves to `false` if the user or the group doesn't exist. Throws `operation_failed` if either name matches more than one entry.

## `getGroupMembershipForUser(username, options?)`

Every group a user is in, directly or through nested groups. Resolves to `Group[]`.

```ts
const groups = await ad.getGroupMembershipForUser('jdoe');
const names = groups.map((group) => group.cn);
```

## `getGroupMembershipForGroup(groupName, options?)`

Every group a group is in, directly or through nested groups. Resolves to `Group[]`.

```ts
const parents = await ad.getGroupMembershipForGroup('Admins'); // [IT, ...]
```

## `getUsersForGroup(groupName, options?)`

Every user in a group, directly or through nested groups. Resolves to `User[]`. Groups inside the group are followed, not returned.

```ts
const members = await ad.getUsersForGroup('Sales');
const emails = members.map((user) => user.mail);
```

## Options

| Option       | Description                                                              |
| ------------ | ------------------------------------------------------------------------ |
| `baseDN`     | Where to search for the **results**.                                      |
| `attributes` | Attributes to return for each result.                                     |
| `sizeLimit`  | Return at most this many results.                                         |

The named user or group is always looked up from the config's `baseDN`. So you can narrow results to one OU without the user lookup failing:

```ts
const appGroups = await ad.getGroupMembershipForUser('jdoe', {
  baseDN: 'OU=App Groups,DC=corp,DC=com',
});
```

An unknown user or group gives `[]`.

## `includeMembership`

`findUser`, `findUsers` and `find` can add each user's groups as `user.groups`, saving a second call:

```ts
const user = await ad.findUser('jdoe', { includeMembership: true });
user?.groups; // Group[], nested groups included
```

It costs one extra search per user. With `findUsers` over many users, prefer `getUsersForGroup` for the groups you care about.

## Primary groups

Every user has a primary group, usually "Domain Users". AD stores it as a number on the user (`primaryGroupID`) rather than as membership, so it is not seen by these methods. In practice this only matters for "Domain Users", which every user is in anyway.
