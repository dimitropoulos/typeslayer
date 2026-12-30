# @typeslayer/website

[typeslayer.dev](https://typeslayer.dev): the landing page and the docs. It's a Cloudflare Worker (`worker`) in front of static files. The Worker counts who looks at a page, and receives the feedback form. Without JavaScript, everything except for the form and the animations still works.

## Run it

```bash
pnpm --filter @typeslayer/website dev:web
```

It's at http://localhost:1997.

- `src/sections` are the parts of the landing page, in the order of `src/landing.tsx`.
- `src/canvas` has the animations. They're plain 2D canvases, they only run while somebody can see them, and they stand still for people who asked for less motion.
- `src/doom` has the fonts, from https://c.eev.ee/doom-text-generator.
- The docs are in [`packages/docs`](../docs/README.md), because the app shows them too. Anything that's only on the website doesn't belong in there.
- `prerender.ts` makes an HTML file for every page, and `sitemap.xml` and `llms.txt`. In the browser, React takes over from there.

The numbers on the landing page were measured, except for the project that you can shoot at. That one's made up, and it says so.

## Who looks at it

The Worker adds a row to the table `views` for every page that it sends. [The admin site](../admin/README.md) shows them, in its section "Website". There's no script and no cookie for it, and the address of the visitor isn't stored. Instead, there's a hash of it with a random text that's deleted after a day. So it's possible to say how many people there were on a day, and not who they were or that somebody came back later.

`worker/agent.ts` has the list of bots, and what they're for. If a new one shows up as a person, or as "other bots", add it there.

The databases are `typeslayer-website`, and `typeslayer-website-preview` for all previews. In `dev:web`, it's a local one.

## The feedback form

It's at https://typeslayer.dev/docs/feedback, for people who can't start the app. The code that receives it is the one of [`packages/feedback`](../feedback/README.md), with the same limits and the same database. Previews and `dev:web` have their own, so you can try it.

## Deploy it

Cloudflare builds this repository: a push to `main` that changes the website, or something it uses, deploys it. To see the settings of these builds, run `cf builds workers get c748b1cc32c84cc3ad19dbd220bb055f`. If there's something new in `migrations`, run `pnpm --filter @typeslayer/website migrate` before you merge, and `migrate:preview` before you push. To deploy without these builds:

```bash
pnpm --filter @typeslayer/website run deploy
```

Every other branch that changes the website gets its own copy of it, named after the pull request, for example https://45.pr.typeslayer.dev. It works like [the admin site's previews](../admin/README.md#previews). To make one yourself, push your commit and run `pnpm --filter @typeslayer/website run preview`.
