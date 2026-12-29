import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://mooketsimagwaza.github.io',
  base: '/tandem',
  trailingSlash: 'always',
  // The pictures and fonts are the ones the README and the window use.
  vite: { server: { fs: { allow: ['..'] } } },
})
