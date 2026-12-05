import type { Connection, LdapEntry } from './connection.js';

/** `member;range=0-1499`: the name, and the last index returned (`*` = no more). */
const RANGED = /^([^;]+);range=\d+-(\d+|\*)$/i;

/**
 * AD returns at most 1,500 values of a multi-valued attribute per request
 * (e.g. `member` of a large group), under a name like `member;range=0-1499`.
 * This fetches the remaining values and returns the entry with each such
 * attribute complete, under its plain name.
 */
export async function completeRanges(
  connection: Connection,
  entry: LdapEntry,
): Promise<LdapEntry> {
  if (!Object.keys(entry.attributes).some((name) => RANGED.test(name))) {
    return entry;
  }

  const attributes: Record<string, string[]> = {};
  for (const [name, values] of Object.entries(entry.attributes)) {
    const match = RANGED.exec(name);
    if (!match) {
      attributes[name] = [...(attributes[name] ?? []), ...values];
      continue;
    }
    const [, base = name, last = '*'] = match;
    const rest = await fetchRemaining(connection, entry.dn, base, last);
    attributes[base] = [...(attributes[base] ?? []), ...values, ...rest];
  }
  return { ...entry, attributes };
}

/** Requests `base;range=<last+1>-*` until the server says there are no more. */
async function fetchRemaining(
  connection: Connection,
  dn: string,
  base: string,
  last: string,
): Promise<string[]> {
  const values: string[] = [];
  let end = last;
  while (end !== '*') {
    const start = Number(end) + 1;
    const [next] = await connection.search(dn, {
      filter: '(objectClass=*)',
      scope: 'base',
      attributes: [`${base};range=${start}-*`],
    });
    const found = Object.entries(next?.attributes ?? {}).find(
      ([name]) => RANGED.exec(name)?.[1]?.toLowerCase() === base.toLowerCase(),
    );
    if (!found) break;

    const [name, more] = found;
    const nextEnd = RANGED.exec(name)?.[2] ?? '*';
    values.push(...more);
    // A server that stops advancing would otherwise loop forever.
    if (nextEnd !== '*' && Number(nextEnd) < start) break;
    end = nextEnd;
  }
  return values;
}
