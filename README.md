<!-- npm shows this too, so every link and picture needs its whole address -->

<p align="center">
  <a href="https://typeslayer.dev"><img src="https://raw.githubusercontent.com/dimitropoulos/typeslayer/main/packages/website/public/social.png" alt="TypeSlayer: your TypeScript is suddenly slow. find out which types did it." width="800"></a>
</p>

<p align="center">
  <a href="https://typeslayer.dev">typeslayer.dev</a> · <a href="https://typeslayer.dev/docs">docs</a> · <a href="https://discord.michigantypescript.com">Discord</a>
</p>

TypeSlayer runs your own compiler on your project, and shows you where the time goes: which files are slow, which types did it, and what to do about it. it also finds every type that the compiler gave up on, even if there's a `@ts-expect-error` on it. `ts-ignore` isn't a fix!

## one command, and you're in

run this next to your `package.json`:

```bash
npx typeslayer
```

there's nothing to configure, and nothing to install: `npx` gets you the newest version every time. any version of TypeScript is fine: if your project isn't on 7.1 yet, TypeSlayer brings its own, and changes nothing in your project.

does your project only allow pnpm? then run `pnpm dlx typeslayer`.

<p align="center">
  <img src="https://raw.githubusercontent.com/dimitropoulos/typeslayer/main/packages/website/src/assets/hot-spots.webp" alt="the hot spots of a project: two files with how long each of them took to check, and the likely cause" width="800">
</p>

- **Findings**: hot spots, limits of the compiler, duplicate packages, and the largest types. each one says what it means and how to fix it.
- **Search Types**: what any type is made of, and what uses it.
- **Type Graph**: all of your types, and what they have to do with each other.
- **Treemap**: how long every file took.
- **Perfetto and SpeedScope**: everything the compiler did, on a timeline.

[here's what your project needs, and where to look first](https://typeslayer.dev/docs/start).

## or let your agent do it

TypeSlayer is an MCP server too. add it once:

```bash
claude mcp add typeslayer -- npx -y typeslayer mcp
```

then just ask:

> use TypeSlayer to bench this project and fix what makes it slow

your agent finds the types that make your project slow, fixes them one by one, and benchmarks again after each one to prove that it helped. you don't need to run anything first.

not using Claude Code? [here's how to add it to Codex, Cursor, VS Code and everything else](https://typeslayer.dev/docs/mcp).

## keep it fast

have your CI stop the next slow type. a pull request gets a 👍 if everything is fine, or a comment with what's wrong, where it is, and how to fix it:

- [on GitHub](https://typeslayer.dev/docs/ci-github)
- [on GitLab](https://typeslayer.dev/docs/ci-gitlab)
- [anywhere else, and in your `package.json`](https://typeslayer.dev/docs/ci-package-json)

## from the command line

all of that is also in [`@typeslayer/cli`](https://typeslayer.dev/docs/cli), for scripts and for people who never leave their terminal:

```bash
npx @typeslayer/cli benchmark
```

it does what [Microsoft's analyze-trace](https://typeslayer.dev/docs/analyze-trace) does too, but 5 to 30 times as fast.

## questions

- [this is a lot. where do I start?](https://typeslayer.dev/docs/overwhelmed)
- ["but I just want to see my code"](https://typeslayer.dev/docs/my-code)
- [how do I use this with a monorepo?](https://typeslayer.dev/docs/monorepo)
- [what about Svelte or Vue?](https://typeslayer.dev/docs/botique-frameworks)
- [does TypeSlayer track me?](https://typeslayer.dev/docs/data-tracking)
- [but I refuse to run postinstall scripts..](https://typeslayer.dev/docs/postinstall)
- [can I pay you to help me? 💸](https://typeslayer.dev/docs/consulting)

[the docs have the rest](https://typeslayer.dev/docs). something didn't work? [tell me about it](https://typeslayer.dev/docs/feedback), or [open an issue](https://github.com/dimitropoulos/typeslayer/issues).

## support

TypeSlayer runs on Linux x64, macOS ARM64 (Apple Silicon), and Windows x64. please note that next year is the year of the Linux desktop 📯.

on Linux the app needs glibc 2.39 or later (like Ubuntu 24.04 or Debian 13), and WebKitGTK 4.1 (`sudo apt install libwebkit2gtk-4.1-0`). [the command line](https://typeslayer.dev/docs/cli) needs neither of those.

## contributing

1. all commits (and therefore PR merges) must be the next bar from ~~"My Name Is" (complete)~~ "The Real Slim Shady" by Eminem, until further notice
2. no further requirements

## thank you

this app is built with Tauri, TanStack, Vite, oxc, React, MUI, Rust, and of course, TypeScript.

## license

[MIT](https://github.com/dimitropoulos/typeslayer/blob/main/LICENSE)
