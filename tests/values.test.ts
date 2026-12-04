import { describe, expect, test } from 'bun:test';

import {
  accountFlags,
  accountState,
  formatGuid,
  formatSid,
  parseFileTime,
  parseGeneralizedTime,
} from '../package/active-directory/values.js';

// Expected values below were computed independently with Python's uuid,
// struct and datetime modules.

describe('parseGeneralizedTime', () => {
  test('parses the form AD uses', () => {
    expect(parseGeneralizedTime('20250714093012.0Z')?.toISOString()).toBe(
      '2025-07-14T09:30:12.000Z',
    );
  });

  test('keeps fractional seconds', () => {
    expect(parseGeneralizedTime('20250714093012.25Z')?.toISOString()).toBe(
      '2025-07-14T09:30:12.250Z',
    );
  });

  test('accepts no fraction', () => {
    expect(parseGeneralizedTime('20250714093012Z')?.toISOString()).toBe(
      '2025-07-14T09:30:12.000Z',
    );
  });

  test.each(['', 'yesterday', '20250714', '20250714093012.0'])(
    'returns undefined for %p',
    (value) => {
      expect(parseGeneralizedTime(value)).toBeUndefined();
    },
  );
});

describe('parseFileTime', () => {
  test('converts 100-nanosecond ticks since 1601', () => {
    expect(parseFileTime('133650000000000000')?.toISOString()).toBe(
      '2024-07-09T12:00:00.000Z',
    );
  });

  test('returns undefined for 0 ("not set")', () => {
    expect(parseFileTime('0')).toBeUndefined();
  });

  test('returns undefined for AD\'s "never" value', () => {
    expect(parseFileTime('9223372036854775807')).toBeUndefined();
  });

  test.each(['', '-1', 'abc', '1.5'])('returns undefined for %p', (value) => {
    expect(parseFileTime(value)).toBeUndefined();
  });
});

describe('formatGuid', () => {
  test('formats the bytes the way Windows shows a GUID', () => {
    const bytes = new Uint8Array([
      224, 4, 37, 63, 137, 79, 211, 17, 154, 12, 3, 5, 232, 44, 51, 1,
    ]);
    expect(formatGuid(bytes)).toBe('3f2504e0-4f89-11d3-9a0c-0305e82c3301');
  });

  test('returns undefined for the wrong length', () => {
    expect(formatGuid(new Uint8Array(15))).toBeUndefined();
  });
});

describe('formatSid', () => {
  test('formats a domain SID', () => {
    const bytes = new Uint8Array([
      1, 5, 0, 0, 0, 0, 0, 5, 21, 0, 0, 0, 220, 244, 220, 59, 131, 61, 43, 70,
      130, 139, 166, 40, 0, 2, 0, 0,
    ]);
    expect(formatSid(bytes)).toBe(
      'S-1-5-21-1004336348-1177238915-682003330-512',
    );
  });

  test('formats a well-known SID with one sub-authority', () => {
    // S-1-5-18: Local System
    const bytes = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0, 0]);
    expect(formatSid(bytes)).toBe('S-1-5-18');
  });

  test('reads bytes from an offset into a larger buffer', () => {
    const buffer = new Uint8Array([9, 9, 1, 1, 0, 0, 0, 0, 0, 5, 18, 0, 0, 0]);
    expect(formatSid(buffer.subarray(2))).toBe('S-1-5-18');
  });

  test('returns undefined when the length does not match the count', () => {
    expect(formatSid(new Uint8Array([1, 2, 0, 0, 0, 0, 0, 5]))).toBeUndefined();
    expect(formatSid(new Uint8Array(4))).toBeUndefined();
  });
});

describe('accountFlags', () => {
  test('reads a normal enabled account (512)', () => {
    expect(accountFlags(512)).toEqual({
      disabled: false,
      passwordNotRequired: false,
      passwordNeverExpires: false,
      smartcardRequired: false,
    });
  });

  test('reads a disabled account whose password never expires (66050)', () => {
    expect(accountFlags(66050)).toMatchObject({
      disabled: true,
      passwordNeverExpires: true,
    });
  });

  test('reads the password-not-required and smart-card bits', () => {
    expect(accountFlags(0x20 | 0x40000)).toMatchObject({
      passwordNotRequired: true,
      smartcardRequired: true,
    });
  });
});

describe('accountState', () => {
  test('reads lockout and expired password', () => {
    expect(accountState(0)).toEqual({ locked: false, passwordExpired: false });
    expect(accountState(0x10)).toEqual({
      locked: true,
      passwordExpired: false,
    });
    expect(accountState(0x800000)).toEqual({
      locked: false,
      passwordExpired: true,
    });
  });
});
