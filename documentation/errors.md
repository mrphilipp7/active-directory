# Errors

Methods throw an `ActiveDirectoryError` when they can't do their job. It has a `code` to branch on and a `message` that says what to fix:

```ts
import { ActiveDirectoryError } from '@mrphilipp7/active-directory';

try {
  const user = await ad.findUser(username);
} catch (error) {
  if (error instanceof ActiveDirectoryError) {
    console.error(error.code, error.message);
  }
  throw error;
}
```

A refused login is not an error: [`authenticate`](/authentication) returns `{ ok: false, reason }` for that. Neither is "not found": lookups return `undefined`, `false` or `[]`.

## Codes

| `code`                | Meaning                                                           | Usual fix                                                                 |
| --------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `invalid_input`       | A bad config, argument, option or filter. Thrown before connecting. | Fix the call; the message names the argument.                              |
| `unreachable`         | The server can't be reached.                                       | Check the host name, port and firewall, and that the server is up.         |
| `timeout`             | The server didn't answer within `timeout`.                         | Check the network, or raise `timeout`.                                     |
| `tls_failed`          | The secure connection failed, e.g. an untrusted certificate.       | Pass your certificate authority in `tlsOptions.ca`.                        |
| `service_bind_failed` | The service account in the config couldn't log in.                 | Check `username` and `password`; the message includes the server's reason. |
| `operation_failed`    | The server refused a request, or a name matched several entries.   | Read the message; for ambiguous names, use a UPN or distinguished name.    |

`error.cause` holds the underlying error when there is one.

## Retrying

`unreachable` and `timeout` are usually temporary. The rest need a change to the config or the call, so retrying won't help:

```ts
const temporary = new Set(['unreachable', 'timeout']);

function isTemporary(error: unknown): boolean {
  return error instanceof ActiveDirectoryError && temporary.has(error.code);
}
```

## Checking the setup

`testConnection` connects and logs in with the service account, and throws one of the errors above if that fails. Call it at startup to find config problems early:

```ts
await ad.testConnection();
```
