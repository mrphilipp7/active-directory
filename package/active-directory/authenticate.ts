import { parseLoginFailure } from './ad-errors.js';
import { LoginRejectedError } from './connection.js';
import type { Context } from './context.js';
import { ActiveDirectoryError } from './errors.js';
import { USER_FILTER } from './filters.js';
import type { AuthenticateResult } from './types.js';
import {
  type ParsedUsername,
  parseUsername,
  usernameFilter,
} from './usernames.js';
import { BINARY_ATTRIBUTES, toUser } from './users.js';

const INVALID_CREDENTIALS: AuthenticateResult = {
  ok: false,
  reason: 'invalid_credentials',
  message: 'The username or password is incorrect.',
};

/**
 * Checks a username and password:
 * 1. log in as the service account and look the user up,
 * 2. log in as that user with the given password,
 * 3. on success, return the user found in step 1.
 *
 * Looking the user up first is what lets any username form work, and what
 * makes sure the password is checked against exactly one account.
 */
export async function authenticate(
  context: Context,
  username: string,
  password: string,
): Promise<AuthenticateResult> {
  if (typeof username !== 'string' || typeof password !== 'string') {
    throw new ActiveDirectoryError(
      'invalid_input',
      'authenticate(username, password) expects two strings.',
    );
  }

  // Blank input is a failed login, not a programming error. A blank password
  // must never reach the server: many servers treat it as an anonymous login
  // and report success.
  if (username.trim() === '' || password === '') {
    return INVALID_CREDENTIALS;
  }

  let parsed: ParsedUsername;
  try {
    parsed = parseUsername(username);
  } catch (error) {
    if (
      error instanceof ActiveDirectoryError &&
      error.code === 'invalid_input'
    ) {
      return INVALID_CREDENTIALS;
    }
    throw error;
  }

  return context.run(async (connection) => {
    const entries = await connection.search(context.baseDN, {
      filter: `(&${USER_FILTER}${usernameFilter(parsed)})`,
      attributes: context.userAttributes,
      binaryAttributes: BINARY_ATTRIBUTES,
    });

    const [entry, ...others] = entries;
    if (entry === undefined) return INVALID_CREDENTIALS;
    if (others.length > 0) {
      throw new ActiveDirectoryError(
        'operation_failed',
        `"${username}" matches ${entries.length} accounts. Use a userPrincipalName or distinguished name, which are unique.`,
      );
    }

    try {
      await connection.bind(entry.dn, password);
    } catch (error) {
      if (error instanceof LoginRejectedError) {
        return { ok: false, ...parseLoginFailure(error.serverMessage) };
      }
      throw error;
    }

    return { ok: true, user: toUser(entry) };
  });
}
