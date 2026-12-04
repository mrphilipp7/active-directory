/**
 * Why Active Directory refused a user's login.
 *
 * AD hides the reason in a hex "data" code inside its error text, for example
 * `80090308: LdapErr: DSID-0C09044E, comment: AcceptSecurityContext error, data 775, v4563`.
 */
export type LoginFailureReason =
  | 'invalid_credentials'
  | 'account_locked'
  | 'account_disabled'
  | 'account_expired'
  | 'password_expired'
  | 'password_must_change'
  | 'invalid_logon_hours'
  | 'invalid_workstation';

export interface LoginFailure {
  reason: LoginFailureReason;
  message: string;
}

const FAILURES: Record<string, LoginFailure> = {
  // 525 means "no such user". It is reported as invalid_credentials, like 52e,
  // so the result does not reveal which usernames exist.
  '525': {
    reason: 'invalid_credentials',
    message: 'The username or password is incorrect.',
  },
  '52e': {
    reason: 'invalid_credentials',
    message: 'The username or password is incorrect.',
  },
  '530': {
    reason: 'invalid_logon_hours',
    message: 'The account is not allowed to log in at this time of day.',
  },
  '531': {
    reason: 'invalid_workstation',
    message: 'The account is not allowed to log in from this computer.',
  },
  '532': {
    reason: 'password_expired',
    message: 'The password has expired.',
  },
  '533': {
    reason: 'account_disabled',
    message: 'The account is disabled.',
  },
  '701': {
    reason: 'account_expired',
    message: 'The account has expired.',
  },
  '773': {
    reason: 'password_must_change',
    message: 'The password must be changed before the next login.',
  },
  '775': {
    reason: 'account_locked',
    message: 'The account is locked out after too many failed login attempts.',
  },
};

const DATA_CODE = /\bdata ([0-9a-f]+)\b/i;

/**
 * Turns the server's message from a rejected login into a reason.
 * Messages without a known AD data code, such as those from other LDAP servers,
 * are reported as `invalid_credentials`.
 */
export function parseLoginFailure(serverMessage: string): LoginFailure {
  const code = DATA_CODE.exec(serverMessage)?.[1]?.toLowerCase();
  return (
    (code !== undefined ? FAILURES[code] : undefined) ?? {
      reason: 'invalid_credentials',
      message: 'The username or password is incorrect.',
    }
  );
}
