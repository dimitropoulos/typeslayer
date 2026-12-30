# @typeslayer/website

[typeslayer.dev](https://typeslayer.dev): the landing page and the docs. It's only static files, on Cloudflare.

## Run it

```bash
pnpm --filter @typeslayer/website dev:web
```

It's at http://localhost:1997.

- `src/sections` are the parts of the landing page, in the order of `src/landing.tsx`.
- `src/canvas` has the animations. They're plain 2D canvases, they only run while somebody can see them, and they stand still for people who asked for less motion.
- `src/doom` has the fonts, from https://c.eev.ee/doom-text-generator.
- The docs are in [`packages/docs`](../docs/README.md), because the app shows them too. Anything that's only on the website doesn't belong in there.
- `prerender.ts` makes an HTML file for every page. In the browser, React takes over from there.

The numbers on the landing page were measured, except for the project that you can shoot at. That one's made up, and it says so.

## Deploy it

Cloudflare builds this repository: a push to `main` that changes the website, or something it uses, deploys it. To see the settings of these builds, run `cf builds workers get c748b1cc32c84cc3ad19dbd220bb055f`. To deploy without them:

```bash
pnpm --filter @typeslayer/website run deploy
```

Every other branch that changes the website gets its own copy of it, named after the pull request, for example https://45.pr.typeslayer.dev. It works like [the admin site's previews](../admin/README.md#previews). To make one yourself, push your commit and run `pnpm --filter @typeslayer/website run preview`.
