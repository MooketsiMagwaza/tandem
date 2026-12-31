# The website

Astro, with no other framework. [Why](../docs/decisions/07-astro-for-the-website.md).

```sh
npm ci
npm run dev      # http://localhost:4321/tandem/
npm run phone    # the same, open to your network, to try Connect with a real phone
npm run build    # into dist/
npm run check    # types, then the built site in Chromium
npm run shots    # new pictures for the home page, after a change you can see in either app
```

- `tools/app.mjs` copies the laptop window from `desktop/ui` to `public/app` before each build. That copy is not in Git.
- The documentation is the repository's own Markdown: `README.md`, `docs/`, `docs/guide/` and `protocol/`. `src/docs.ts` has the menu. A new decision shows up by itself.
- Each part of the home page wears one of the app's six themes, read from `desktop/ui/common.mjs`. `src/scripts/tide.ts` changes them as you scroll.
- The buttons download the latest release once `release.json` exists. The workflow that publishes the site writes it. Without it they lead to the build steps.
- `npm run shots` refreshes the README, site and cover inputs. Generate the phone pictures first with `cd android && ./gradlew :app:testDebugUnitTest --tests '*ScreensTest*' --tests '*FilmTest.widgetsByTouch*'` from the repository root.
- Other pictures come from `docs/images` and fonts from `desktop/ui/fonts`. Nothing is loaded from another host.
- `src/scripts/peer.ts` connects two browsers without a server. [How and why](../docs/decisions/08-two-browsers-no-server.md).
- The tests drive `chromium`. Set `CHROMIUM` if yours has another name.

## Try browser pairing with a real phone

The browser demo uses a temporary peer connection. The installed apps use the separate [Connect panel and device network](../docs/guide/network.md).

1. `npm run phone`, then open <http://localhost:4321/tandem/connect/> on the laptop. The camera only works on `localhost` or over HTTPS, so use that address there.
2. Turn on the camera, scan the code with the phone, tap Connect and hold the phone up to the laptop.

A firewall on the laptop may block port 4321, and may keep the two from finding each other. The page then says so after 20 seconds. Everyone on your network can open the page while it runs, so stop it afterwards with Ctrl+C or `npx astro dev stop`.
