import { describe, expect, test } from 'bun:test';

import type {
  Connection,
  LdapEntry,
  SearchOptions,
} from '../package/active-directory/connection.js';
import { completeRanges } from '../package/active-directory/ranges.js';

const DN = 'CN=Big,OU=Groups,DC=corp,DC=com';

const members = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `CN=U${from + i},DC=corp`);

/** A connection that answers range requests from `pages`, keyed by the requested attribute. */
function rangeServer(pages: Record<string, LdapEntry['attributes']>) {
  const requests: { baseDN: string; options: SearchOptions }[] = [];
  const connection: Connection = {
    async bind() {},
    async search(baseDN, options) {
      requests.push({ baseDN, options });
      const attributes = pages[options.attributes?.[0] ?? ''];
      return attributes ? [{ dn: DN, attributes, binary: {} }] : [];
    },
    async close() {},
  };
  return { connection, requests };
}

const entry = (attributes: LdapEntry['attributes']): LdapEntry => ({
  dn: DN,
  attributes,
  binary: {},
});

describe('completeRanges', () => {
  test('returns an entry without ranged attributes unchanged, without searching', async () => {
    const { connection, requests } = rangeServer({});
    const plain = entry({ cn: ['Big'], member: members(0, 2) });
    expect(await completeRanges(connection, plain)).toBe(plain);
    expect(requests).toEqual([]);
  });

  test('fetches the remaining ranges and merges them under the plain name', async () => {
    const { connection, requests } = rangeServer({
      'member;range=1500-*': { 'member;range=1500-2999': members(1500, 2999) },
      'member;range=3000-*': { 'member;range=3000-*': members(3000, 3199) },
    });
    const complete = await completeRanges(
      connection,
      entry({ cn: ['Big'], 'member;range=0-1499': members(0, 1499) }),
    );

    expect(complete.attributes.cn).toEqual(['Big']);
    expect(complete.attributes.member).toEqual(members(0, 3199));
    expect('member;range=0-1499' in complete.attributes).toBe(false);
    expect(requests).toEqual([
      {
        baseDN: DN,
        options: {
          filter: '(objectClass=*)',
          scope: 'base',
          attributes: ['member;range=1500-*'],
        },
      },
      {
        baseDN: DN,
        options: {
          filter: '(objectClass=*)',
          scope: 'base',
          attributes: ['member;range=3000-*'],
        },
      },
    ]);
  });

  test('needs no more requests when the first range is already the last', async () => {
    const { connection, requests } = rangeServer({});
    const complete = await completeRanges(
      connection,
      entry({ 'member;range=0-*': members(0, 9) }),
    );
    expect(complete.attributes.member).toEqual(members(0, 9));
    expect(requests).toEqual([]);
  });

  test('stops when the server returns no further range', async () => {
    const { connection, requests } = rangeServer({});
    const complete = await completeRanges(
      connection,
      entry({ 'member;range=0-1499': members(0, 1499) }),
    );
    expect(complete.attributes.member).toHaveLength(1500);
    expect(requests).toHaveLength(1);
  });

  test('stops when the server does not advance', async () => {
    const { connection, requests } = rangeServer({
      'member;range=1500-*': { 'member;range=0-1499': members(0, 1) },
    });
    await completeRanges(
      connection,
      entry({ 'member;range=0-1499': members(0, 1499) }),
    );
    expect(requests).toHaveLength(1);
  });

  test('matches the attribute name case-insensitively', async () => {
    const { connection } = rangeServer({
      'Member;range=2-*': { 'member;range=2-*': ['CN=C,DC=corp'] },
    });
    const complete = await completeRanges(
      connection,
      entry({ 'Member;range=0-1': ['CN=A,DC=corp', 'CN=B,DC=corp'] }),
    );
    expect(complete.attributes.Member).toEqual([
      'CN=A,DC=corp',
      'CN=B,DC=corp',
      'CN=C,DC=corp',
    ]);
  });
});
