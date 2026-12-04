import { describe, expect, test } from 'bun:test';

import { ActiveDirectoryError } from '../package/active-directory/errors.js';
import {
  normalizeFilter,
  requireString,
  validateFindOptions,
  validateLookupOptions,
} from '../package/active-directory/options.js';

/** The `code` of the ActiveDirectoryError `attempt` throws. */
function codeOf(attempt: () => unknown): string {
  try {
    attempt();
  } catch (error) {
    expect(error).toBeInstanceOf(ActiveDirectoryError);
    return (error as ActiveDirectoryError).code;
  }
  throw new Error('Expected an ActiveDirectoryError, but nothing was thrown.');
}

describe('normalizeFilter', () => {
  test('adds missing outer parentheses, like the original package', () => {
    expect(normalizeFilter('cn=*George*')).toBe('(cn=*George*)');
  });

  test('keeps a filter that already has them', () => {
    expect(normalizeFilter('(&(cn=a*)(mail=*))')).toBe('(&(cn=a*)(mail=*))');
  });

  test('trims surrounding whitespace', () => {
    expect(normalizeFilter('  (cn=a)  ')).toBe('(cn=a)');
  });

  test('allows escaped parentheses in values', () => {
    expect(normalizeFilter('(cn=a\\28b\\29)')).toBe('(cn=a\\28b\\29)');
  });

  test.each(['', '   ', '(cn=a', 'cn=a)', '(cn=a))(', '(&(cn=a)'])(
    'rejects %p with invalid_input',
    (filter) => {
      expect(codeOf(() => normalizeFilter(filter))).toBe('invalid_input');
    },
  );
});

describe('validateLookupOptions', () => {
  test('accepts empty and valid options', () => {
    expect(() => validateLookupOptions({})).not.toThrow();
    expect(() =>
      validateLookupOptions({
        baseDN: 'OU=Users,DC=corp',
        attributes: ['mail'],
      }),
    ).not.toThrow();
  });

  test.each([
    null,
    { baseDN: '' },
    { baseDN: 5 },
    { attributes: 'mail' },
    { attributes: [1] },
  ])('rejects %p', (options) => {
    expect(codeOf(() => validateLookupOptions(options as never))).toBe(
      'invalid_input',
    );
  });
});

describe('validateFindOptions', () => {
  test('accepts a positive whole sizeLimit', () => {
    expect(() => validateFindOptions({ sizeLimit: 25 })).not.toThrow();
  });

  test.each([0, -1, 1.5, '10'])('rejects sizeLimit %p', (sizeLimit) => {
    expect(codeOf(() => validateFindOptions({ sizeLimit } as never))).toBe(
      'invalid_input',
    );
  });
});

describe('requireString', () => {
  test('returns strings and names the argument otherwise', () => {
    expect(requireString('jdoe', 'username')).toBe('jdoe');
    expect(() => requireString(42, 'username')).toThrow(
      'username must be a string.',
    );
  });
});
