import { ActiveDirectoryError } from './errors.js';
import type { FindOptions, LookupOptions } from './types.js';

function invalid(message: string): ActiveDirectoryError {
  return new ActiveDirectoryError('invalid_input', message);
}

/** Throws `invalid_input` unless `value` is a string. */
export function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string') {
    throw invalid(`${name} must be a string.`);
  }
  return value;
}

/** Checks the options shared by every lookup. */
export function validateLookupOptions(options: LookupOptions): void {
  if (typeof options !== 'object' || options === null) {
    throw invalid('options must be an object.');
  }
  const { baseDN, attributes } = options;
  if (
    baseDN !== undefined &&
    (typeof baseDN !== 'string' || baseDN.trim() === '')
  ) {
    throw invalid('options.baseDN must be a non-empty string.');
  }
  if (
    attributes !== undefined &&
    (!Array.isArray(attributes) ||
      !attributes.every((name) => typeof name === 'string'))
  ) {
    throw invalid('options.attributes must be an array of attribute names.');
  }
}

/** Checks the options for searches that can return many entries. */
export function validateFindOptions(options: FindOptions): void {
  validateLookupOptions(options);
  const { sizeLimit } = options;
  if (
    sizeLimit !== undefined &&
    (typeof sizeLimit !== 'number' ||
      !Number.isInteger(sizeLimit) ||
      sizeLimit <= 0)
  ) {
    throw invalid('options.sizeLimit must be a positive whole number.');
  }
}

/**
 * Normalizes a caller's LDAP filter: adds the outer parentheses if missing
 * (so `cn=*George*` works, as in the original package) and rejects
 * unbalanced parentheses with a clear message.
 */
export function normalizeFilter(filter: string): string {
  const trimmed = filter.trim();
  if (trimmed === '') {
    throw invalid('The filter is empty.');
  }
  const wrapped = trimmed.startsWith('(') ? trimmed : `(${trimmed})`;

  let depth = 0;
  for (let index = 0; index < wrapped.length; index++) {
    const char = wrapped[index];
    if (char === '\\') {
      index++; // skip the escaped character
    } else if (char === '(') {
      depth++;
    } else if (char === ')') {
      depth--;
      if (depth < 0) break;
    }
  }
  if (depth !== 0) {
    throw invalid(
      `The filter "${filter}" has unbalanced parentheses. To match a literal parenthesis, escape the value with escapeFilter().`,
    );
  }
  return wrapped;
}

/** Checks `includeMembership`, accepted by the user lookups. */
export function validateIncludeMembership(options: {
  includeMembership?: unknown;
}): void {
  const { includeMembership } = options;
  if (
    includeMembership !== undefined &&
    typeof includeMembership !== 'boolean'
  ) {
    throw invalid('options.includeMembership must be true or false.');
  }
}

/** Throws `invalid_input` unless `name` is a non-blank string. Returns it trimmed. */
export function requireName(value: unknown, name: string): string {
  const trimmed = requireString(value, name).trim();
  if (trimmed === '') {
    throw invalid(`${name} is empty.`);
  }
  return trimmed;
}

/** Throws `invalid_input` unless `url` is an ldap:// or ldaps:// url. */
export function validateUrl(url: unknown, name: string): void {
  if (typeof url !== 'string' || !/^ldaps?:\/\/[^/]+/i.test(url)) {
    throw invalid(
      `${name} must be an ldap:// or ldaps:// url, e.g. "ldaps://dc1.corp.example.com".`,
    );
  }
}

/** Throws `invalid_input` unless `timeout` is absent or a positive number. */
export function validateTimeout(timeout: unknown, name: string): void {
  if (
    timeout !== undefined &&
    (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout <= 0)
  ) {
    throw invalid(`${name} must be a positive number of milliseconds.`);
  }
}
