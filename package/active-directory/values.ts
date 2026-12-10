/**
 * Converts raw Active Directory attribute values into readable ones:
 * dates into `Date`, binary IDs into strings, bit fields into booleans.
 */

/**
 * Parses an LDAP GeneralizedTime such as `20250714093012.0Z` (used by
 * `whenCreated` and `whenChanged`). Returns `undefined` if it isn't one.
 */
export function parseGeneralizedTime(value: string): Date | undefined {
  const match =
    /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:[.,](\d+))?Z$/.exec(value);
  if (!match) return undefined;
  const [, year, month, day, hour, minute, second, fraction] = match;
  const ms = fraction ? Math.round(Number(`0.${fraction}`) * 1000) : 0;
  return new Date(
    Date.UTC(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      ms,
    ),
  );
}

/** 100-nanosecond intervals between 1601-01-01 and 1970-01-01. */
const FILETIME_UNIX_EPOCH = 116_444_736_000_000_000n;
/** AD's "never" value for accountExpires. */
const FILETIME_NEVER = 9_223_372_036_854_775_807n;

/**
 * Parses a Windows FILETIME: a count of 100-nanosecond intervals since
 * 1601, as used by `pwdLastSet`, `lastLogonTimestamp`, `lockoutTime` and
 * `accountExpires`. Returns `undefined` for 0 and for AD's "never" value,
 * and for anything that isn't a whole number.
 */
export function parseFileTime(value: string): Date | undefined {
  if (!/^-?\d+$/.test(value)) return undefined;
  const ticks = BigInt(value);
  if (ticks <= 0n || ticks >= FILETIME_NEVER) return undefined;
  return new Date(Number((ticks - FILETIME_UNIX_EPOCH) / 10_000n));
}

const hex = (byte: number) => byte.toString(16).padStart(2, '0');

/**
 * Formats a 16-byte `objectGUID` as `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`,
 * the form Windows tools show. AD stores the first three groups little-endian.
 */
export function formatGuid(bytes: Uint8Array): string | undefined {
  if (bytes.length !== 16) return undefined;
  /** The bytes at these positions, as hex, in this order. */
  const at = (...positions: number[]) =>
    positions.map((position) => hex(bytes[position] ?? 0)).join('');
  return [
    at(3, 2, 1, 0),
    at(5, 4),
    at(7, 6),
    at(8, 9),
    at(10, 11, 12, 13, 14, 15),
  ].join('-');
}

/** Formats a binary `objectSid` as `S-1-5-21-…`. */
export function formatSid(bytes: Uint8Array): string | undefined {
  if (bytes.length < 8) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const revision = view.getUint8(0);
  const count = view.getUint8(1);
  if (bytes.length !== 8 + count * 4) return undefined;

  // The identifier authority is a 48-bit big-endian number.
  const authority = view.getUint16(2) * 2 ** 32 + view.getUint32(4);
  const subAuthorities: number[] = [];
  for (let index = 0; index < count; index++) {
    subAuthorities.push(view.getUint32(8 + index * 4, true));
  }
  return ['S', revision, authority, ...subAuthorities].join('-');
}

/** `userAccountControl` bits, from Microsoft's documentation. */
const UAC = {
  ACCOUNTDISABLE: 0x2,
  PASSWD_NOTREQD: 0x20,
  DONT_EXPIRE_PASSWORD: 0x1_0000,
  SMARTCARD_REQUIRED: 0x4_0000,
} as const;

/** `msDS-User-Account-Control-Computed` bits: the live account state. */
const UAC_COMPUTED = {
  LOCKOUT: 0x10,
  PASSWORD_EXPIRED: 0x80_0000,
} as const;

export interface AccountFlags {
  disabled: boolean;
  passwordNotRequired: boolean;
  passwordNeverExpires: boolean;
  smartcardRequired: boolean;
}

/** Reads the readable flags out of `userAccountControl`. */
export function accountFlags(userAccountControl: number): AccountFlags {
  const has = (bit: number) => (userAccountControl & bit) !== 0;
  return {
    disabled: has(UAC.ACCOUNTDISABLE),
    passwordNotRequired: has(UAC.PASSWD_NOTREQD),
    passwordNeverExpires: has(UAC.DONT_EXPIRE_PASSWORD),
    smartcardRequired: has(UAC.SMARTCARD_REQUIRED),
  };
}

export interface AccountState {
  locked: boolean;
  passwordExpired: boolean;
}

/**
 * Reads the live account state out of `msDS-User-Account-Control-Computed`.
 * Unlike `lockoutTime`, this clears itself when a lockout runs out.
 */
export function accountState(computed: number): AccountState {
  return {
    locked: (computed & UAC_COMPUTED.LOCKOUT) !== 0,
    passwordExpired: (computed & UAC_COMPUTED.PASSWORD_EXPIRED) !== 0,
  };
}
