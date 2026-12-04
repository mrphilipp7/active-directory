import { describe, expect, test } from 'bun:test';

import { parseLoginFailure } from '../package/active-directory/ad-errors.js';

/** The text AD sends with a rejected login, with a given data code. */
const adMessage = (code: string) =>
  `80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data ${code}, v4563`;

describe('parseLoginFailure', () => {
  test.each([
    ['52e', 'invalid_credentials'],
    ['525', 'invalid_credentials'],
    ['530', 'invalid_logon_hours'],
    ['531', 'invalid_workstation'],
    ['532', 'password_expired'],
    ['533', 'account_disabled'],
    ['701', 'account_expired'],
    ['773', 'password_must_change'],
    ['775', 'account_locked'],
  ])('maps data %s to %s', (code, reason) => {
    expect(parseLoginFailure(adMessage(code)).reason).toBe(reason as never);
  });

  test('reads the code regardless of case', () => {
    expect(parseLoginFailure(adMessage('52E')).reason).toBe(
      'invalid_credentials',
    );
  });

  test('includes a readable message', () => {
    expect(parseLoginFailure(adMessage('775')).message).toBe(
      'The account is locked out after too many failed login attempts.',
    );
  });

  test('falls back to invalid_credentials without a known code', () => {
    expect(parseLoginFailure('Invalid Credentials').reason).toBe(
      'invalid_credentials',
    );
    expect(parseLoginFailure(adMessage('999')).reason).toBe(
      'invalid_credentials',
    );
    expect(parseLoginFailure('').reason).toBe('invalid_credentials');
  });
});
