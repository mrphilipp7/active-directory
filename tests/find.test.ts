import { describe, expect, test } from 'bun:test';

import type {
  LdapEntry,
  SearchOptions,
} from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import { kindOf } from '../package/active-directory/find.js';
import { DEFAULT_GROUP_ATTRIBUTES } from '../package/active-directory/groups.js';
import type { ActiveDirectoryConfig } from '../package/active-directory/types.js';
import {
  COMPUTED_UAC,
  DEFAULT_USER_ATTRIBUTES,
} from '../package/active-directory/users.js';
import { fakeServer } from './fake-connection.js';

const config: ActiveDirectoryConfig = {
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=com',
  username: 'svc-app@corp.com',
  password: 'svc-pass',
};

const entry = (dn: string, attributes: LdapEntry['attributes']): LdapEntry => ({
  dn,
  attributes,
  binary: {},
});

const USER = entry('CN=John Doe,OU=Users,DC=corp,DC=com', {
  objectClass: ['top', 'person', 'organizationalPerson', 'user'],
  sAMAccountName: ['jdoe'],
  userAccountControl: ['512'],
  [COMPUTED_UAC]: ['16'],
});
const GROUP = entry('CN=Sales,OU=Groups,DC=corp,DC=com', {
  objectClass: ['top', 'group'],
  cn: ['Sales'],
});
const COMPUTER = entry('CN=PC1,OU=Computers,DC=corp,DC=com', {
  objectClass: ['top', 'person', 'organizationalPerson', 'user', 'computer'],
  cn: ['PC1'],
  [COMPUTED_UAC]: ['0'],
});

/** A client over a fake directory that returns `entries` for every search. */
function setup(
  entries: LdapEntry[] = [],
  overrides: Partial<ActiveDirectoryConfig> = {},
) {
  const searches: { baseDN: string; options: SearchOptions }[] = [];
  const server = fakeServer({
    search(baseDN, options) {
      searches.push({ baseDN, options });
      return options.filter.includes('1.2.840.113556.1.4.1941')
        ? [entry('CN=Sales,OU=Groups,DC=corp,DC=com', { cn: ['Sales'] })]
        : entries;
    },
  });
  const ad = createActiveDirectoryWith(
    { ...config, ...overrides },
    server.open,
  );
  return { ad, server, searches };
}

async function rejection(
  promise: Promise<unknown>,
): Promise<ActiveDirectoryError> {
  const error = await promise.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ActiveDirectoryError);
  return error as ActiveDirectoryError;
}

describe('kindOf', () => {
  test.each([
    [['top', 'person', 'organizationalPerson', 'user'], 'user'],
    [['top', 'person'], 'user'],
    [['top', 'group'], 'group'],
    [['top', 'person', 'user', 'computer'], 'other'],
    [['top', 'contact'], 'other'],
    [['top', 'organizationalUnit'], 'other'],
    [[], 'other'],
    [['TOP', 'USER'], 'user'],
  ])('sorts %p as %p', (classes, kind) => {
    expect<string>(kindOf(classes)).toBe(kind);
  });
});

describe('find', () => {
  test('sorts the matches into users, groups and other', async () => {
    const { ad } = setup([USER, GROUP, COMPUTER]);
    const { users, groups, other } = await ad.find('cn=*');

    expect(users).toEqual([
      {
        dn: 'CN=John Doe,OU=Users,DC=corp,DC=com',
        sAMAccountName: 'jdoe',
        userAccountControl: 512,
        disabled: false,
        passwordNeverExpires: false,
        passwordNotRequired: false,
        smartcardRequired: false,
        locked: true,
        passwordExpired: false,
      },
    ]);
    expect(groups).toEqual([
      { dn: 'CN=Sales,OU=Groups,DC=corp,DC=com', cn: 'Sales' },
    ]);
    // objectClass and the computed attribute were only requested internally.
    expect(other).toEqual([
      { dn: 'CN=PC1,OU=Computers,DC=corp,DC=com', cn: 'PC1' },
    ]);
  });

  test('requests the user and group attributes, plus objectClass', async () => {
    const { ad, searches } = setup();
    await ad.find('(cn=*)');
    const attributes = searches[0]?.options.attributes ?? [];
    for (const name of [
      ...DEFAULT_USER_ATTRIBUTES,
      ...DEFAULT_GROUP_ATTRIBUTES,
      COMPUTED_UAC,
      'objectClass',
    ]) {
      expect(attributes).toContain(name);
    }
    // Shared names such as cn are requested once.
    expect(attributes.filter((name) => name === 'cn')).toHaveLength(1);
    expect(searches[0]?.options.filter).toBe('(cn=*)');
  });

  test('uses options.attributes for every kind, and keeps objectClass if asked for', async () => {
    const { ad, searches } = setup([GROUP]);
    const { groups } = await ad.find('cn=*', {
      attributes: ['cn', 'objectClass'],
    });
    expect(searches[0]?.options.attributes).toEqual([
      'cn',
      'objectClass',
      COMPUTED_UAC,
    ]);
    expect(groups[0]?.objectClass).toEqual(['top', 'group']);
  });

  test('passes baseDN and sizeLimit', async () => {
    const { ad, searches } = setup();
    await ad.find('cn=*', { baseDN: 'OU=Staff,DC=corp,DC=com', sizeLimit: 3 });
    expect(searches[0]).toMatchObject({
      baseDN: 'OU=Staff,DC=corp,DC=com',
      options: { sizeLimit: 3 },
    });
  });

  test('adds groups to users with includeMembership', async () => {
    const { ad } = setup([USER, GROUP]);
    const { users, groups } = await ad.find('cn=*', {
      includeMembership: true,
    });
    expect(users[0]?.groups?.map((group) => group.cn)).toEqual(['Sales']);
    expect(groups[0] && 'groups' in groups[0]).toBe(false);
  });

  test('does not change the entries the connection returned', async () => {
    const { ad } = setup([USER]);
    await ad.find('cn=*');
    expect(USER.attributes.objectClass).toBeDefined();
  });

  test.each([undefined, '', '(cn=a'])(
    'throws invalid_input for filter %p without connecting',
    async (filter) => {
      const { ad, server } = setup();
      const error = await rejection(
        Promise.resolve().then(() => ad.find(filter as string)),
      );
      expect(error.code).toBe('invalid_input');
      expect(server.configs).toEqual([]);
    },
  );
});

