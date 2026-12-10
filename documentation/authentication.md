# Authentication

## `authenticate(username, password)`

Checks a username and password. Accepts any [username form](/get-started#usernames-and-group-names).

```ts
const result = await ad.authenticate(username, password);

if (result.ok) {
  result.user; // the user who logged in, as returned by findUser
} else {
  result.reason; // why the login failed
  result.message; // a sentence you can log
}
```

A refused login is a **result**, not an error. `authenticate` only throws an [`ActiveDirectoryError`](/errors) when something is wrong with the setup, the network or the server.

```ts
type AuthenticateResult =
  | { ok: true; user: User }
  | { ok: false; reason: LoginFailureReason; message: string };
```

## Failure reasons

AD reports why it refused a login. `reason` is one of:

| `reason`               | Meaning                                                     |
| ---------------------- | ----------------------------------------------------------- |
| `invalid_credentials`  | Wrong password, or no such user                             |
| `account_locked`       | Locked out after too many failed attempts                   |
| `account_disabled`     | The account is disabled                                     |
| `account_expired`      | The account has expired                                     |
| `password_expired`     | The password has expired                                    |
| `password_must_change` | The password must be changed before the next login          |
| `invalid_logon_hours`  | Logins aren't allowed at this time                          |
| `invalid_workstation`  | Logins aren't allowed from this computer                    |

```ts
const result = await ad.authenticate(username, password);

if (!result.ok) {
  switch (result.reason) {
    case 'password_expired':
    case 'password_must_change':
      return redirect('/change-password');
    case 'account_locked':
      return error('Your account is locked. Try again later or call the help desk.');
    default:
      return error('The username or password is incorrect.');
  }
}
```

::: warning Decide what users see
An unknown username gives `invalid_credentials`, the same as a wrong password, so results don't reveal which accounts exist. The other reasons do describe the account, so choose which ones your login page shows. Logging the full `reason` server-side is always safe.
:::

## How it works

1. Log in as the service account and look the user up, using whatever form the username was given in.
2. Log in as that user with the given password.
3. On success, return the user found in step 1.

Looking the user up first is what lets `jdoe` work as well as `jdoe@corp.com`, and makes sure the password is checked against exactly one account. If a username matches more than one account, `authenticate` throws `operation_failed` instead of guessing.

A few more rules:

- An empty username or password gives `invalid_credentials` without contacting the server. An empty password is never sent: many servers treat it as an anonymous login and report success.
- The service account in the config must be valid, even if your app only uses `authenticate`.
- The returned `user` has the configured user attributes, with [readable values](/results).

## Example: an Express login route

```ts
import express from 'express';
import { createActiveDirectory } from '@mrphilipp7/active-directory';

const ad = createActiveDirectory({
  url: process.env.AD_URL!,
  baseDN: process.env.AD_BASE_DN!,
  username: process.env.AD_USERNAME!,
  password: process.env.AD_PASSWORD!,
});

const app = express();
app.use(express.json());

app.post('/login', async (req, res, next) => {
  try {
    const result = await ad.authenticate(req.body.username, req.body.password);
    if (!result.ok) {
      return res.status(401).json({ reason: result.reason });
    }
    const isAdmin = await ad.isUserMemberOf(result.user.dn, 'App Admins');
    res.json({ name: result.user.displayName, isAdmin });
  } catch (error) {
    next(error); // network, TLS or config problem
  }
});
```
