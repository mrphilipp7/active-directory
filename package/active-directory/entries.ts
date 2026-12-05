import type { LdapEntry } from './connection.js';
import type { AttributeValue } from './types.js';
import {
  formatGuid,
  formatSid,
  parseFileTime,
  parseGeneralizedTime,
} from './values.js';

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
  'msds-user-account-control-computed',
  'badpwdcount',
  'logoncount',
  'primarygroupid',
  'samaccounttype',
  'grouptype',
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

/**
 * Turns a directory entry into a flat object with readable values: dates
 * become `Date`, IDs become strings, numbers become numbers, and known
 * multi-valued attributes are always arrays. Attribute names are kept as the
 * server returned them.
 */
export function convertEntry(entry: LdapEntry): Record<string, AttributeValue> {
  const converted: Record<string, AttributeValue> = { dn: entry.dn };

  for (const [name, values] of Object.entries(entry.attributes)) {
    const key = name.toLowerCase();
    const first = values[0];
    if (first === undefined) continue;

    if (GENERALIZED_TIME.has(key)) {
      setIfDefined(converted, name, parseGeneralizedTime(first));
    } else if (FILETIME.has(key)) {
      setIfDefined(converted, name, parseFileTime(first));
    } else if (INTEGER.has(key)) {
      setIfDefined(converted, name, toInteger(first));
    } else if (MULTI_VALUED.has(key)) {
      converted[name] = values;
    } else {
      converted[name] = values.length === 1 ? first : values;
    }
  }

  for (const [name, values] of Object.entries(entry.binary)) {
    const key = name.toLowerCase();
    const first = values[0];
    if (first === undefined) continue;

    if (key === 'objectguid') {
      setIfDefined(converted, name, formatGuid(first));
    } else if (key === 'objectsid') {
      setIfDefined(converted, name, formatSid(first));
    } else {
      converted[name] = values.length === 1 ? first : values;
    }
  }

  return converted;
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
