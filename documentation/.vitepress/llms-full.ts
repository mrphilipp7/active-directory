/**
 * Builds documentation/public/llms-full.txt: every documentation page, in
 * sidebar order, in one file for tools that read one file instead of
 * following links. Run by `bun run docs:llms` (and `docs:build`).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sections } from './pages.js';

const docs = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const site = 'https://mrphilipp7.github.io/active-directory';

/** A page's markdown, with VitePress `@include`s inlined and frontmatter removed. */
function page(file: string): string {
  const text = readFileSync(file, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '');
  return text
    .replace(/<!--@include:\s*(.+?)\s*-->/g, (_, path: string) =>
      page(join(dirname(file), path)),
    )
    .trim();
}

const header = `# @mrphilipp7/active-directory

> TypeScript-first Active Directory client for Node.js 22+: authenticate users, find users and groups, and check nested group membership over LDAP. Promise-based successor to the \`activedirectory\` npm package.

This file concatenates every page of the @mrphilipp7/active-directory documentation for tools that read one file instead of following links. See ${site}/llms.txt for the rules and a linked index.`;

const pages = sections
  .flatMap((section) => section.items)
  .map(({ link }) => `# Source: ${link}\n\n${page(join(docs, `${link}.md`))}`);

writeFileSync(
  join(docs, 'public', 'llms-full.txt'),
  `${[header, ...pages].join('\n\n---\n\n')}\n`,
);
