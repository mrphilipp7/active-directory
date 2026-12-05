import { defineConfig } from 'vitepress';

import { sections } from './pages.js';

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: '@mrphilipp7/active-directory',
  description:
    'A TypeScript-first Active Directory client for Node.js: authenticate users, find users and groups, and check nested group membership over LDAP.',
  base: '/active-directory/',
  cleanUrls: true,
  themeConfig: {
    sidebar: sections,
    search: { provider: 'local' },
    outline: [2, 3],
    socialLinks: [
      {
        icon: 'github',
        link: 'https://github.com/mrphilipp7/active-directory',
      },
      {
        icon: 'npm',
        link: 'https://www.npmjs.com/package/@mrphilipp7/active-directory',
      },
    ],
  },
});
