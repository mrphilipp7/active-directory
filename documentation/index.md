---
# https://vitepress.dev/reference/default-theme-home-page
layout: home

hero:
  name: '@mrphilipp7/active-directory'
  text: Active Directory for TypeScript
  tagline: Log users in, find users and groups, and check nested group membership over LDAP. A promise-based successor to the activedirectory package.
  actions:
    - theme: brand
      text: Get Started
      link: /get-started
    - theme: alt
      text: Migrating from activedirectory
      link: /migrating
    - theme: alt
      text: View on GitHub
      link: https://github.com/mrphilipp7/active-directory

features:
  - title: Logins that explain themselves
    details: authenticate returns a result, not a boolean. A failed login says why, such as account_locked or password_expired, and only real problems throw.
  - title: Any username form
    details: jdoe, jdoe@corp.com, CORP\jdoe or a distinguished name all work, everywhere a username is accepted.
  - title: Nested membership in one query
    details: isUserMemberOf, getGroupMembershipForUser and getUsersForGroup follow nested groups on the server instead of walking them one level at a time.
  - title: Readable, typed results
    details: Dates are Date objects, account flags are booleans, GUIDs and SIDs are strings. Every method and result is typed.
  - title: Built for large directories
    details: Searches page past AD's 1,000-result limit, and group member lists come back complete past its 1,500-value limit.
  - title: Ready for coding agents
    details: llms.txt, llms-full.txt and a migration guide let AI assistants write correct code and convert projects from activedirectory.
---
