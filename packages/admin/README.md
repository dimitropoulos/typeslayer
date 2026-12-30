# @typeslayer/admin

What we know from TypeSlayer's analytics and about the visitors of its website, at [admin.typeslayer.dev](https://admin.typeslayer.dev). One Cloudflare Worker serves the site (`src`) and its API (`worker`, under `/api`).

## Run it

```bash
pnpm --filter @typeslayer/admin dev:web
```

It's at http://localhost:1994, with the real events, which it can only read. The list of people is a local one, and you're the owner. To see the site as somebody else, start it with `ADMIN_AS=somebody@example.com`.

You need to be signed in with `cf auth login` for the events.

The feedback is a local one too. To make its tables, run `pnpm --filter @typeslayer/admin migrate:feedback:local` once. The Worker that receives it is in [`packages/feedback`](../feedback/README.md).

The visits of the website are the real ones. To see those of its previews instead, start it with `PREVIEW_VISITS=1`. [`packages/website`](../website/README.md#who-looks-at-it) counts them, and `worker/visits.ts` turns them into numbers.

## Deploy it

Cloudflare builds this repository: a push to `main` that changes the admin site, or something it uses, deploys it. If there's something new in `migrations`, run `pnpm --filter @typeslayer/admin migrate` before you merge.

To see the settings of these builds, run `cf builds workers get 9c0801f3ad5b45e69ad919fe8bf1e7f7`. To deploy without them:

```bash
pnpm --filter @typeslayer/admin run deploy
```

## Previews

Every other branch that changes the site gets its own copy of it. It's named after the pull request, for example https://41.pr.admin.typeslayer.dev, and every push updates it. If there's no pull request yet, it's named after the branch until the next push.

Cloudflare's bot names its previews after the branch, and that can't be changed. [`scripts/deploy-preview.ts`](../../scripts/deploy-preview.ts) makes the numbered ones instead, so the bot doesn't know that they belong together:

- The link in its comment goes to that exact commit, like `https://8cf42054.pr.admin.typeslayer.dev`, and not to the numbered address.
- It doesn't delete them with the branch. Cloudflare deletes the oldest ones when there are too many, or you can run `cf previews delete 41 --worker typeslayer-admin`.

To make one yourself, push your commit and run `pnpm --filter @typeslayer/admin run preview`.

- Cloudflare Access is in front of the previews too, with the same policy as the real site.
- They show the real events, but not the real feedback. That has a database of its own for all previews.
- The visits are the ones of the previews of the website, and there are some made-up ones between them. Their `visitor` begins with `example-`.
- They all share one list of people, and it's not the real one. So somebody you add on the real site can't use the previews until you add them there too, and it's the same for removing.
- If there's something new in `migrations`, run `pnpm --filter @typeslayer/admin migrate:preview` before you push.

## Who has access

There are two locks, and somebody has to get through both:

1. **Cloudflare Access** is in front of the whole site. Its policy "TypeSlayer admins" says who can sign in.
2. **The list on the People page.** The Worker checks the signature of what Access sends along, and then looks for the person on that list. Removing somebody there works right away, even if they're still signed in.

If the Worker has the secret `ACCESS_API_TOKEN`, the People page changes the policy too, so it's enough to add somebody there. It's a Cloudflare API token that can only edit Access policies. Without it, you have to add new people to the policy yourself.
