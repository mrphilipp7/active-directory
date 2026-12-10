import { describe, expect, test } from 'bun:test';
import {
  ConfidentialityRequiredError,
  InsufficientAccessError,
  InvalidCredentialsError,
} from 'ldapts';

import {
  type Connection,
  LoginRejectedError,
  limitEntries,
  openConnection,
  serverText,
  toActiveDirectoryError,
  toLdapEntry,
  withConnection,
} from '../package/active-directory/connection.js';
import { ActiveDirectoryError } from '../package/active-directory/errors.js';

const URL = 'ldaps://dc1.corp.example.com';

/** An Error carrying a Node-style `code`, like socket and TLS errors. */
const nodeError = (code: string, message = code) =>
  Object.assign(new Error(message), { code });

describe('toLdapEntry', () => {
  test('turns every value into an array of strings', () => {
    expect(
      toLdapEntry({
        dn: 'CN=John,DC=corp,DC=com',
        cn: 'John',
        memberOf: ['CN=A,DC=corp,DC=com', 'CN=B,DC=corp,DC=com'],
      }),
    ).toEqual({
      dn: 'CN=John,DC=corp,DC=com',
      attributes: {
        cn: ['John'],
        memberOf: ['CN=A,DC=corp,DC=com', 'CN=B,DC=corp,DC=com'],
      },
      binary: {},
    });
  });

  test('puts bytes in `binary` as plain Uint8Arrays', () => {
    const entry = toLdapEntry({
      dn: 'CN=John,DC=corp,DC=com',
      objectGUID: Buffer.from([1, 2, 3]),
      objectSid: [Buffer.from([4, 5])],
    });
    expect(entry.attributes).toEqual({});
    expect(entry.binary.objectGUID).toEqual([new Uint8Array([1, 2, 3])]);
    expect(entry.binary.objectSid).toEqual([new Uint8Array([4, 5])]);
    expect(Buffer.isBuffer(entry.binary.objectGUID?.[0])).toBe(false);
  });
});

describe('toActiveDirectoryError', () => {
  test.each(['ECONNREFUSED', 'ENOTFOUND', 'EHOSTUNREACH', 'ECONNRESET'])(
    'reports %s as unreachable',
    (code) => {
      const error = toActiveDirectoryError(nodeError(code), URL);
      expect(error.code).toBe('unreachable');
      expect(error.message).toContain(URL);
      expect(error.message).toContain(code);
    },
  );

  test('reports connect and operation timeouts as timeout', () => {
    expect(
      toActiveDirectoryError(new Error('Connection timeout'), URL).code,
    ).toBe('timeout');
    expect(
      toActiveDirectoryError(
        new Error('SearchRequest: Operation timed out'),
        URL,
      ).code,
    ).toBe('timeout');
    expect(toActiveDirectoryError(nodeError('ETIMEDOUT'), URL).code).toBe(
      'timeout',
    );
  });

  test('reports certificate problems as tls_failed, with a hint', () => {
    const error = toActiveDirectoryError(
      nodeError('SELF_SIGNED_CERT_IN_CHAIN'),
      URL,
    );
    expect(error.code).toBe('tls_failed');
    expect(error.message).toContain('tlsOptions.ca');
    expect(
      toActiveDirectoryError(nodeError('ERR_TLS_CERT_ALTNAME_INVALID'), URL)
        .code,
    ).toBe('tls_failed');
  });

  test('reports other LDAP results as operation_failed with the result code', () => {
    const error = toActiveDirectoryError(
      new InsufficientAccessError('no access'),
      URL,
    );
    expect(error.code).toBe('operation_failed');
    expect(error.message).toContain('LDAP result 50');
  });

  test('suggests ldaps:// when the server requires encryption', () => {
    const error = toActiveDirectoryError(
      new ConfidentialityRequiredError(),
      URL,
    );
    expect(error.message).toContain('ldaps://');
  });

  test("drops the ' Code: 0x..' suffix ldapts adds to the server's text", () => {
    // Samba's text for a password login over plain ldap://.
    const ldaptsError = new ConfidentialityRequiredError(
      'BindSimple: Transport encryption required.',
    );
    expect(ldaptsError.message).toContain('Code: 0x');
    const error = toActiveDirectoryError(ldaptsError, URL);
    expect(error.message).toContain(
      'BindSimple: Transport encryption required.',
    );
    expect(error.message).not.toContain('Code: 0x');
  });

  test('keeps the original error as the cause', () => {
    const original = nodeError('ECONNREFUSED');
    expect(toActiveDirectoryError(original, URL).cause).toBe(original);
  });

  test('passes an ActiveDirectoryError through unchanged', () => {
    const error = new ActiveDirectoryError('invalid_input', 'bad');
    expect(toActiveDirectoryError(error, URL)).toBe(error);
  });

  test('wraps anything else as operation_failed', () => {
    expect(toActiveDirectoryError('boom', URL).code).toBe('operation_failed');
  });
});

