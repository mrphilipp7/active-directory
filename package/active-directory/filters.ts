/**
 * Escapes a value for use inside an LDAP search filter (RFC 4515), so user
 * input cannot change the meaning of the filter.
 *
 * @example
 * `(sAMAccountName=${escapeFilter(input)})`
 * escapeFilter('*)(uid=*') // '\\2a\\29\\28uid=\\2a'
 */
export function escapeFilter(value: string): string {
  return value.replace(/[\\*()\0]/g, (char) => {
    return `\\${char.charCodeAt(0).toString(16).padStart(2, '0')}`;
  });
}

/**
 * Escapes a value for use as one attribute value inside a distinguished name
 * (RFC 4514), such as the `John Doe` in `CN=John Doe,OU=Users,DC=corp,DC=com`.
 *
 * @example
 * `CN=${escapeDN('Smith, John')},OU=Users,DC=corp,DC=com`
 * escapeDN('Smith, John') // 'Smith\\, John'
 */
export function escapeDN(value: string): string {
  let escaped = value.replace(/[\\,+"<>;=\0]/g, (char) =>
    char === '\0' ? '\\00' : `\\${char}`,
  );
  // Trailing space first, so a lone ' ' is escaped once, not twice.
  if (escaped.endsWith(' ')) {
    escaped = `${escaped.slice(0, -1)}\\ `;
  }
  if (escaped.startsWith(' ') || escaped.startsWith('#')) {
    escaped = `\\${escaped}`;
  }
  return escaped;
}

/** Matches user accounts, excluding computers and groups. Same as the original `activedirectory` package. */
export const USER_FILTER =
  '(&(|(objectClass=user)(objectClass=person))(!(objectClass=computer))(!(objectClass=group)))';

/** Matches groups, excluding users, people and computers. Same as the original `activedirectory` package. */
export const GROUP_FILTER =
  '(&(objectClass=group)(!(objectClass=computer))(!(objectClass=user))(!(objectClass=person)))';

/** AD's LDAP_MATCHING_RULE_IN_CHAIN: follows nested group membership on the server. */
const IN_CHAIN = '1.2.840.113556.1.4.1941';

/**
 * A filter that matches entries whose `attribute` (`member` or `memberOf`)
 * contains `dn` directly or through nested groups.
 */
export function inChain(attribute: 'member' | 'memberOf', dn: string): string {
  return `(${attribute}:${IN_CHAIN}:=${escapeFilter(dn)})`;
}
