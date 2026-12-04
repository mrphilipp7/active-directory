import { describe, expect, test } from 'bun:test';

import {
  type LdapEntry,
  LoginRejectedError,
} from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import { USER_FILTER } from '../package/active-directory/filters.js';
import { COMPUTED_UAC } from '../package/active-directory/users.js';
import { type FakeServer, fakeServer } from './fake-connection.js';

const SERVICE = { username: 'svc-app@corp.example.com', password: 'svc-pass' };
const JOHN_DN = 'CN=John Doe,OU=Users,DC=corp,DC=example,DC=com';

const john: LdapEntry = {
  dn: JOHN_DN,
  attributes: {
    sAMAccountName: ['jdoe'],
    displayName: ['John Doe'],
    userAccountControl: ['512'],
    [COMPUTED_UAC]: ['0'],
  },
  binary: {},
};

/** A client whose fake directory holds `entries` and accepts `johnPassword` for John. */
function setup(
  options: {
    entries?: LdapEntry[];
    userBind?: (dn: string, password: string) => void;
  } = {},
): { server: FakeServer; ad: ReturnType<typeof createActiveDirectoryWith> } {
  const server = fakeServer({
    bind(dn, password) {
      if (dn === SERVICE.username) return;
      if (options.userBind) return options.userBind(dn, password);
      if (dn !== JOHN_DN || password !== 'johnPassword') {
        throw new LoginRejectedError('data 52e, v4563');
      }
    },
    search: () => options.entries ?? [john],
  });
  const ad = createActiveDirectoryWith(
    {
      url: 'ldaps://dc1.corp.example.com',
      baseDN: 'DC=corp,DC=example,DC=com',
      ...SERVICE,
    },
    server.open,
  );
  return { server, ad };
}

