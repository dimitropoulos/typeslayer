<p align="center">
  <img src="https://raw.githubusercontent.com/dimitropoulos/typeslayer/main/packages/typeslayer/src/assets/typeslayer-nightmare.png" alt="TypeSlayer">
</p>

<p align="center">
  a tool for diagnosing and fixing TypeScript performance problems</br>the nice thing is, you can't hide from TypeSlayer (even if you <code>//@ts-ignore</code> or <code>//@ts-expect-error</code>)
</p>

## Quickstart

run:

```bash
npx typeslayer
```

in the root package you want to inspect (i.e. colocated to your package.json). It needs to have TypeScript 7.1 or later. there's nothing to install: `npx` gets you the newest version every time.

The tool will:

1. start a local web UI,
2. run TypeScript tooling to produce traces and CPU profiles
3. provide interactive visualizations (treemaps, force graphs, speedscope/perfetto views) that you can use to identify problems

## or, have your agent do it

add TypeSlayer to your agent:

```bash
claude mcp add typeslayer -- npx -y typeslayer mcp
```

then open your project in it, and just ask:

> use typeslayer to bench this project and fix what makes it slow

it'll benchmark your project, find the types that make it slow, fix them one by one, and benchmark again after each one to prove that it actually helped. you don't need to run anything first.

not using Claude Code? [here's how to set it up in everything else](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#how-do-i-use-this-with-my-ai-agent).

## Frequently Asked Questions

- ["but I just want to see my code"](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#but-i-just-want-to-see-my-code)
- [why do I see lots of `<anonymous>` everywhere?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#why-do-i-see-lots-of-anonymous-everywhere)
- [which versions of TypeScript does it work with?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#which-versions-of-typescript-does-it-work-with)
- [what about `Svelte` or `Vue`?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#what-about-svelte-or-vue)
- [where does TypeSlayer store my data?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#where-does-typeslayer-store-my-data)
- [what's in a bug report?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#whats-in-a-bug-report)
  - [how sensitive is the data in the outputs?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#how-sensitive-is-the-data-in-the-outputs)
- [does TypeSlayer track me?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#does-typeslayer-track-me)
- [why does the Type Graph keep moving?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#why-does-the-type-graph-keep-moving)
- [how is testing a library different?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#how-is-testing-a-library-different)
- [how do I use this with my AI agent?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#how-do-i-use-this-with-my-ai-agent)
- [this is a lot. where do I start?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#this-is-a-lot-where-do-i-start)
  - [1. is there _actually_ a problem?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#1-is-there-actually-a-problem)
  - [2. is there an outlier in the Treemap?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#2-is-there-an-outlier-in-the-treemap)
  - [3. does anything look weird in Perfetto?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#3-does-anything-look-weird-in-perfetto)
  - [4. are there any Findings that stand out?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#4-are-there-any-findings-that-stand-out)
  - [5. sometimes, you still gotta RTFM](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#5-sometimes-you-still-gotta-rtfm)
- [can I pay you to help me? 💸](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#can-i-pay-you-to-help-me-)
- [but I refuse to run postinstall scripts..](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#but-i-refuse-to-run-postinstall-scripts)
- [can it check my types in CI?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#can-it-check-my-types-in-ci)
- [how do I use this with a monorepo?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#how-do-i-use-this-with-a-monorepo)
- [what if I already have trace files?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#what-if-i-already-have-trace-files)
- [who needs this stupid thing, anyway?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#who-needs-this-stupid-thing-anyway)
- [what if it's been going for a long time?](https://github.com/dimitropoulos/typeslayer/blob/main/FAQ.md#what-if-its-been-going-for-a-long-time)

## Support

TypeSlayer supports Linux x64 (glibc 2.39+), macOS ARM64 (Apple Silicon), and Windows x64. Please note that next year is the year of the Linux desktop 📯.

## Contributing

1. all commits (and therefor PR merges) must be the next bar from ~~"My Name Is" (complete)~~ "The Real Slim Shady" by Eminem, until further notice
2. no further requirements

## Thank You

this app is built with Tauri, TanStack, Vite, oxc, React, MUI, Rust, and of course, TypeScript.
