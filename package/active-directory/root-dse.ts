import {
  type Connection,
  type OpenConnection,
  openConnection,
  withConnection,
} from './connection.js';
import type { Context } from './context.js';
import { convertEntry } from './entries.js';
import { ActiveDirectoryError } from './errors.js';
import {
  validateLookupOptions,
  validateTimeout,
  validateUrl,
} from './options.js';
import type { LookupOptions, RootDSE, RootDSEOptions } from './types.js';

const DEFAULT_TIMEOUT = 10_000;

/** Reads the root DSE over an open connection. No login is needed. */
async function readRootDSE(
  connection: Connection,
  attributes: string[] | undefined,
): Promise<RootDSE> {
  const [entry] = await connection.search('', {
    filter: '(objectClass=*)',
    scope: 'base',
    ...(attributes ? { attributes } : {}),
  });
  if (entry === undefined) {
    throw new ActiveDirectoryError(
      'operation_failed',
      'The server did not return its root DSE.',
    );
  }
  // The root DSE's DN is empty, so it is left out.
  const { dn: _, ...rootDSE } = convertEntry(entry);
  return rootDSE as RootDSE;
}

/** `ad.getRootDSE`: the configured server's root DSE. */
export async function getRootDSEFor(
  context: Context,
  options: Pick<LookupOptions, 'attributes'> = {},
): Promise<RootDSE> {
  validateLookupOptions(options);
  return context.runAnonymous((connection) =>
    readRootDSE(connection, options.attributes),
  );
}

/**
 * Reads a server's root entry (root DSE) without logging in: what the server
 * is and what it supports. Useful before there is a config, e.g. to find the
 * domain's `defaultNamingContext` to use as `baseDN`.
 *
 * Throws an `ActiveDirectoryError`: `invalid_input` for a bad url or options,
 * `unreachable`, `timeout` or `tls_failed` if the server can't be reached.
 *
 * @example
 * const { defaultNamingContext } = await getRootDSE('ldaps://dc1.corp.example.com');
 */
export function getRootDSE(
  url: string,
  options?: RootDSEOptions,
): Promise<RootDSE> {
  return getRootDSEWith(url, options, openConnection);
}

/** `getRootDSE` with the connection factory passed in, for tests. */
export async function getRootDSEWith(
  url: string,
  options: RootDSEOptions = {},
  open: OpenConnection,
): Promise<RootDSE> {
  validateUrl(url, 'url');
  validateLookupOptions(options);
  validateTimeout(options.timeout, 'options.timeout');

  return withConnection(
    open,
    {
      url,
      timeout: options.timeout ?? DEFAULT_TIMEOUT,
      ...(options.tlsOptions ? { tlsOptions: options.tlsOptions } : {}),
    },
    (connection) => readRootDSE(connection, options.attributes),
  );
}
