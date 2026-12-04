import { describe, expect, test } from 'bun:test';

import {
  escapeDN,
  escapeFilter,
  GROUP_FILTER,
  USER_FILTER,
} from '../package/active-directory/filters.js';

describe('escapeFilter', () => {
  test('leaves ordinary values unchanged', () => {
    expect(escapeFilter('john.doe')).toBe('john.doe');
    expect(escapeFilter('Jöhn Dœ')).toBe('Jöhn Dœ');
  });

  test('escapes the characters that have meaning in a filter', () => {
    expect(escapeFilter('*')).toBe('\\2a');
    expect(escapeFilter('(')).toBe('\\28');
    expect(escapeFilter(')')).toBe('\\29');
    expect(escapeFilter('\\')).toBe('\\5c');
    expect(escapeFilter('\0')).toBe('\\00');
  });

  test('neutralizes an injection attempt', () => {
    const input = '*)(objectClass=*';
    const filter = `(sAMAccountName=${escapeFilter(input)})`;
    expect(filter).toBe('(sAMAccountName=\\2a\\29\\28objectClass=\\2a)');
    // Only the outer parentheses remain unescaped.
    expect(filter.replace(/\\[0-9a-f]{2}/g, '')).toBe(
      '(sAMAccountName=objectClass=)',
    );
  });

  test('escapes a backslash before anything else', () => {
    expect(escapeFilter('a\\2a')).toBe('a\\5c2a');
  });
});

describe('escapeDN', () => {
  test('leaves ordinary values unchanged', () => {
    expect(escapeDN('John Doe')).toBe('John Doe');
  });

  test('escapes the special characters', () => {
    expect(escapeDN('Smith, John')).toBe('Smith\\, John');
    expect(escapeDN('a+b"c<d>e;f=g\\h')).toBe('a\\+b\\"c\\<d\\>e\\;f\\=g\\\\h');
    expect(escapeDN('a\0b')).toBe('a\\00b');
  });

  test('escapes a leading # or space and a trailing space', () => {
    expect(escapeDN('#admins')).toBe('\\#admins');
    expect(escapeDN(' padded ')).toBe('\\ padded\\ ');
  });

  test('escapes a lone space exactly once', () => {
    expect(escapeDN(' ')).toBe('\\ ');
    expect(escapeDN('  ')).toBe('\\ \\ ');
  });

  test('escapes a space after a literal backslash', () => {
    expect(escapeDN('a\\ ')).toBe('a\\\\\\ ');
  });
});

describe('default filters', () => {
  test('match the original activedirectory package', () => {
    expect(USER_FILTER).toBe(
      '(&(|(objectClass=user)(objectClass=person))(!(objectClass=computer))(!(objectClass=group)))',
    );
    expect(GROUP_FILTER).toBe(
      '(&(objectClass=group)(!(objectClass=computer))(!(objectClass=user))(!(objectClass=person)))',
    );
  });
});
