import { ActiveDirectoryError } from './errors.js';
import { escapeFilter } from './filters.js';

/** A username, sorted by the form it was written in. */
export type ParsedUsername =
  | { form: 'dn'; dn: string }
  | { form: 'upn'; userPrincipalName: string }
  | { form: 'down-level'; domain: string; sAMAccountName: string }
  | { form: 'sAMAccountName'; sAMAccountName: string };

const DN_PATTERN = /^[a-z][a-z0-9-]*=[^,]+,/i;

/** Whether a name is written as a distinguished name, e.g. `CN=Sales,DC=corp,DC=com`. */
export function isDistinguishedName(name: string): boolean {
  return DN_PATTERN.test(name);
}

/**
 * Works out which form a username was written in:
 * - `CN=John Doe,OU=Users,DC=corp,DC=com` → distinguished name
 * - `jdoe@corp.com` → user principal name
 * - `CORP\jdoe` → down-level logon name
 * - `jdoe` → sAMAccountName
 *
 * Throws `invalid_input` for an empty username or a malformed `DOMAIN\user`.
 */
export function parseUsername(input: string): ParsedUsername {
  const username = input.trim();
  if (username === '') {
    throw new ActiveDirectoryError('invalid_input', 'Username is empty.');
  }

  // Checked first: a DN's values may themselves contain '@' or '\'.
  if (isDistinguishedName(username)) {
    return { form: 'dn', dn: username };
  }

  const slash = username.indexOf('\\');
  if (slash !== -1) {
    const domain = username.slice(0, slash);
    const sAMAccountName = username.slice(slash + 1);
    if (
      domain === '' ||
      sAMAccountName === '' ||
      sAMAccountName.includes('\\')
    ) {
      throw new ActiveDirectoryError(
        'invalid_input',
        `"${input}" is not a valid DOMAIN\\username.`,
      );
    }
    return { form: 'down-level', domain, sAMAccountName };
  }

  if (username.includes('@')) {
    return { form: 'upn', userPrincipalName: username };
  }

  return { form: 'sAMAccountName', sAMAccountName: username };
}

/**
 * The search filter that finds the account a username refers to. Values are
 * escaped. A down-level name matches on its sAMAccountName; the domain part is
 * not checked, since one directory serves one domain.
 */
export function usernameFilter(username: ParsedUsername): string {
  switch (username.form) {
    case 'dn':
      return `(distinguishedName=${escapeFilter(username.dn)})`;
    case 'upn':
      return `(userPrincipalName=${escapeFilter(username.userPrincipalName)})`;
    case 'down-level':
    case 'sAMAccountName':
      return `(sAMAccountName=${escapeFilter(username.sAMAccountName)})`;
  }
}

/**
 * Prefixes a username with a domain, giving the `DOMAIN\username` form.
 * A username that already has a domain prefix is returned unchanged.
 *
 * @example
 * formatDomainUser('jdoe', 'CORP')      // 'CORP\\jdoe'
 * formatDomainUser('CORP\\jdoe', 'CORP') // 'CORP\\jdoe'
 */
export function formatDomainUser(username: string, domain: string): string {
  if (username.includes('\\')) return username;
  return `${domain}\\${username}`;
}
