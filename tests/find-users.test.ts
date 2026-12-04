import { describe, expect, test } from 'bun:test';

import type {
  LdapEntry,
  SearchOptions,
} from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import { USER_FILTER } from '../package/active-directory/filters.js';
import type { ActiveDirectoryConfig } from '../package/active-directory/types.js';
import {
  COMPUTED_UAC,
  DEFAULT_USER_ATTRIBUTES,
} from '../package/active-directory/users.js';
import { fakeServer } from './fake-connection.js';

const config: ActiveDirectoryConfig = {
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com',
  password: 'svc-pass',
};

const user = (name: string): LdapEntry => ({
  dn: `CN=${name},OU=Users,DC=corp,DC=example,DC=com`,
  attributes: {
    sAMAccountName: [name.toLowerCase()],
    whenCreated: ['20250714093012.0Z'],
  },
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

describe('findUser', () => {
  test('returns the converted user', async () => {
    const { ad } = setup([user('Jdoe')]);
    const found = await ad.findUser('jdoe');
    expect(found?.dn).toBe('CN=Jdoe,OU=Users,DC=corp,DC=example,DC=com');
    expect(found?.whenCreated).toEqual(new Date('2025-07-14T09:30:12Z'));
  });

  test('returns undefined when there is no such user', async () => {
    const { ad } = setup([]);
    expect(await ad.findUser('nobody')).toBeUndefined();
  });

  test.each([
    ['jdoe', '(sAMAccountName=jdoe)'],
    ['CORP\\jdoe', '(sAMAccountName=jdoe)'],
    ['jdoe@corp.com', '(userPrincipalName=jdoe@corp.com)'],
    ['CN=J,DC=corp,DC=com', '(distinguishedName=CN=J,DC=corp,DC=com)'],
  ])(
    'searches for %p as service account, with the user filter',
    async (name, match) => {
      const { ad, server, searches } = setup();
      await ad.findUser(name);

      expect(searches[0]?.options.filter).toBe(`(&${USER_FILTER}${match})`);
      expect(server.calls.map((call) => call.method)).toEqual([
        'bind',
        'search',
        'close',
      ]);
    },
  );

  test('requests the default attributes, the computed flags and binary IDs', async () => {
    const { ad, searches } = setup();
    await ad.findUser('jdoe');
    expect(searches[0]?.options).toMatchObject({
      attributes: [...DEFAULT_USER_ATTRIBUTES, COMPUTED_UAC],
      binaryAttributes: ['objectGUID', 'objectSid'],
    });
  });

  test('uses the config attributes, and per-call attributes over those', async () => {
    const { ad, searches } = setup([], { attributes: { user: ['mail'] } });
    await ad.findUser('jdoe');
    await ad.findUser('jdoe', { attributes: ['department'] });
    expect(searches[0]?.options.attributes).toEqual(['mail', COMPUTED_UAC]);
    expect(searches[1]?.options.attributes).toEqual([
      'department',
      COMPUTED_UAC,
    ]);
  });

  test('searches the config baseDN, or a per-call one', async () => {
    const { ad, searches } = setup();
    await ad.findUser('jdoe');
    await ad.findUser('jdoe', { baseDN: 'OU=Staff,DC=corp,DC=example,DC=com' });
    expect(searches.map((search) => search.baseDN)).toEqual([
      'DC=corp,DC=example,DC=com',
      'OU=Staff,DC=corp,DC=example,DC=com',
    ]);
  });

  test('throws operation_failed when the username matches several accounts', async () => {
    const { ad } = setup([user('A'), user('B')]);
    const error = await rejection(ad.findUser('jdoe'));
    expect(error.code).toBe('operation_failed');
    expect(error.message).toContain('2 accounts');
  });

  test.each(['', 'CORP\\', 42])(
    'throws invalid_input for %p without connecting',
    async (name) => {
      const { ad, server } = setup();
      const error = await rejection(
        Promise.resolve().then(() => ad.findUser(name as string)),
      );
      expect(error.code).toBe('invalid_input');
      expect(server.configs).toEqual([]);
    },
  );

  test('throws invalid_input for bad options without connecting', async () => {
    const { ad, server } = setup();
    const error = await rejection(
      Promise.resolve().then(() => ad.findUser('jdoe', { baseDN: '' })),
    );
    expect(error.code).toBe('invalid_input');
    expect(server.configs).toEqual([]);
  });
});

describe('findUsers', () => {
  test('returns every match, converted', async () => {
    const { ad } = setup([user('A'), user('B')]);
    const users = await ad.findUsers('cn=*');
    expect(users.map((found) => found.sAMAccountName)).toEqual(['a', 'b']);
    expect(users[0]?.whenCreated).toBeInstanceOf(Date);
  });

  test('combines the filter with the user filter, adding parentheses', async () => {
    const { ad, searches } = setup();
    await ad.findUsers('cn=*George*');
    await ad.findUsers('(department=Sales)');
    expect(searches.map((search) => search.options.filter)).toEqual([
      `(&${USER_FILTER}(cn=*George*))`,
      `(&${USER_FILTER}(department=Sales))`,
    ]);
  });

  test('returns every user without a filter', async () => {
    const { ad, searches } = setup();
    await ad.findUsers();
    expect(searches[0]?.options.filter).toBe(USER_FILTER);
  });

  test('passes sizeLimit to the server', async () => {
    const { ad, searches } = setup();
    await ad.findUsers('cn=*', { sizeLimit: 25 });
    await ad.findUsers('cn=*');
    expect(searches[0]?.options.sizeLimit).toBe(25);
    expect(searches[1]?.options.sizeLimit).toBeUndefined();
  });

  test('returns an empty array when nothing matches', async () => {
    const { ad } = setup([]);
    expect(await ad.findUsers('cn=nobody')).toEqual([]);
  });

  test.each(['(cn=a', '', 'cn=a)'])(
    'throws invalid_input for filter %p without connecting',
    async (filter) => {
      const { ad, server } = setup();
      const error = await rejection(
        Promise.resolve().then(() => ad.findUsers(filter)),
      );
      expect(error.code).toBe('invalid_input');
      expect(server.configs).toEqual([]);
    },
  );

  test('throws invalid_input for a bad sizeLimit', async () => {
    const { ad } = setup();
    const error = await rejection(
      Promise.resolve().then(() => ad.findUsers('cn=*', { sizeLimit: 0 })),
    );
    expect(error.code).toBe('invalid_input');
  });
});

describe('userExists', () => {
  test('is true when the user is found', async () => {
    const { ad } = setup([user('Jdoe')]);
    expect(await ad.userExists('jdoe')).toBe(true);
  });

  test('is false when the user is not found', async () => {
    const { ad } = setup([]);
    expect(await ad.userExists('nobody')).toBe(false);
  });

  test('is true even when several accounts match', async () => {
    const { ad } = setup([user('A'), user('B')]);
    expect(await ad.userExists('jdoe')).toBe(true);
  });

  test('requests only the DN', async () => {
    const { ad, searches } = setup();
    await ad.userExists('jdoe@corp.com', { baseDN: 'OU=Staff,DC=corp' });
    expect(searches[0]).toMatchObject({
      baseDN: 'OU=Staff,DC=corp',
      options: {
        filter: `(&${USER_FILTER}(userPrincipalName=jdoe@corp.com))`,
        attributes: ['distinguishedName'],
      },
    });
  });

  test('throws invalid_input for an empty username', async () => {
    const { ad } = setup();
    const error = await rejection(
      Promise.resolve().then(() => ad.userExists('')),
    );
    expect(error.code).toBe('invalid_input');
  });
});