describe('findDeletedObjects', () => {
  const DELETED = entry(
    'CN=John Doe\\0ADEL:3f2504e0-4f89-11d3-9a0c-0305e82c3301,CN=Deleted Objects,DC=corp,DC=com',
    {
      isDeleted: ['TRUE'],
      sAMAccountName: ['jdoe'],
      lastKnownParent: ['OU=Users,DC=corp,DC=com'],
      whenChanged: ['20251201080000.0Z'],
    },
  );

  /**
   * A client whose config baseDN is an OU, over a directory whose root DSE
   * reports `domain` (or nothing, for `null`) and whose other searches return `entries`.
   */
  function deletedSetup(
    entries: LdapEntry[] = [],
    domain: string | null = 'DC=corp,DC=com',
  ) {
    const searches: { baseDN: string; options: SearchOptions }[] = [];
    const server = fakeServer({
      search(baseDN, options) {
        searches.push({ baseDN, options });
        if (baseDN === '') {
          return [entry('', domain ? { defaultNamingContext: [domain] } : {})];
        }
        return entries;
      },
    });
    const ad = createActiveDirectoryWith(
      { ...config, baseDN: 'OU=Staff,DC=corp,DC=com' },
      server.open,
    );
    return { ad, server, searches };
  }

  test('returns the deleted objects, converted', async () => {
    const { ad } = deletedSetup([DELETED]);
    const [found] = await ad.findDeletedObjects();
    expect(found).toEqual({
      dn: DELETED.dn,
      isDeleted: true,
      sAMAccountName: 'jdoe',
      lastKnownParent: 'OU=Users,DC=corp,DC=com',
      whenChanged: new Date('2025-12-01T08:00:00Z'),
    });
  });

  test("finds the container from the domain, not the config's baseDN, like the original", async () => {
    const { ad, server, searches } = deletedSetup();
    await ad.findDeletedObjects();
    expect(searches).toEqual([
      {
        baseDN: '',
        options: {
          filter: '(objectClass=*)',
          scope: 'base',
          attributes: ['defaultNamingContext'],
        },
      },
      {
        baseDN: 'CN=Deleted Objects,DC=corp,DC=com',
        options: {
          filter: '(isDeleted=TRUE)',
          scope: 'one',
          binaryAttributes: ['objectGUID', 'objectSid'],
          showDeleted: true,
        },
      },
    ]);
    // Both searches share one connection.
    expect(server.configs).toHaveLength(1);
  });

  test('uses options.baseDN without asking for the domain, and passes the other options', async () => {
    const { ad, searches } = deletedSetup();
    await ad.findDeletedObjects('sAMAccountName=jdoe', {
      baseDN: 'CN=Deleted Objects,DC=other,DC=com',
      attributes: ['sAMAccountName'],
      sizeLimit: 10,
    });
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({
      baseDN: 'CN=Deleted Objects,DC=other,DC=com',
      options: {
        filter: '(&(isDeleted=TRUE)(sAMAccountName=jdoe))',
        scope: 'one',
        attributes: ['sAMAccountName'],
        sizeLimit: 10,
        showDeleted: true,
      },
    });
  });

  test('throws operation_failed when the server does not report its domain', async () => {
    const { ad } = deletedSetup([], null);
    const error = await rejection(ad.findDeletedObjects());
    expect(error.code).toBe('operation_failed');
    expect(error.message).toContain('options.baseDN');
  });

  test('throws invalid_input for a bad filter without connecting', async () => {
    const { ad, server } = deletedSetup();
    const error = await rejection(
      Promise.resolve().then(() => ad.findDeletedObjects('cn=a)')),
    );
    expect(error.code).toBe('invalid_input');
    expect(server.configs).toEqual([]);
  });
});
