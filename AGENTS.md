# AGENTS.md

Instructions for coding agents working on this repository. For how to *use* the package, see [README.md](./README.md) and [llms.txt](./llms.txt).

## What this is

`@mrphilipp7/active-directory`: a TypeScript Active Directory client over LDAP, the successor to the `activedirectory` npm package. Every function of that package has a replacement here, documented in [MIGRATING.md](./MIGRATING.md).

## Commands

Bun is the package manager and test runner. `bun.lock` is the only lockfile.

| Command             | Does                                               |
| ------------------- | -------------------------------------------------- |
| `bun install`       | Install dependencies                               |
| `bun test`          | Run the tests                                      |
| `bun run typecheck` | Type-check the package and the tests               |
| `bun run lint`      | Biome: lint, format and import order               |
| `bun run lint:fix`  | Apply Biome's fixes                                |
| `bun run build`     | Compile to `dist/` with `tsc`                      |

Before finishing a change, run `bun run lint:fix`, then `bun run typecheck`, `bun run lint` and `bun test`. All must pass.

## Layout

```
package/active-directory/   source
  index.ts                  public exports (the package's entry point)
  types.ts                  public types and the ActiveDirectory interface, with JSDoc
  create-active-directory.ts  the factory, config validation, wiring
  context.ts                shared per-client state; opens, logs in, closes
  connection.ts             the ONLY module that imports ldapts
  authenticate.ts users.ts groups.ts membership.ts find.ts root-dse.ts   one file per feature
  entries.ts values.ts      attribute value conversion (dates, GUID/SID, flags)
  ranges.ts                 range retrieval for attributes past 1,500 values
  filters.ts usernames.ts options.ts ad-errors.ts errors.ts   helpers
tests/                      bun tests, one file per module; fake-connection.ts fakes the server
assets/                     logo
documentation/ .github/ .husky/   reserved, empty for now
```

## Rules

- **Factory functions, not classes.** The only class in the public API is `ActiveDirectoryError`.
- **ldapts stays in `connection.ts`.** Everything else uses the `Connection` interface and `LdapEntry`. A Biome rule enforces this; don't disable it.
- **Relative imports end in `.js`** (`./users.js`), as `nodenext` requires for ESM output.
- **No new runtime dependencies.** ldapts is the only one; validation is written by hand.
- **Strict TypeScript.** `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are on: guard indexed access, and spread optional properties (`...(x ? { x } : {})`) rather than assigning `undefined`.
- **Validate before connecting.** Bad arguments throw `ActiveDirectoryError('invalid_input', ...)` before any connection is opened, with a message that names the argument and says what is expected.
- **Errors say what to fix.** New error messages name the setting or argument at fault.
- **Escape every value put into a filter or DN** with `escapeFilter` / `escapeDN`.
- **Public API changes** go in `types.ts` with JSDoc and an `@example`, are exported from `index.ts`, and are reflected in README.md, llms.txt and, if they affect migration, MIGRATING.md. `llms-full.txt` is README.md followed by MIGRATING.md: regenerate it after editing either.
- **Tests** go in the same change as the code, run against `fakeServer()` from `tests/fake-connection.ts`, and need no LDAP server or Docker. Test that invalid input fails without connecting (`server.configs` stays empty).
- **Markdown is not formatted by Biome.** Keep the existing style by hand.

## Git

- Branch from `dev-main` and open pull requests into `dev-main`. `main` is only updated for releases.
- Keep each change to the task at hand; don't fix unrelated things in the same branch.
- Publishing to npm is done by the maintainer.
