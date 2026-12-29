# The website

Astro, with no other framework. [Why](../docs/decisions/07-astro-for-the-website.md).

```sh
npm ci
npm run dev      # http://localhost:4321/tandem/
npm run build    # into dist/
npm run check    # types, then the built site in Chromium
```

- `tools/app.mjs` copies the laptop window from `desktop/ui` to `public/app` before each build. That copy is not in Git.
- Pictures come from `docs/images` and fonts from `desktop/ui/fonts`. Nothing is loaded from another host.
- The tests drive `chromium`. Set `CHROMIUM` if yours has another name.
