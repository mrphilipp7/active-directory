import { describe, expect, test } from 'bun:test';

import { LoginRejectedError } from '../package/active-directory/connection.js';
import { createActiveDirectoryWith } from '../package/active-directory/create-active-directory.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import type { ActiveDirectoryConfig } from '../package/active-directory/types.js';
import { fakeServer } from './fake-connection.js';

const config: ActiveDirectoryConfig = {
  url: 'ldaps://dc1.corp.example.com',
  baseDN: 'DC=corp,DC=example,DC=com',
  username: 'svc-app@corp.example.com',
  password: 'service-secret',
};

/** Runs `attempt` and returns the ActiveDirectoryError it throws. */
function caught(attempt: () => unknown): ActiveDirectoryError {
  try {
    attempt();
  } catch (error) {
    expect(error).toBeInstanceOf(ActiveDirectoryError);
    return error as ActiveDirectoryError;
  }
  throw new Error('Expected an ActiveDirectoryError, but nothing was thrown.');
}

describe('config validation', () => {
  const create = (overrides: Record<string, unknown>) => () =>
    createActiveDirectoryWith(
      { ...config, ...overrides } as ActiveDirectoryConfig,
      fakeServer().open,
    );

  test('accepts a complete config', () => {
    expect(create({})).not.toThrow();
  });

  test.each([
    ['url', undefined],
    ['url', 'dc1.corp.example.com'],
    ['url', 'http://dc1.corp.example.com'],
    ['url', 'ldap://'],
    ['baseDN', ''],
    ['username', '  '],
    ['password', ''],
    ['password', undefined],
    ['timeout', 0],
    ['timeout', -5],
    ['timeout', Number.NaN],
    ['timeout', '1000'],
    ['attributes', { user: 'mail' }],
    ['attributes', { group: [1] }],
  ])('rejects %s = %p with invalid_input', (field, value) => {
    const error = caught(create({ [field]: value }));
    expect(error.code).toBe('invalid_input');
    expect(error.message).toContain(`config.${field}`);
  });

  test('rejects a config that is not an object', () => {
    const error = caught(() =>
      createActiveDirectoryWith(
        null as unknown as ActiveDirectoryConfig,
        fakeServer().open,
      ),
    );
    expect(error.code).toBe('invalid_input');
  });

  test('accepts ldap:// as well as ldaps://', () => {
    expect(create({ url: 'ldap://dc1.corp.example.com:389' })).not.toThrow();
  });

  test('does not connect until a method is called', () => {
    const server = fakeServer();
    createActiveDirectoryWith(config, server.open);
    expect(server.configs).toEqual([]);
  });
});

describe('testConnection', () => {
  test('logs in as the service account and closes the connection', async () => {
    const server = fakeServer();
    const ad = createActiveDirectoryWith(config, server.open);

    await expect(ad.testConnection()).resolves.toBeUndefined();
    expect(server.calls).toEqual([
      {
        method: 'bind',
        dn: 'svc-app@corp.example.com',
        password: 'service-secret',
      },
      { method: 'close' },
    ]);
  });

  test('connects with the url, timeout and tlsOptions from the config', async () => {
    const server = fakeServer();
    const ca = '-----BEGIN CERTIFICATE-----';
    const ad = createActiveDirectoryWith(
      { ...config, timeout: 2500, tlsOptions: { ca } },
      server.open,
    );
    await ad.testConnection();
    expect(server.configs).toEqual([
      { url: config.url, timeout: 2500, tlsOptions: { ca } },
    ]);
  });

  test('defaults the timeout to 10 seconds', async () => {
    const server = fakeServer();
    await createActiveDirectoryWith(config, server.open).testConnection();
    expect(server.configs[0]?.timeout).toBe(10_000);
  });

  test('reports a rejected service account as service_bind_failed', async () => {
    const server = fakeServer({
      bind: () => {
        throw new LoginRejectedError('data 52e, v4563');
      },
    });
    const ad = createActiveDirectoryWith(config, server.open);

    const error = await ad.testConnection().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ActiveDirectoryError);
    expect((error as ActiveDirectoryError).code).toBe('service_bind_failed');
    expect((error as ActiveDirectoryError).message).toContain(
      'svc-app@corp.example.com',
    );
    expect(server.calls.at(-1)).toEqual({ method: 'close' });
  });

  test('passes connection errors through unchanged', async () => {
    const unreachable = new ActiveDirectoryError('unreachable', 'down');
    const server = fakeServer({
      bind: () => {
        throw unreachable;
      },
    });
    const ad = createActiveDirectoryWith(config, server.open);

    await expect(ad.testConnection()).rejects.toBe(unreachable);
    expect(server.calls.at(-1)).toEqual({ method: 'close' });
  });

  test('uses its own copy of the config', async () => {
    const server = fakeServer();
    const mutable = { ...config };
    const ad = createActiveDirectoryWith(mutable, server.open);
    mutable.password = 'changed';
    mutable.url = 'ldaps://elsewhere';

    await ad.testConnection();
    expect(server.calls[0]).toMatchObject({ password: 'service-secret' });
    expect(server.configs[0]?.url).toBe(config.url);
  });
});

describe('the client object', () => {
  test('does not expose the service account password', () => {
    const ad = createActiveDirectoryWith(config, fakeServer().open);
    expect(JSON.stringify(ad)).not.toContain('service-secret');
    expect(Object.values(ad)).not.toContain('service-secret');
  });
});
