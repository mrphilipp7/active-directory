/**
 * The only module that talks to ldapts. Everything else in the package uses
 * the `Connection` interface and the plain types below, so ldapts can be
 * replaced by changing this file alone. A Biome rule blocks ldapts imports
 * anywhere else.
 */
import type { ConnectionOptions as TlsOptions } from 'node:tls';
import {
  Client,
  Control,
  InvalidCredentialsError,
  ResultCodeError,
} from 'ldapts';

import { ActiveDirectoryError } from './errors.js';

/** One directory entry, with every attribute value as an array. */
export interface LdapEntry {
  dn: string;
  /** Text attribute values, keyed by attribute name. */
  attributes: Record<string, string[]>;
  /** Binary attribute values (e.g. objectGUID, objectSid), keyed by attribute name. */
  binary: Record<string, Uint8Array[]>;
}

export interface SearchOptions {
  filter: string;
  /** Default `sub`: the base entry and everything below it. */
  scope?: 'base' | 'one' | 'sub';
  /** Attributes to return. Default: all. */
  attributes?: string[];
  /** Attributes to return as bytes instead of text. */
  binaryAttributes?: string[];
  /** Maximum entries to return. Default: no limit. */
  sizeLimit?: number;
  /** Include deleted objects (AD's "show deleted" control). Default: false. */
  showDeleted?: boolean;
}

export interface Connection {
  /** Logs in. Throws `LoginRejectedError` if the server refuses the credentials. */
  bind(dn: string, password: string): Promise<void>;
  /** Searches below `baseDN`, paging past the server's per-request result limit. */
  search(baseDN: string, options: SearchOptions): Promise<LdapEntry[]>;
  /** Closes the connection. Never throws. */
  close(): Promise<void>;
}

export interface ConnectionConfig {
  url: string;
  /** Milliseconds allowed for connecting and for each operation. */
  timeout: number;
  tlsOptions?: TlsOptions;
}

export type OpenConnection = (config: ConnectionConfig) => Connection;

/**
 * Thrown by `bind` when the server refuses the credentials. `serverMessage` is
 * the server's own text, which for AD carries the reason code.
 */
export class LoginRejectedError extends Error {
  override readonly name = 'LoginRejectedError';
  readonly serverMessage: string;

  constructor(serverMessage: string, options?: { cause?: unknown }) {
    super(`Login rejected: ${serverMessage}`, options);
    this.serverMessage = serverMessage;
  }
}

/**
 * The server's own text from an ldapts error: drops the " Code: 0x31" that
 * ldapts appends and the trailing NUL that AD sends.
 */
export function serverText(message: string): string {
  return message
    .replace(/\s*Code: 0x[0-9a-f]+$/i, '')
    .replace(/\0+$/, '')
    .trim();
}

/** AD returns at most 1,000 entries per page by default. */
const PAGE_SIZE = 1000;

/** AD's LDAP_SERVER_SHOW_DELETED_OID control. */
const SHOW_DELETED = '1.2.840.113556.1.4.417';

/** Opens a connection backed by ldapts. The socket connects on first use. */
export const openConnection: OpenConnection = (config) => {
  const client = new Client({
    url: config.url,
    timeout: config.timeout,
    connectTimeout: config.timeout,
    ...(config.tlsOptions ? { tlsOptions: config.tlsOptions } : {}),
  });

  return {
    async bind(dn, password) {
      try {
        await client.bind(dn, password);
      } catch (error) {
        if (error instanceof InvalidCredentialsError) {
          throw new LoginRejectedError(serverText(error.message), {
            cause: error,
          });
        }
        throw toActiveDirectoryError(error, config.url);
      }
    },

    async search(baseDN, options) {
      try {
        const { searchEntries } = await client.search(
          baseDN,
          {
            filter: options.filter,
            scope: options.scope ?? 'sub',
            paged: { pageSize: PAGE_SIZE },
            ...(options.attributes ? { attributes: options.attributes } : {}),
            ...(options.binaryAttributes
              ? { explicitBufferAttributes: options.binaryAttributes }
              : {}),
            ...(options.sizeLimit ? { sizeLimit: options.sizeLimit } : {}),
          },
          // Critical, so a server without the control fails loudly instead
          // of quietly returning no deleted objects.
          options.showDeleted
            ? [new Control(SHOW_DELETED, { critical: true })]
            : undefined,
        );
        return limitEntries(searchEntries, options.sizeLimit).map(toLdapEntry);
      } catch (error) {
        throw toActiveDirectoryError(error, config.url);
      }
    },

    async close() {
      try {
        await client.unbind();
      } catch {
        // The connection is being discarded; a failed unbind changes nothing.
      }
    },
  };
};

