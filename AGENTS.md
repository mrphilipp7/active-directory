# AGENTS.md

Instructions for coding agents working on this repository. For how to *use* the package, see [README.md](./README.md) and the docs site in `documentation/`.

## What this is

`@mrphilipp7/active-directory`: a TypeScript Active Directory client over LDAP, the successor to the `activedirectory` npm package. Every function of that package has a replacement here, documented in [MIGRATING.md](./MIGRATING.md).

## Commands

Bun is the package manager and test runner. `bun.lock` is the only lockfile.

| Command               | Does                                                                 |
| --------------------- | -------------------------------------------------------------------- |
| `bun install`         | Install dependencies                                                 |
| `bun test`            | Run the tests                                                        |
| `bun run test:live`   | Run every method against a real AD server (settings in `.env`; see `tests/live-ad.ts`) |
| `bun run typecheck`   | Type-check the package and the tests                                 |
| `bun run lint`        | Biome: lint, format and import order                                 |
| `bun run lint:fix`    | Apply Biome's fixes                                                  |
| `bun run build`       | Compile to `dist/` with `tsc`                                        |
| `bun run docs:dev`    | Run the docs site locally                                            |
| `bun run docs:llms`   | Regenerate `documentation/public/llms-full.txt`                      |
| `bun run docs:build`  | Regenerate `llms-full.txt` and build the docs site                   |
| `bun run docs:deploy` | Build the docs site and publish it to GitHub Pages (maintainer only) |

Before finishing a change, run `bun run lint:fix`, then `bun run typecheck`, `bun run lint` and `bun test`. All must pass; the pre-push hook runs them before every push, and CI runs them on every pull request and also fails if `documentation/public/llms-full.txt` is out of date.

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
tests/                      bun tests, one file per module; fake-connection.ts fakes the server;
                            live-ad.ts is the manual check against a real server (not run by bun test)
documentation/              VitePress docs site (mrphilipp7.github.io/active-directory)
  .vitepress/pages.ts       the page list: sidebar order and llms-full.txt order
  .vitepress/llms-full.ts   builds public/llms-full.txt from the pages
  public/                   llms.txt, llms-full.txt (generated), logo.png (dark) and logo-light.png
  .vitepress/theme/         shows the logo banner above the home page title, light or dark to match the theme
  migrating.md              includes ../MIGRATING.md; edit that file, not this one
assets/                     README logos: logo.png (dark) and logo-light.png
.github/workflows/ci.yml    CI: lint, typecheck, tests, build, llms-full.txt check, docs build
.husky/pre-push             runs lint, typecheck and tests before every push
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
- **Public API changes** go in `types.ts` with JSDoc and an `@example`, are exported from `index.ts`, and are documented on the matching page in `documentation/`, in `documentation/public/llms.txt` if they change the rules agents follow, in README.md if they change the overview, and in MIGRATING.md if they affect migration. Then run `bun run docs:llms` to regenerate `llms-full.txt`. A new page goes in `.vitepress/pages.ts`.
- **Tests** go in the same change as the code, run against `fakeServer()` from `tests/fake-connection.ts`, and need no LDAP server or Docker. Test that invalid input fails without connecting (`server.configs` stays empty).
- **Markdown is not formatted by Biome.** Keep the existing style by hand.

## Git

- Branch from `dev-main` and open pull requests into `dev-main`. `main` is only updated for releases.
- Keep each change to the task at hand; don't fix unrelated things in the same branch.
- Publishing to npm is done by the maintainer.
