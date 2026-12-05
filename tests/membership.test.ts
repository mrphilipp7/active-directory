import { describe, expect, test } from 'bun:test';

import type {
  LdapEntry,
  SearchOptions,
} from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import {
  GROUP_FILTER,
  inChain,
  USER_FILTER,
} from '../package/active-directory/filters.js';
import type { ActiveDirectoryConfig } from '../package/active-directory/types.js';
import { fakeServer } from './fake-connection.js';

const config: ActiveDirectoryConfig = {
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=com',
  username: 'svc-app@corp.com',
  password: 'svc-pass',
};

const JDOE = 'CN=John Doe,OU=Users,DC=corp,DC=com';
const ADMINS = 'CN=Admins,OU=Groups,DC=corp,DC=com';
const IT = 'CN=IT,OU=Groups,DC=corp,DC=com';

const entry = (dn: string, attributes: LdapEntry['attributes'] = {}) => ({
  dn,
  attributes,
  binary: {},
});

/**
 * A fake directory with one user (jdoe), in Admins, which is nested in IT.
 * Answers each search by its filter.
 */
function directory(answers: Record<string, LdapEntry[]> = {}) {
  const routes: Record<string, LdapEntry[]> = {
    [`(&${USER_FILTER}(sAMAccountName=jdoe))`]: [entry(JDOE)],
    [`(&${GROUP_FILTER}(cn=Admins))`]: [entry(ADMINS)],
    [`(&${GROUP_FILTER}(cn=IT))`]: [entry(IT)],
    [`(&${GROUP_FILTER}${inChain('member', JDOE)})`]: [
      entry(ADMINS, { cn: ['Admins'] }),
      entry(IT, { cn: ['IT'] }),
    ],
    [`(&${GROUP_FILTER}${inChain('member', ADMINS)})`]: [
      entry(IT, { cn: ['IT'] }),
    ],
    [`(&${USER_FILTER}${inChain('memberOf', IT)})`]: [
      entry(JDOE, { sAMAccountName: ['jdoe'] }),
    ],
    [inChain('memberOf', ADMINS)]: [entry(JDOE)],
    [inChain('memberOf', IT)]: [entry(JDOE)],
    ...answers,
  };
  const searches: { baseDN: string; options: SearchOptions }[] = [];
  const server = fakeServer({
    search(baseDN, options) {
      searches.push({ baseDN, options });
      return routes[options.filter] ?? [];
    },
  });
  const ad = createActiveDirectoryWith(config, server.open);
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

describe('inChain', () => {
  test('uses the in-chain matching rule and escapes the DN', () => {
    expect(inChain('member', 'CN=Doe\\, John (x),DC=corp')).toBe(
      '(member:1.2.840.113556.1.4.1941:=CN=Doe\\5c, John \\28x\\29,DC=corp)',
    );
  });
});

describe('isUserMemberOf', () => {
  test('is true for a direct group and a nested one', async () => {
    const { ad } = directory();
    expect(await ad.isUserMemberOf('jdoe', 'Admins')).toBe(true);
    expect(await ad.isUserMemberOf('jdoe', 'IT')).toBe(true);
  });

  test('checks the user entry itself against the group chain, in one connection', async () => {
    const { ad, server, searches } = directory();
    await ad.isUserMemberOf('jdoe', 'IT');
    expect(searches[2]).toEqual({
      baseDN: JDOE,
      options: {
        filter: inChain('memberOf', IT),
        scope: 'base',
        attributes: ['distinguishedName'],
      },
    });
    expect(server.configs).toHaveLength(1);
  });

  test('is false when the user is not in the group', async () => {
    const { ad } = directory({ [inChain('memberOf', IT)]: [] });
    expect(await ad.isUserMemberOf('jdoe', 'IT')).toBe(false);
  });

  test('is false when the user or the group does not exist', async () => {
    const { ad } = directory();
    expect(await ad.isUserMemberOf('nobody', 'IT')).toBe(false);
    expect(await ad.isUserMemberOf('jdoe', 'Nobody')).toBe(false);
  });

  test('throws operation_failed when the group name is ambiguous', async () => {
    const { ad } = directory({
      [`(&${GROUP_FILTER}(cn=IT))`]: [entry(IT), entry(`${IT}2`)],
    });
    const error = await rejection(ad.isUserMemberOf('jdoe', 'IT'));
    expect(error.code).toBe('operation_failed');
  });

  test.each([
    ['', 'IT'],
    ['jdoe', ''],
  ])(
    'throws invalid_input for %p, %p without connecting',
    async (username, groupName) => {
      const { ad, server } = directory();
      const error = await rejection(
        Promise.resolve().then(() => ad.isUserMemberOf(username, groupName)),
      );
      expect(error.code).toBe('invalid_input');
      expect(server.configs).toEqual([]);
    },
  );
});

describe('getGroupMembershipForUser', () => {
  test('returns every group, nested ones included', async () => {
    const { ad } = directory();
    const groups = await ad.getGroupMembershipForUser('jdoe');
    expect(groups.map((group) => group.cn)).toEqual(['Admins', 'IT']);
  });

  test('looks the user up from the config baseDN, and groups from options.baseDN', async () => {
    const { ad, searches } = directory();
    await ad.getGroupMembershipForUser('jdoe', {
      baseDN: 'OU=Groups,DC=corp,DC=com',
      attributes: ['cn', 'mail'],
    });
    expect(searches.map((search) => search.baseDN)).toEqual([
      'DC=corp,DC=com',
      'OU=Groups,DC=corp,DC=com',
    ]);
    expect(searches[1]?.options.attributes).toEqual(['cn', 'mail']);
  });

  test('returns an empty array for an unknown user', async () => {
    const { ad } = directory();
    expect(await ad.getGroupMembershipForUser('nobody')).toEqual([]);
  });
});

describe('getGroupMembershipForGroup', () => {
  test('returns every group the group belongs to', async () => {
    const { ad } = directory();
    const groups = await ad.getGroupMembershipForGroup('Admins');
    expect(groups.map((group) => group.cn)).toEqual(['IT']);
  });

  test('returns an empty array for an unknown group', async () => {
    const { ad } = directory();
    expect(await ad.getGroupMembershipForGroup('Nobody')).toEqual([]);
  });
});

describe('getUsersForGroup', () => {
  test('returns every user in the group, nested members included', async () => {
    const { ad } = directory();
    const users = await ad.getUsersForGroup('IT');
    expect(users.map((user) => user.sAMAccountName)).toEqual(['jdoe']);
  });

  test('returns an empty array for an unknown group', async () => {
    const { ad } = directory();
    expect(await ad.getUsersForGroup('Nobody')).toEqual([]);
  });

  test('throws invalid_input for a bad sizeLimit', async () => {
    const { ad } = directory();
    const error = await rejection(
      Promise.resolve().then(() => ad.getUsersForGroup('IT', { sizeLimit: 0 })),
    );
    expect(error.code).toBe('invalid_input');
  });
});

describe('includeMembership', () => {
  test('findUser adds every group to user.groups', async () => {
    const { ad, server } = directory();
    const user = await ad.findUser('jdoe', { includeMembership: true });
    expect(user?.groups?.map((group) => group.cn)).toEqual(['Admins', 'IT']);
    expect(server.configs).toHaveLength(1);
  });

  test('findUsers adds groups to each user', async () => {
    const { ad } = directory({
      [`(&${USER_FILTER}(cn=*))`]: [entry(JDOE), entry(ADMINS)],
    });
    const users = await ad.findUsers('cn=*', { includeMembership: true });
    expect(users.map((user) => user.groups?.length)).toEqual([2, 1]);
  });

  test('leaves groups out by default', async () => {
    const { ad, searches } = directory();
    const user = await ad.findUser('jdoe');
    expect(user && 'groups' in user).toBe(false);
    expect(searches).toHaveLength(1);
  });

  test('throws invalid_input for a non-boolean', async () => {
    const { ad } = directory();
    const error = await rejection(
      Promise.resolve().then(() =>
        ad.findUser('jdoe', { includeMembership: 'yes' as never }),
      ),
    );
    expect(error.code).toBe('invalid_input');
  });
});
