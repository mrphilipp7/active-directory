/**
 * What went wrong, as a stable string you can branch on.
 *
 * - `invalid_input`: an argument or config value is missing or malformed.
 * - `unreachable`: the server could not be reached (DNS, refused, reset).
 * - `timeout`: connecting or an operation took longer than `timeout`.
 * - `tls_failed`: the TLS handshake failed, usually an untrusted certificate.
 * - `service_bind_failed`: the service account in the config could not log in.
 * - `operation_failed`: the server rejected an operation for another reason.
 */
export type ActiveDirectoryErrorCode =
  | 'invalid_input'
  | 'unreachable'
  | 'timeout'
  | 'tls_failed'
  | 'service_bind_failed'
  | 'operation_failed';

/**
 * The one error class this package throws. Check `code` to tell failures apart;
 * the original error, when there is one, is on `cause`.
 *
 * A wrong password in `authenticate` is not an error: it returns a result.
 * This class is for problems with the setup, the network or the server.
 *
 * @example
 * try {
 *   await ad.testConnection();
 * } catch (error) {
 *   if (error instanceof ActiveDirectoryError && error.code === 'unreachable') {
 *     // retry later
 *   }
 * }
 */
export class ActiveDirectoryError extends Error {
  override readonly name = 'ActiveDirectoryError';
  readonly code: ActiveDirectoryErrorCode;

  constructor(
    code: ActiveDirectoryErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.code = code;
  }
}
