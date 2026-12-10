# Groups

All group lookups return only groups. Results have [readable values](/results).

## `findGroup(groupName, options?)`

Finds one group by common name (`Sales`) or distinguished name. Resolves to `Group | undefined`.

```ts
const group = await ad.findGroup('Sales');
console.log(group?.description);
```

| Option       | Description                                                     |
| ------------ | --------------------------------------------------------------- |
| `baseDN`     | Search below this DN instead of the config's.                    |
| `attributes` | Attributes to return, replacing the configured or default list.  |

Throws `operation_failed` if the name matches more than one group. Common names don't have to be unique across OUs; when they aren't, use the distinguished name.

### Members

`member` isn't returned by default. Ask for it to get the DNs of the group's direct members:

```ts
const group = await ad.findGroup('Sales', { attributes: ['cn', 'member'] });
group?.member; // ['CN=John Doe,OU=Users,DC=corp,DC=com', ...]
```

AD returns at most 1,500 values of an attribute per request. Larger lists are fetched in further requests and merged, so `member` is always complete.

`member` lists direct members only, and includes groups. For every user in the group, nested groups included, use [`getUsersForGroup`](/membership#getusersforgroup-groupname-options).

## `findGroups(filter?, options?)`

Finds every group matching an [LDAP filter](/options#filters). Resolves to `Group[]`, empty when nothing matches. Without a filter, returns every group.

```ts
const appGroups = await ad.findGroups('cn=App-*');
```

Options: `baseDN`, `attributes`, `sizeLimit`.

## `groupExists(groupName, options?)`

Whether a group exists. Resolves to `boolean`. Accepts `baseDN` as an option.

```ts
if (!(await ad.groupExists('App Admins'))) {
  throw new Error('Create the "App Admins" group first.');
}
```

## Type

```ts
interface Group {
  dn: string;
  distinguishedName?: string;
  cn?: string;
  description?: string;
  objectCategory?: string;
  sAMAccountName?: string;
  mail?: string;
  objectGUID?: string;
  objectSid?: string;
  member?: string[];
  memberOf?: string[];
  groupType?: number;
  whenCreated?: Date;
  whenChanged?: Date;
  [attribute: string]: AttributeValue | undefined; // anything else you request
}
```
