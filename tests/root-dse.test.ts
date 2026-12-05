import { describe, expect, test } from 'bun:test';

import type { LdapEntry } from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import { getRootDSEWith } from '../package/active-directory/root-dse.js';
import { fakeServer } from './fake-connection.js';

const ROOT_DSE: LdapEntry = {
  dn: '',
  attributes: {
    defaultNamingContext: ['DC=corp,DC=example,DC=com'],
    dnsHostName: ['dc1.corp.example.com'],
    namingContexts: ['DC=corp,DC=example,DC=com'],
    supportedLDAPVersion: ['3', '2'],
    currentTime: ['20251204120000.0Z'],
    domainFunctionality: ['7'],
    isSynchronized: ['TRUE'],
    isGlobalCatalogReady: ['FALSE'],
  },
  binary: {},
};

const EXPECTED = {
  defaultNamingContext: 'DC=corp,DC=example,DC=com',
  dnsHostName: 'dc1.corp.example.com',
  namingContexts: ['DC=corp,DC=example,DC=com'],
  supportedLDAPVersion: ['3', '2'],
  currentTime: new Date('2025-12-04T12:00:00Z'),
  domainFunctionality: 7,
  isSynchronized: true,
  isGlobalCatalogReady: false,
};

const server = (entries: LdapEntry[] = [ROOT_DSE]) =>
  fakeServer({ search: () => entries });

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

describe('getRootDSE (standalone)', () => {
  test('reads the root DSE without logging in, with readable values', async () => {
    const fake = server();
    const rootDSE = await getRootDSEWith(
      'ldaps://dc1.corp.example.com',
      {},
      fake.open,
    );
    expect(rootDSE).toEqual(EXPECTED);
    expect(fake.calls).toEqual([
      {
        method: 'search',
        baseDN: '',
        options: { filter: '(objectClass=*)', scope: 'base' },
      },
      { method: 'close' },
    ]);
  });

  test('passes attributes, timeout and tlsOptions', async () => {
    const fake = server();
    await getRootDSEWith(
      'ldaps://dc1',
      { attributes: ['dnsHostName'], timeout: 500, tlsOptions: { ca: 'x' } },
      fake.open,
    );
    expect(fake.configs).toEqual([
      { url: 'ldaps://dc1', timeout: 500, tlsOptions: { ca: 'x' } },
    ]);
    expect(fake.calls[0]).toMatchObject({
      options: { attributes: ['dnsHostName'] },
    });
  });

  test('uses a 10 second timeout by default', async () => {
    const fake = server();
    await getRootDSEWith('ldap://dc1', undefined, fake.open);
    expect(fake.configs[0]?.timeout).toBe(10_000);
  });

  test('throws operation_failed when the server returns nothing', async () => {
    const error = await rejection(
      getRootDSEWith('ldaps://dc1', {}, server([]).open),
    );
    expect(error.code).toBe('operation_failed');
  });

  test.each([
    ['https://dc1', {}],
    ['ldaps://dc1', { timeout: 0 }],
    ['ldaps://dc1', { attributes: 'dnsHostName' }],
  ])(
    'throws invalid_input for %p, %p without connecting',
    async (url, options) => {
      const fake = server();
      const error = await rejection(
        getRootDSEWith(url, options as never, fake.open),
      );
      expect(error.code).toBe('invalid_input');
      expect(fake.configs).toEqual([]);
    },
  );
});

describe('ad.getRootDSE', () => {
  test('reads the configured server without logging in', async () => {
    const fake = server();
    const ad = createActiveDirectoryWith(
      {
        url: 'ldaps://dc1.corp.example.com',
        baseDN: 'DC=corp,DC=example,DC=com',
        username: 'svc',
        password: 'pw',
        timeout: 2000,
      },
      fake.open,
    );
    expect(await ad.getRootDSE()).toEqual(EXPECTED);
    expect(fake.calls.map((call) => call.method)).toEqual(['search', 'close']);
    expect(fake.configs).toEqual([
      { url: 'ldaps://dc1.corp.example.com', timeout: 2000 },
    ]);
  });
});
