import {themes as prismThemes} from 'prism-react-renderer';

const config = {
  title: 'Swimming',
  tagline: 'Native desktop apps with React, C++ and Deno',
  url: 'https://drsounds.github.io',
  baseUrl: '/swimming/',
  organizationName: 'drsounds',
  projectName: 'swimming',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'throw',
  markdown: {hooks: {onBrokenMarkdownLinks: 'throw'}},
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },
  presets: [
    [
      'classic',
      {
        docs: {
          sidebarPath: './sidebars.js',
        },
        blog: false,
      },
    ],
  ],
  themeConfig: {
    navbar: {
      title: 'Swimming',
      items: [
        {
          type: 'docSidebar',
          sidebarId: 'tutorialSidebar',
          position: 'left',
          label: 'Documentation',
        },
        {
          to: '/docs/deno/tutorial',
          position: 'left',
          label: 'Tutorial',
        },
        {
          href: 'https://github.com/drsounds/swimming',
          label: 'GitHub',
          position: 'right',
        },
      ],
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
      additionalLanguages: ['bash', 'json'],
    },
  },
};

export default config;
