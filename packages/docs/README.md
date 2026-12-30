# @typeslayer/docs

The documentation of TypeSlayer. The Docs page of the app and [typeslayer.dev](https://typeslayer.dev) both show it, so the website never says something that the app doesn't.

- A page is a `Doc`, and `src/index.ts` has all of them, in order.
- `src/platform.tsx` is for what works differently in the app: links to other websites, and links to the app's own pages.
- `src/generated` has the commands of the CLI and the tools of the MCP server. They come from the Rust code, and a test of the CLI fails if they're outdated. To update them, run `pnpm --filter @typeslayer/docs generate`.