/**
 * At most `sizeLimit` entries. The limit is also sent to the server, but
 * servers don't all honor it (Samba ignores it, and paging can bypass it), so
 * it is enforced here too.
 */
export function limitEntries<T>(entries: T[], sizeLimit?: number): T[] {
  return sizeLimit && entries.length > sizeLimit
    ? entries.slice(0, sizeLimit)
    : entries;
}

/** Opens a connection, runs `use`, and always closes the connection afterwards. */
export async function withConnection<T>(
  open: OpenConnection,
  config: ConnectionConfig,
  use: (connection: Connection) => Promise<T>,
): Promise<T> {
  const connection = open(config);
  try {
    return await use(connection);
  } finally {
    await connection.close();
  }
}

type RawEntry = { dn: string } & Record<string, unknown>;

/** Converts an ldapts entry: every value becomes an array, and bytes are split from text. */
export function toLdapEntry(raw: RawEntry): LdapEntry {
  const entry: LdapEntry = { dn: raw.dn, attributes: {}, binary: {} };
  for (const [name, value] of Object.entries(raw)) {
    if (name === 'dn') continue;
    const values = Array.isArray(value) ? value : [value];
    if (values.some((item) => item instanceof Uint8Array)) {
      entry.binary[name] = values
        .filter((item): item is Uint8Array => item instanceof Uint8Array)
        .map((item) => new Uint8Array(item));
    } else {
      entry.attributes[name] = values.map(String);
    }
  }
  return entry;
}

const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
]);

const TLS_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/** Translates anything ldapts or the socket throws into an `ActiveDirectoryError`. */
export function toActiveDirectoryError(
  error: unknown,
  url: string,
): ActiveDirectoryError {
  if (error instanceof ActiveDirectoryError) return error;

  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);

  if (typeof code === 'string' && UNREACHABLE_CODES.has(code)) {
    return new ActiveDirectoryError(
      'unreachable',
      `Could not reach ${url} (${code}). Check the url, the port and that the server is running.`,
      { cause: error },
    );
  }

  if (
    message === 'Connection timeout' ||
    message.endsWith('Operation timed out') ||
    code === 'ETIMEDOUT'
  ) {
    return new ActiveDirectoryError(
      'timeout',
      `${url} did not respond in time. Increase \`timeout\` or check the network.`,
      { cause: error },
    );
  }

  if (
    typeof code === 'string' &&
    (TLS_CODES.has(code) || code.startsWith('ERR_TLS_'))
  ) {
    return new ActiveDirectoryError(
      'tls_failed',
      `TLS connection to ${url} failed (${code}). If the server uses an internal certificate authority, pass its certificate in \`tlsOptions.ca\`.`,
      { cause: error },
    );
  }

  if (error instanceof ResultCodeError) {
    const hint =
      error.code === 8 || error.code === 13
        ? ' The server requires an encrypted connection: use an ldaps:// url.'
        : '';
    return new ActiveDirectoryError(
      'operation_failed',
      `The server rejected the request (LDAP result ${error.code}): ${serverText(error.message)}${hint}`,
      { cause: error },
    );
  }

  return new ActiveDirectoryError('operation_failed', message, {
    cause: error,
  });
}
