import { describe, expect, test } from 'bun:test';

import type { LdapEntry } from '../package/active-directory/connection.js';
import {
  COMPUTED_UAC,
  DEFAULT_USER_ATTRIBUTES,
  toUser,
  userAttributesToRequest,
} from '../package/active-directory/users.js';

const GUID_BYTES = new Uint8Array([
  224, 4, 37, 63, 137, 79, 211, 17, 154, 12, 3, 5, 232, 44, 51, 1,
]);

function entry(
  attributes: Record<string, string[]>,
  binary: Record<string, Uint8Array[]> = {},
): LdapEntry {
  return { dn: 'CN=John Doe,OU=Users,DC=corp,DC=com', attributes, binary };
}

describe('toUser', () => {
  test('puts text attributes directly on the object', () => {
    const user = toUser(
      entry({
        sAMAccountName: ['jdoe'],
        mail: ['jdoe@corp.com'],
        displayName: ['John Doe'],
      }),
    );
    expect(user).toEqual({
      dn: 'CN=John Doe,OU=Users,DC=corp,DC=com',
      sAMAccountName: 'jdoe',
      mail: 'jdoe@corp.com',
      displayName: 'John Doe',
    });
  });

  test('converts dates', () => {
    const user = toUser(
      entry({
        whenCreated: ['20250714093012.0Z'],
        pwdLastSet: ['133650000000000000'],
        accountExpires: ['9223372036854775807'],
        lockoutTime: ['0'],
      }),
    );
    expect(user.whenCreated).toEqual(new Date('2025-07-14T09:30:12Z'));
    expect(user.pwdLastSet).toEqual(new Date('2024-07-09T12:00:00Z'));
    // "Never" and "not set" are left out rather than shown as odd dates.
    expect('accountExpires' in user).toBe(false);
    expect('lockoutTime' in user).toBe(false);
  });

  test('turns userAccountControl into a number plus readable flags', () => {
    const user = toUser(entry({ userAccountControl: ['66050'] }));
    expect(user.userAccountControl).toBe(66050);
    expect(user.disabled).toBe(true);
    expect(user.passwordNeverExpires).toBe(true);
    expect(user.passwordNotRequired).toBe(false);
    expect(user.smartcardRequired).toBe(false);
  });

  test('reads locked and passwordExpired from the computed attribute, without returning it', () => {
    const user = toUser(
      entry({ userAccountControl: ['512'], [COMPUTED_UAC]: ['16'] }),
    );
    expect(user.locked).toBe(true);
    expect(user.passwordExpired).toBe(false);
    expect(COMPUTED_UAC in user).toBe(false);
  });

  test('leaves the flags out when their source attribute is missing', () => {
    const user = toUser(entry({ sAMAccountName: ['jdoe'] }));
    expect('disabled' in user).toBe(false);
    expect('locked' in user).toBe(false);
  });

  test('formats objectGUID and objectSid', () => {
    const user = toUser(
      entry(
        {},
        {
          objectGUID: [GUID_BYTES],
          objectSid: [new Uint8Array([1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0, 0])],
        },
      ),
    );
    expect(user.objectGUID).toBe('3f2504e0-4f89-11d3-9a0c-0305e82c3301');
    expect(user.objectSid).toBe('S-1-5-18');
  });

  test('always returns known multi-valued attributes as arrays', () => {
    const user = toUser(entry({ memberOf: ['CN=Staff,DC=corp,DC=com'] }));
    expect(user.memberOf).toEqual(['CN=Staff,DC=corp,DC=com']);
  });

  test('returns other attributes as a string or an array, by count', () => {
    const user = toUser(
      entry(
        { extensionAttribute1: ['one'], customList: ['a', 'b'] },
        { thumbnailPhoto: [new Uint8Array([1, 2])] },
      ),
    );
    expect(user.extensionAttribute1).toBe('one');
    expect(user.customList).toEqual(['a', 'b']);
    expect(user.thumbnailPhoto).toEqual(new Uint8Array([1, 2]));
  });

  test('matches attribute names case-insensitively, keeping the name as returned', () => {
    const user = toUser(entry({ whencreated: ['20250714093012.0Z'] }));
    expect(user.whencreated).toEqual(new Date('2025-07-14T09:30:12Z'));
  });

  test('skips attributes with no values', () => {
    const user = toUser(entry({ mail: [] }));
    expect('mail' in user).toBe(false);
  });
});

describe('userAttributesToRequest', () => {
  test('uses the defaults plus the computed attribute', () => {
    expect(userAttributesToRequest()).toEqual([
      ...DEFAULT_USER_ATTRIBUTES,
      COMPUTED_UAC,
    ]);
  });

  test('replaces the defaults with a configured list', () => {
    expect(userAttributesToRequest(['mail'])).toEqual(['mail', COMPUTED_UAC]);
  });

  test('defaults match the original package, plus objectGUID and objectSid', () => {
    expect(DEFAULT_USER_ATTRIBUTES).toEqual([
      'distinguishedName',
      'userPrincipalName',
      'sAMAccountName',
      'mail',
      'lockoutTime',
      'whenCreated',
      'pwdLastSet',
      'userAccountControl',
      'employeeID',
      'sn',
      'givenName',
      'initials',
      'cn',
      'displayName',
      'comment',
      'description',
      'objectGUID',
      'objectSid',
    ]);
  });
});
