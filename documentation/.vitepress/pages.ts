/**
 * The documentation pages, in reading order. Used for the sidebar and to
 * build `llms-full.txt`, so both always list the same pages.
 */
export const sections = [
  {
    text: 'Introduction',
    items: [
      { text: 'Getting Started', link: '/get-started' },
      { text: 'Authentication', link: '/authentication' },
      { text: 'Migrating from activedirectory', link: '/migrating' },
    ],
  },
  {
    text: 'API Reference',
    items: [
      { text: 'Users', link: '/users' },
      { text: 'Groups', link: '/groups' },
      { text: 'Membership', link: '/membership' },
      { text: 'Search and Server Info', link: '/search' },
      { text: 'Options and Filters', link: '/options' },
      { text: 'Results and Values', link: '/results' },
      { text: 'Errors', link: '/errors' },
    ],
  },
  {
    text: 'Other',
    items: [
      { text: 'About', link: '/about' },
      { text: 'License', link: '/license' },
    ],
  },
];
