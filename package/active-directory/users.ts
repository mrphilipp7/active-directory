import type { LdapEntry } from './connection.js';
import type { AttributeValue, User } from './types.js';
import {
  accountFlags,
  accountState,
  formatGuid,
  formatSid,
  parseFileTime,
  parseGeneralizedTime,
} from './values.js';

/**
 * Attributes returned for a user unless the config sets `attributes.user`.
 * The original `activedirectory` package's defaults, plus `objectGUID` and
 * `objectSid`, which give every user a stable ID.
 */
export const DEFAULT_USER_ATTRIBUTES = [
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
];

/**
 * Requested alongside every user lookup to fill in `locked` and
 * `passwordExpired`. Consumed by `toUser`, not returned as-is.
 */
export const COMPUTED_UAC = 'msDS-User-Account-Control-Computed';

/** Attributes always requested as bytes, so they can be formatted. */
export const BINARY_ATTRIBUTES = ['objectGUID', 'objectSid'];

/** Attribute names are matched case-insensitively, as LDAP does. */
const GENERALIZED_TIME = new Set(['whencreated', 'whenchanged']);
const FILETIME = new Set([
  'accountexpires',
  'badpasswordtime',
  'lastlogoff',
  'lastlogon',
  'lastlogontimestamp',
  'lockouttime',
  'pwdlastset',
]);
const INTEGER = new Set([
  'useraccountcontrol',
  'badpwdcount',
  'logoncount',
  'primarygroupid',
  'samaccounttype',
]);
/** Always arrays, even with a single value. */
const MULTI_VALUED = new Set([
  'memberof',
  'member',
  'objectclass',
  'proxyaddresses',
  'serviceprincipalname',
  'othertelephone',
  'othermobile',
  'otherhomephone',
  'othermailbox',
  'url',
]);

/** The attributes to request for users: the configured list or the defaults. */
export function userAttributesToRequest(configured?: string[]): string[] {
  return [...(configured ?? DEFAULT_USER_ATTRIBUTES), COMPUTED_UAC];
}

/**
 * Turns a directory entry into a flat `User`: dates become `Date`, IDs become
 * strings, known multi-valued attributes are always arrays, and the
 * `userAccountControl` bits become readable flags.
 */
export function toUser(entry: LdapEntry): User {
  const user: Record<string, AttributeValue> = { dn: entry.dn };
  let userAccountControl: number | undefined;
  let computed: number | undefined;

  for (const [name, values] of Object.entries(entry.attributes)) {
    const key = name.toLowerCase();
    const first = values[0];
    if (first === undefined) continue;

    if (key === COMPUTED_UAC.toLowerCase()) {
      computed = toInteger(first);
    } else if (GENERALIZED_TIME.has(key)) {
      setIfDefined(user, name, parseGeneralizedTime(first));
    } else if (FILETIME.has(key)) {
      setIfDefined(user, name, parseFileTime(first));
    } else if (INTEGER.has(key)) {
      const number = toInteger(first);
      setIfDefined(user, name, number);
      if (key === 'useraccountcontrol') userAccountControl = number;
    } else if (MULTI_VALUED.has(key)) {
      user[name] = values;
    } else {
      user[name] = values.length === 1 ? first : values;
    }
  }

  for (const [name, values] of Object.entries(entry.binary)) {
    const key = name.toLowerCase();
    const first = values[0];
    if (first === undefined) continue;

    if (key === 'objectguid') {
      setIfDefined(user, name, formatGuid(first));
    } else if (key === 'objectsid') {
      setIfDefined(user, name, formatSid(first));
    } else {
      user[name] = values.length === 1 ? first : values;
    }
  }

  if (userAccountControl !== undefined) {
    Object.assign(user, accountFlags(userAccountControl));
  }
  if (computed !== undefined) {
    Object.assign(user, accountState(computed));
  }

  return user as User;
}

function toInteger(value: string): number | undefined {
  const number = Number(value);
  return Number.isInteger(number) ? number : undefined;
}

function setIfDefined(
  target: Record<string, AttributeValue>,
  name: string,
  value: AttributeValue | undefined,
): void {
  if (value !== undefined) target[name] = value;
}