describe('withConnection', () => {
  const tracked = () => {
    const events: string[] = [];
    const connection: Connection = {
      bind: async () => {},
      search: async () => [],
      close: async () => {
        events.push('close');
      },
    };
    return { events, open: () => connection };
  };

  test('returns the result and closes the connection', async () => {
    const { events, open } = tracked();
    const result = await withConnection(
      open,
      { url: URL, timeout: 1000 },
      async () => 42,
    );
    expect(result).toBe(42);
    expect(events).toEqual(['close']);
  });

  test('closes the connection when the work throws', async () => {
    const { events, open } = tracked();
    const failing = withConnection(
      open,
      { url: URL, timeout: 1000 },
      async () => {
        throw new Error('work failed');
      },
    );
    await expect(failing).rejects.toThrow('work failed');
    expect(events).toEqual(['close']);
  });
});

describe('openConnection', () => {
  test('reports a refused connection as unreachable', async () => {
    // Port 1 on localhost has nothing listening, so the connection is refused.
    const connection = openConnection({
      url: 'ldap://127.0.0.1:1',
      timeout: 2000,
    });
    const error = await connection
      .bind('CN=svc,DC=corp,DC=com', 'secret')
      .catch((caught: unknown) => caught);
    await connection.close();
    expect(error).toBeInstanceOf(ActiveDirectoryError);
    expect((error as ActiveDirectoryError).code).toBe('unreachable');
  });

  test('close never throws, even on a connection that never opened', async () => {
    const connection = openConnection({
      url: 'ldap://127.0.0.1:1',
      timeout: 2000,
    });
    await expect(connection.close()).resolves.toBeUndefined();
  });
});

describe('serverText', () => {
  test('strips what ldapts appends and the NUL that AD sends', () => {
    const adText =
      '80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data 775, v4563';
    const ldaptsError = new InvalidCredentialsError(`${adText}\0`);
    expect(ldaptsError.message).toContain('Code: 0x31');
    expect(serverText(ldaptsError.message)).toBe(adText);
  });

  test('leaves plain text unchanged', () => {
    expect(serverText('Invalid Credentials')).toBe('Invalid Credentials');
  });
});

describe('LoginRejectedError', () => {
  test('keeps the server message for reason parsing', () => {
    const cause = new InvalidCredentialsError('data 775, v4563');
    const error = new LoginRejectedError(serverText(cause.message), { cause });
    expect(error.serverMessage).toBe('data 775, v4563');
    expect(error.cause).toBe(cause);
  });
});

describe('limitEntries', () => {
  test('cuts the list to sizeLimit, even if the server sent more', () => {
    expect(limitEntries([1, 2, 3, 4, 5, 6], 5)).toEqual([1, 2, 3, 4, 5]);
  });

  test('returns the list unchanged within the limit or without one', () => {
    const entries = [1, 2, 3];
    expect(limitEntries(entries, 5)).toBe(entries);
    expect(limitEntries(entries, undefined)).toBe(entries);
  });
});
