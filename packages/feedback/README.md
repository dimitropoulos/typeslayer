# @typeslayer/feedback

Receives the feedback that people send from the app, and that agents send with the `feedback` tool of the MCP server. The form on [typeslayer.dev](https://typeslayer.dev/docs/feedback) uses the same code (`worker/receive.ts`) in the website's own Worker, because this one doesn't accept anything from a website. It's a Cloudflare Worker at https://feedback.typeslayer.dev, and you read what it got on the Feedback page of [the admin site](../admin/README.md).

## What it keeps

- The texts, in the D1 database `typeslayer-feedback`, until you delete them on the Feedback page.
- The bug reports (zip files), in the KV namespace `typeslayer-bug-reports`, for 180 days.

The address of the sender is only used to limit how much one person can send. It isn't stored.

Everybody can send something, so there are limits. `shared.ts` has them for a single one: 4,000 letters for each text, and 24 MiB for a bug report. The Worker takes 5 a minute from one address, and 300 a day in total. When the bug reports get larger than 900 MB together, it keeps the text and leaves the zip out.

## Run it

```bash
pnpm --filter @typeslayer/feedback migrate:local
pnpm --filter @typeslayer/feedback worker:dev
```

It's at http://localhost:1995, with a local database. To make TypeSlayer send its feedback there, start it with `TYPESLAYER_FEEDBACK_ADDRESS=http://localhost:1995`.

## Deploy it

Nothing deploys it by itself, except for the part of it in the website, which gets deployed with the website. If there's something new in `migrations`, run `migrate` first:

```bash
pnpm --filter @typeslayer/feedback run migrate
```

```bash
pnpm --filter @typeslayer/feedback run deploy
```

The versions of TypeSlayer that people already have keep sending what they send today, so it always has to accept that.
