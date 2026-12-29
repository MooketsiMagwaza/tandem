import os from 'node:os'
import { defineConfig } from 'astro/config'

// A phone can't open "localhost", so while developing the code points to this computer's own address.
const lan = process.env.TANDEM_LAN
  ? (Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))?.address ?? '')
  : ''

export default defineConfig({
  site: 'https://mooketsimagwaza.github.io',
  base: '/tandem',
  trailingSlash: 'always',
  // The pictures and fonts are the ones the README and the window use.
  vite: { define: { __LAN__: JSON.stringify(lan) }, server: { fs: { allow: ['..'] } } },
})
