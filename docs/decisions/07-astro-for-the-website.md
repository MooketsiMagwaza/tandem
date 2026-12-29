# 7. Astro for the website, and only there

**Decided:** the website is a small Astro site in `site/`. The window keeps to [decision 4](04-no-frontend-build.md).

The website is several pages that share a frame, with pictures in several sizes. That is what a build is good at, and what comes out is plain HTML. It has packages of its own, which never reach
the app. The window shown on the site is the real one, copied from `desktop/ui` at each build, so there is no second version to keep up.

There is no Tailwind, no component framework and nothing loaded from other hosts, fonts included.

**The price:** one more set of packages to update and one more job on GitHub.
