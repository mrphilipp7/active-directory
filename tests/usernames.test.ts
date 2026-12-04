import { describe, expect, test } from 'bun:test';

import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import {
  formatDomainUser,
  parseUsername,
  usernameFilter,
} from '../package/active-directory/usernames.js';

describe('parseUsername', () => {
  test('recognizes a sAMAccountName', () => {
    expect(parseUsername('jdoe')).toEqual({
      form: 'sAMAccountName',
      sAMAccountName: 'jdoe',
    });
  });

  test('recognizes a user principal name', () => {
    expect(parseUsername('jdoe@corp.example.com')).toEqual({
      form: 'upn',
      userPrincipalName: 'jdoe@corp.example.com',
    });
  });

  test('recognizes a down-level logon name', () => {
    expect(parseUsername('CORP\\jdoe')).toEqual({
      form: 'down-level',
      domain: 'CORP',
      sAMAccountName: 'jdoe',
    });
  });

  test('recognizes a distinguished name, even one containing @ or \\', () => {
    const dn = 'CN=Doe\\, John (jdoe@corp.com),OU=Users,DC=corp,DC=com';
    expect(parseUsername(dn)).toEqual({ form: 'dn', dn });
  });

  test('trims surrounding whitespace', () => {
    expect(parseUsername('  jdoe  ')).toEqual({
      form: 'sAMAccountName',
      sAMAccountName: 'jdoe',
    });
  });

  test.each(['', '   ', '\\jdoe', 'CORP\\', 'CORP\\a\\b'])(
    'rejects %p with invalid_input',
    (input) => {
      const attempt = () => parseUsername(input);
      expect(attempt).toThrow(ActiveDirectoryError);
      try {
        attempt();
      } catch (error) {
        expect((error as ActiveDirectoryError).code).toBe('invalid_input');
      }
    },
  );
});

describe('usernameFilter', () => {
  test('builds a filter for each form', () => {
    expect(usernameFilter(parseUsername('jdoe'))).toBe('(sAMAccountName=jdoe)');
    expect(usernameFilter(parseUsername('CORP\\jdoe'))).toBe(
      '(sAMAccountName=jdoe)',
    );
    expect(usernameFilter(parseUsername('jdoe@corp.com'))).toBe(
      '(userPrincipalName=jdoe@corp.com)',
    );
    expect(usernameFilter(parseUsername('CN=John,DC=corp,DC=com'))).toBe(
      '(distinguishedName=CN=John,DC=corp,DC=com)',
    );
  });

  test('escapes the value', () => {
    expect(usernameFilter(parseUsername('*)(cn=*'))).toBe(
      '(sAMAccountName=\\2a\\29\\28cn=\\2a)',
    );
    expect(usernameFilter(parseUsername('CN=Doe\\, John,DC=corp,DC=com'))).toBe(
      '(distinguishedName=CN=Doe\\5c, John,DC=corp,DC=com)',
    );
  });
});

describe('formatDomainUser', () => {
  test('adds the domain prefix', () => {
    expect(formatDomainUser('jdoe', 'CORP')).toBe('CORP\\jdoe');
  });

  test('leaves a name that already has a domain unchanged', () => {
    expect(formatDomainUser('OTHER\\jdoe', 'CORP')).toBe('OTHER\\jdoe');
  });
});
