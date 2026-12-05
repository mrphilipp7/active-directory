# Search and Server Info

## `find(filter, options?)`

Finds every entry matching an [LDAP filter](/options#filters) and sorts them by kind. Resolves to `{ users, groups, other }`.

```ts
const { users, groups, other } = await ad.find('cn=*Smith*');
```

- `users` and `groups` are converted the same way as from [`findUsers`](/users) and [`findGroups`](/groups).
- `other` holds everything else, such as computers, contacts and OUs, as `DirectoryEntry` objects: `dn` plus whatever attributes they have.

The filter is required. Options: `baseDN`, `attributes` (applies to every kind), `sizeLimit`, and `includeMembership` (adds `groups` to users).

## `findDeletedObjects(filter?, options?)`

Finds objects in AD's Deleted Objects container: accounts and groups that were deleted but not yet purged. Resolves to `DirectoryEntry[]`.

```ts
const [deleted] = await ad.findDeletedObjects('sAMAccountName=jdoe');
deleted?.lastKnownParent; // 'OU=Users,DC=corp,DC=com'
deleted?.isDeleted; // true
```

- Searches the domain's `CN=Deleted Objects` container, which it finds from the server's `defaultNamingContext`, so it works even when the config's `baseDN` is an OU. To search another container, pass it as `baseDN`.
- Returns every attribute AD keeps on deleted objects unless `attributes` is set.
- Listing deleted objects requires permission, which only administrators have by default. Without it, the result is empty.

Options: `baseDN`, `attributes`, `sizeLimit`.

## `getRootDSE()`

Reads the server's root entry (the "root DSE"): what the server is and what it supports. No login is needed.

There are two ways to call it:

```ts
// With a client: reads the configured server
const rootDSE = await ad.getRootDSE();

// Without a config: any server
import { getRootDSE } from '@mrphilipp7/active-directory';
const rootDSE = await getRootDSE('ldaps://dc1.corp.example.com', {
  timeout: 5000,
  tlsOptions: { ca },
});
```

Both accept `attributes` to return only some values.

```ts
interface RootDSE {
  defaultNamingContext?: string; // the domain, e.g. 'DC=corp,DC=example,DC=com'
  rootDomainNamingContext?: string;
  configurationNamingContext?: string;
  schemaNamingContext?: string;
  namingContexts?: string[];
  dnsHostName?: string; // e.g. 'dc1.corp.example.com'
  serverName?: string;
  dsServiceName?: string;
  ldapServiceName?: string;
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
}
```