describe('authenticate', () => {
  test('returns ok with the user when the password is right', async () => {
    const { ad } = setup();
    const result = await ad.authenticate('jdoe', 'johnPassword');

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.user.dn).toBe(JOHN_DN);
    expect(result.user.displayName).toBe('John Doe');
    expect(result.user.disabled).toBe(false);
    expect(result.user.locked).toBe(false);
  });

  test('looks the user up as the service account, then logs in as the user, then closes', async () => {
    const { server, ad } = setup();
    await ad.authenticate('jdoe', 'johnPassword');

    expect(server.calls.map((call) => call.method)).toEqual([
      'bind',
      'search',
      'bind',
      'close',
    ]);
    expect(server.calls[0]).toEqual({
      method: 'bind',
      dn: SERVICE.username,
      password: SERVICE.password,
    });
    expect(server.calls[2]).toEqual({
      method: 'bind',
      dn: JOHN_DN,
      password: 'johnPassword',
    });
  });

  test.each([
    ['jdoe', '(sAMAccountName=jdoe)'],
    ['CORP\\jdoe', '(sAMAccountName=jdoe)'],
    ['jdoe@corp.example.com', '(userPrincipalName=jdoe@corp.example.com)'],
    [JOHN_DN, `(distinguishedName=${JOHN_DN})`],
  ])('finds %p with the right filter', async (username, filter) => {
    const { server, ad } = setup();
    await ad.authenticate(username, 'johnPassword');

    const search = server.calls.find((call) => call.method === 'search');
    expect(search).toMatchObject({
      method: 'search',
      baseDN: 'DC=corp,DC=example,DC=com',
      options: { filter: `(&${USER_FILTER}${filter})` },
    });
  });

  test('escapes the username so it cannot change the filter', async () => {
    const { server, ad } = setup({ entries: [] });
    await ad.authenticate('*)(objectClass=*', 'anything');

    const search = server.calls.find((call) => call.method === 'search');
    expect(search).toMatchObject({
      options: {
        filter: `(&${USER_FILTER}(sAMAccountName=\\2a\\29\\28objectClass=\\2a))`,
      },
    });
  });

  test('requests the configured attributes and the binary IDs', async () => {
    const { server, ad } = setup();
    await ad.authenticate('jdoe', 'johnPassword');

    const search = server.calls.find((call) => call.method === 'search');
    expect(search).toMatchObject({
      options: { binaryAttributes: ['objectGUID', 'objectSid'] },
    });
    if (search?.method !== 'search') throw new Error('no search');
    expect(search.options.attributes).toContain('displayName');
    expect(search.options.attributes).toContain(COMPUTED_UAC);
  });

  test('returns invalid_credentials for a wrong password', async () => {
    const { ad } = setup();
    expect(await ad.authenticate('jdoe', 'wrong')).toEqual({
      ok: false,
      reason: 'invalid_credentials',
      message: 'The username or password is incorrect.',
    });
  });

  test('returns invalid_credentials for an unknown user, without trying a login', async () => {
    const { server, ad } = setup({ entries: [] });
    expect(await ad.authenticate('nobody', 'whatever')).toMatchObject({
      ok: false,
      reason: 'invalid_credentials',
    });
    const binds = server.calls.filter((call) => call.method === 'bind');
    expect(binds).toHaveLength(1); // the service account only
  });

  test.each([
    ['775', 'account_locked'],
    ['533', 'account_disabled'],
    ['532', 'password_expired'],
    ['773', 'password_must_change'],
    ['701', 'account_expired'],
  ])('reports AD code %s as %s', async (code, reason) => {
    const { ad } = setup({
      userBind: () => {
        throw new LoginRejectedError(
          `80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data ${code}, v4563`,
        );
      },
    });
    const result = await ad.authenticate('jdoe', 'johnPassword');
    expect(result).toMatchObject({ ok: false, reason });
    if (!result.ok) expect(result.message.length).toBeGreaterThan(0);
  });

  test.each([
    ['', 'johnPassword'],
    ['   ', 'johnPassword'],
    ['jdoe', ''],
    ['CORP\\', 'johnPassword'],
  ])(
    'fails %p / %p without contacting the server',
    async (username, password) => {
      const { server, ad } = setup();
      expect(await ad.authenticate(username, password)).toMatchObject({
        ok: false,
        reason: 'invalid_credentials',
      });
      expect(server.configs).toEqual([]);
    },
  );

  test('throws invalid_input when called with non-strings', async () => {
    const { ad } = setup();
    const error = await ad
      .authenticate(undefined as unknown as string, 'x')
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ActiveDirectoryError);
    expect((error as ActiveDirectoryError).code).toBe('invalid_input');
  });

  test('throws when the username matches more than one account, without trying a login', async () => {
    const { server, ad } = setup({
      entries: [john, { ...john, dn: 'CN=John Doe,OU=Other,DC=corp,DC=com' }],
    });
    const error = await ad
      .authenticate('jdoe', 'johnPassword')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ActiveDirectoryError);
    expect((error as ActiveDirectoryError).code).toBe('operation_failed');
    expect((error as ActiveDirectoryError).message).toContain('2 accounts');
    const binds = server.calls.filter((call) => call.method === 'bind');
    expect(binds).toHaveLength(1);
    expect(server.calls.at(-1)).toEqual({ method: 'close' });
  });

  test('throws service_bind_failed when the service account is rejected', async () => {
    const server = fakeServer({
      bind() {
        throw new LoginRejectedError('data 52e, v4563');
      },
    });
    const ad = createActiveDirectoryWith(
      {
        url: 'ldaps://dc1.corp.example.com',
        baseDN: 'DC=corp,DC=example,DC=com',
        ...SERVICE,
      },
      server.open,
    );
    const error = await ad
      .authenticate('jdoe', 'johnPassword')
      .catch((e: unknown) => e);
    expect((error as ActiveDirectoryError).code).toBe('service_bind_failed');
  });

  test('passes server errors through and still closes the connection', async () => {
    const down = new ActiveDirectoryError('timeout', 'slow');
    const { server, ad } = setup({
      userBind: () => {
        throw down;
      },
    });
    await expect(ad.authenticate('jdoe', 'johnPassword')).rejects.toBe(down);
    expect(server.calls.at(-1)).toEqual({ method: 'close' });
  });
});
