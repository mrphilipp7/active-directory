import { describe, expect, test } from 'bun:test';

import type {
  LdapEntry,
  SearchOptions,
} from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import { GROUP_FILTER } from '../package/active-directory/filters.js';
import {
  DEFAULT_GROUP_ATTRIBUTES,
  groupNameFilter,
  toGroup,
} from '../package/active-directory/groups.js';
import type { ActiveDirectoryConfig } from '../package/active-directory/types.js';
import { fakeServer } from './fake-connection.js';

const config: ActiveDirectoryConfig = {
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com',
  password: 'svc-pass',
};

const group = (
  name: string,
  attributes: LdapEntry['attributes'] = {},
): LdapEntry => ({
  dn: `CN=${name},OU=Groups,DC=corp,DC=example,DC=com`,
  attributes: { cn: [name], ...attributes },
  binary: {},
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
      return entries;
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

describe('toGroup', () => {
  test('converts values like a user, without account flags', () => {
    const converted = toGroup(
      group('Sales', {
        member: ['CN=A,DC=corp'],
        groupType: ['-2147483646'],
        whenCreated: ['20250714093012.0Z'],
      }),
    );
    expect(converted).toEqual({
      dn: 'CN=Sales,OU=Groups,DC=corp,DC=example,DC=com',
      cn: 'Sales',
      member: ['CN=A,DC=corp'],
      groupType: -2147483646,
      whenCreated: new Date('2025-07-14T09:30:12Z'),
    });
  });
});

describe('groupNameFilter', () => {
  test.each([
    ['Sales', '(cn=Sales)'],
    ['Sales (EU)', '(cn=Sales \\28EU\\29)'],
    [
      'CN=Sales,OU=Groups,DC=corp',
      '(distinguishedName=CN=Sales,OU=Groups,DC=corp)',
    ],
  ])('finds %p with %p', (name, filter) => {
    expect(groupNameFilter(name)).toBe(filter);
  });
});

describe('findGroup', () => {
  test('returns the converted group', async () => {
    const { ad } = setup([group('Sales')]);
    const found = await ad.findGroup('Sales');
    expect(found).toEqual({
      dn: 'CN=Sales,OU=Groups,DC=corp,DC=example,DC=com',
      cn: 'Sales',
    });
  });

  test('returns undefined when there is no such group', async () => {
    const { ad } = setup([]);
    expect(await ad.findGroup('Nobody')).toBeUndefined();
  });

  test('searches with the group filter and the default attributes', async () => {
    const { ad, server, searches } = setup();
    await ad.findGroup(' Sales ');
    expect(searches[0]).toEqual({
      baseDN: 'DC=corp,DC=example,DC=com',
      options: {
        filter: `(&${GROUP_FILTER}(cn=Sales))`,
        attributes: DEFAULT_GROUP_ATTRIBUTES,
        binaryAttributes: ['objectGUID', 'objectSid'],
      },
    });
    expect(server.calls.map((call) => call.method)).toEqual([
      'bind',
      'search',
      'close',
    ]);
  });

  test('defaults match the original package, plus objectGUID and objectSid', () => {
    expect(DEFAULT_GROUP_ATTRIBUTES).toEqual([
      'distinguishedName',
      'objectCategory',
      'cn',
      'description',
      'objectGUID',
      'objectSid',
    ]);
  });

  test('uses the config attributes, and per-call attributes over those', async () => {
    const { ad, searches } = setup([], { attributes: { group: ['cn'] } });
    await ad.findGroup('Sales');
    await ad.findGroup('Sales', { attributes: ['member'] });
    expect(searches.map((search) => search.options.attributes)).toEqual([
      ['cn'],
      ['member'],
    ]);
  });

  test('searches a per-call baseDN', async () => {
    const { ad, searches } = setup();
    await ad.findGroup('Sales', { baseDN: 'OU=Groups,DC=corp' });
    expect(searches[0]?.baseDN).toBe('OU=Groups,DC=corp');
  });

  test('returns every member of a large group', async () => {
    const big = Array.from({ length: 1600 }, (_, i) => `CN=U${i},DC=corp`);
    const server = fakeServer({
      search(_baseDN, options) {
        if (options.scope === 'base') {
          return [
            {
              dn: 'CN=Big,DC=corp',
              attributes: { 'member;range=1500-*': big.slice(1500) },
              binary: {},
            },
          ];
        }
        return [
          {
            dn: 'CN=Big,DC=corp',
            attributes: { 'member;range=0-1499': big.slice(0, 1500) },
            binary: {},
          },
        ];
      },
    });
    const ad = createActiveDirectoryWith(config, server.open);
    const found = await ad.findGroup('Big', { attributes: ['member'] });
    expect(found?.member).toEqual(big);
  });

  test('throws operation_failed when the name matches several groups', async () => {
    const { ad } = setup([group('Sales'), group('Sales')]);
    const error = await rejection(ad.findGroup('Sales'));
    expect(error.code).toBe('operation_failed');
    expect(error.message).toContain('2 groups');
  });

  test.each(['', '   ', 42])(
    'throws invalid_input for %p without connecting',
    async (name) => {
      const { ad, server } = setup();
      const error = await rejection(
        Promise.resolve().then(() => ad.findGroup(name as string)),
      );
      expect(error.code).toBe('invalid_input');
      expect(server.configs).toEqual([]);
    },
  );
});

describe('findGroups', () => {
  test('returns every match, converted', async () => {
    const { ad } = setup([group('A'), group('B')]);
    const groups = await ad.findGroups('cn=*');
    expect(groups.map((found) => found.cn)).toEqual(['A', 'B']);
  });

  test('combines the filter with the group filter, adding parentheses', async () => {
    const { ad, searches } = setup();
    await ad.findGroups('cn=App-*');
    await ad.findGroups();
    expect(searches.map((search) => search.options.filter)).toEqual([
      `(&${GROUP_FILTER}(cn=App-*))`,
      GROUP_FILTER,
    ]);
  });

  test('passes sizeLimit to the server', async () => {
    const { ad, searches } = setup();
    await ad.findGroups('cn=*', { sizeLimit: 5 });
    expect(searches[0]?.options.sizeLimit).toBe(5);
  });

  test('throws invalid_input for a bad filter without connecting', async () => {
    const { ad, server } = setup();
    const error = await rejection(
      Promise.resolve().then(() => ad.findGroups('(cn=a')),
    );
    expect(error.code).toBe('invalid_input');
    expect(server.configs).toEqual([]);
  });
});

describe('groupExists', () => {
  test('is true when the group is found', async () => {
    const { ad } = setup([group('Sales')]);
    expect(await ad.groupExists('Sales')).toBe(true);
  });

  test('is false when the group is not found', async () => {
    const { ad } = setup([]);
    expect(await ad.groupExists('Nobody')).toBe(false);
  });

  test('requests only the DN', async () => {
    const { ad, searches } = setup();
    await ad.groupExists('CN=Sales,DC=corp', { baseDN: 'OU=Groups,DC=corp' });
    expect(searches[0]).toMatchObject({
      baseDN: 'OU=Groups,DC=corp',
      options: {
        filter: `(&${GROUP_FILTER}(distinguishedName=CN=Sales,DC=corp))`,
        attributes: ['distinguishedName'],
      },
    });
  });

  test('throws invalid_input for an empty name', async () => {
    const { ad } = setup();
    const error = await rejection(
      Promise.resolve().then(() => ad.groupExists('')),
    );
    expect(error.code).toBe('invalid_input');
  });
});
