# @typeslayer/admin

What we know from TypeSlayer's analytics, at [admin.typeslayer.dev](https://admin.typeslayer.dev). One Cloudflare Worker serves the site (`src`) and its API (`worker`, under `/api`).

## Run it

```bash
pnpm --filter @typeslayer/admin dev:web
```

It's at http://localhost:1994, with the real events, which it can only read. The list of people is a local one, and you're the owner. To see the site as somebody else, start it with `ADMIN_AS=somebody@example.com`.

You need to be signed in with `cf auth login` for the events.

## Deploy it

```bash
pnpm --filter @typeslayer/admin run deploy
```

If there's something new in `migrations`, run `pnpm --filter @typeslayer/admin migrate` first.

## Previews

A pull request that changes the admin site gets its own copy of it, at `https://pr-<number>-typeslayer-admin.typeslayer.workers.dev`. The link is in a comment, every push updates it, and closing the pull request deletes it. That's in `.github/workflows/admin-preview.yml`. Pull requests from forks don't get one.

To make one yourself, run `pnpm --filter @typeslayer/admin preview`. It's named after your branch, and you have to delete it yourself.

- Cloudflare Access is in front of the previews too, with the same policy as the real site.
- They show the real events.
- They all share one list of people, and it's not the real one. So somebody you add on the real site can't use the previews until you add them there too, and it's the same for removing.
- If there's something new in `migrations`, run `pnpm --filter @typeslayer/admin migrate:preview` before you push.

## Who has access

There are two locks, and somebody has to get through both:

1. **Cloudflare Access** is in front of the whole site. Its policy "TypeSlayer admins" says who can sign in.
2. **The list on the People page.** The Worker checks the signature of what Access sends along, and then looks for the person on that list. Removing somebody there works right away, even if they're still signed in.

If the Worker has the secret `ACCESS_API_TOKEN`, the People page changes the policy too, so it's enough to add somebody there. It's a Cloudflare API token that can only edit Access policies. Without it, you have to add new people to the policy yourself.
