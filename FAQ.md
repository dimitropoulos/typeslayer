<!-- omit from toc -->

# TypeSlayer FAQ

all of this is at [typeslayer.dev/docs](https://typeslayer.dev/docs) too, with pictures and with everything that's new.

- ["but I just want to see my code"](#but-i-just-want-to-see-my-code)
- [why do I see lots of `<anonymous>` everywhere?](#why-do-i-see-lots-of-anonymous-everywhere)
- [which versions of TypeScript does it work with?](#which-versions-of-typescript-does-it-work-with)
- [what about `Svelte` or `Vue`?](#what-about-svelte-or-vue)
- [where does TypeSlayer store my data?](#where-does-typeslayer-store-my-data)
- [what's in a bug report?](#whats-in-a-bug-report)
  - [how sensitive is the data in the outputs?](#how-sensitive-is-the-data-in-the-outputs)
- [does TypeSlayer track me?](#does-typeslayer-track-me)
- [why does the Type Graph keep moving?](#why-does-the-type-graph-keep-moving)
- [how is testing a library different?](#how-is-testing-a-library-different)
- [how do I use this with my AI agent?](#how-do-i-use-this-with-my-ai-agent)
- [this is a lot. where do I start?](#this-is-a-lot-where-do-i-start)
  - [1. is there _actually_ a problem?](#1-is-there-actually-a-problem)
  - [2. is there an outlier in the Treemap?](#2-is-there-an-outlier-in-the-treemap)
  - [3. does anything look weird in Perfetto?](#3-does-anything-look-weird-in-perfetto)
  - [4. are there any Findings that stand out?](#4-are-there-any-findings-that-stand-out)
  - [5. sometimes, you still gotta RTFM](#5-sometimes-you-still-gotta-rtfm)
- [can I pay you to help me? 💸](#can-i-pay-you-to-help-me-)
- [but I refuse to run postinstall scripts..](#but-i-refuse-to-run-postinstall-scripts)
- [can it check my types in CI?](#can-it-check-my-types-in-ci)
- [how do I use this with a monorepo?](#how-do-i-use-this-with-a-monorepo)
- [what if I already have trace files?](#what-if-i-already-have-trace-files)
- [who needs this stupid thing, anyway?](#who-needs-this-stupid-thing-anyway)
- [what if it's been going for a long time?](#what-if-its-been-going-for-a-long-time)

## "but I just want to see my code"

here's a reminder from step 4 of the prerequisites in Start

> mindset: after a build, all code is "your code"
>
> the point of a tool like this is to diagnose performance problems... _and it's perfectly possible your project doesn't have any!_ but if there _are_ problems, those problems can come from anywhere in your total build.
>
> so, if you find yourself thinking "but I just want to look at _my types_ not all any of the 3rd party types": consider that when building and/or typechecking your project there literally is no such thing as "3rd party". if you pull in a dependency that has problems.. _now it's your problem, too_. try to think about things holistically.

---

in the context of diagnosing performance problems wanting to filter by "your code" is definitely wrongthink.

if you don't believe me, I won't try to save you from yourself... some TypeSlayer users have skirted around things by adding `skipLibCheck` and/or `skipDefaultLibCheck` to their `tsconfig.json` (or via the corresponding command line flags).

but again, it's your funeral...

think of it this way <small>(I'm from Michigan, so excuse the car analogy)</small>: if you were on a team making the engine for a car, and you were trying to understand the gas mileage of the vehicle, would you go about this by taking a prototype of the car and removing all the seats, doors, and exterior panels? like... because you just make the engine so that's all you need to look at... right? see what I mean?

and, feel free to tell me why I'm wrong, I can take it. I'd actually be curious to hear your thoughts. maybe there is a legit use-case I'm totally missing.

usually people say "well I can't control what's going on in 3rd party dependencies" to which I say: refer to the prior point from the prerequisites about there being no such thing as 3rd party code by the time of typechecking.

but for another thing, you _very much are in **direct** control of it_ unless of course someone is holding you against your will to force dependencies into your project, to which I'd say your priority should be to get out of that abusive relationship.

## why do I see lots of `<anonymous>` everywhere?

although you may not think of them as distinct types, consider something like this:

```typescript
type Colors = ["red", "green", "blue"];
```

how many types are there? four.

`Colors` is a named tuple, but from the perspective of the compiler there's also three inlined literal string types, `"red"`, `"green"`, and `"blue"`. those types never got names.

you could have given them names. that'd look like this:

```typescript
type Red = "red";
type Green = "green";
type Blue = "blue";
type Colors = [Red, Green, Blue];
```

but you didn't give them names, did you? no. you didn't.

in language parlance, that'd qualify them as an "anonymous types" in the same way that the arrow function in

```typescript
someArray.map(x => x + 1);
```

is also anonymous.

to cheat a bit: when it's a literal value (like a string literal, number literal, boolean literal, etc.), TypeSlayer will, we just show you the literal value _as though it were the name_. unfortunately, this trick doesn't work with template literal types because their display values are not recorded by TypeScript in the trace files - it'd be super sweet if they were though.

but sometimes, try as one might, there's just no material way to "spell" the type in question. it's more common than you might realize, and in those situations all we can do is fallback to showing `<anonymous>` as a placeholder in the TypeSlayer UI.

## which versions of TypeScript does it work with?

7.1 and later. if your project has an older one, TypeSlayer uses the version 7 that it brings along, and nothing in your project changes. what makes types slow is mostly the same in both, so what you find there helps your own version too.

to see what it's worth for the version that you have now, run `npx @typeslayer/cli benchmark --with-own-version`. that times your project with both.

if you have performance problems and you're not on TypeScript 7 yet, then upgrading is the best thing you can do, and you may not even need TypeSlayer anymore after that.

a few things that are good to know:

- **TypeSlayer runs it with `--checkers 1`.** by default TypeScript splits your project over several type checkers that work in parallel, and they all do some of the same work because they don't share types with each other. that's great for getting done quickly, but not so great for finding out what's slow. if you want to see what it looks like with more of them, add something like `--checkers 4` to the flags in `Customize Flags`. TypeSlayer will merge the results, but the same type can then be in there more than once.
- **the CPU profile is a converted one.** TypeScript isn't written in JavaScript anymore, so there's no V8 profile. TypeSlayer converts the profile that it writes instead (`--pprofDir`). it tells you where the time went, but not in which order things happened.
- **some of the type-level limits don't say which types were involved.** that's because TypeScript doesn't record it.
- **there are no options for memory and stack size.** TypeScript doesn't run in Node.js anymore, so it uses as much memory as it needs. if that's too much for your computer, `GOMEMLIMIT=4GiB npx typeslayer` makes it clean up more often (which is slower). that's not a hard limit though: if it really needs more, it takes more.
- what about `tsgo`? that was the name of the previews. it's just called `tsc` now.

## what about `Svelte` or `Vue`?

yes, both. since 7.1 the TypeScript compiler can read other kinds of files with something called a [content mapper](https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/), and TypeSlayer runs that same compiler. install the one for your framework:

```bash
npm install --save-dev @sveltejs/ts-content-mapper
npm install --save-dev @vue/content-mapper@alpha
```

and tell your `tsconfig.json` about it:

```json
{
  "contentMappers": [{ "package": "@sveltejs/ts-content-mapper" }]
}
```

for Vue that's `{ "package": "@vue/content-mapper", "extensions": [".vue"], "options": { "target": 3.5 } }`. it's still an alpha version, but our tests check a Vue and a Svelte component with every change, and both work.

then run TypeSlayer like you always would. the compiler only uses content mappers with `--runExternalCode`, and TypeSlayer adds that by itself if your project needs it.

one thing to know: for the code in a `.vue` or `.svelte` file, the compiler only says which file is slow, and not always which line. it looks at the TypeScript that the content mapper made of it, and the lines in there aren't yours.

there are content mappers for Astro, MDX, Ember and CSS Modules too. we didn't try those, but they work the same way.

## where does TypeSlayer store my data?

Linux: `~/.local/share/typeslayer/`

macOS: `~/Library/Application Support/typeslayer/`

Windows: `%APPDATA%\typeslayer\`

then, from those locations, the outputs are stored in a `./outputs` directory.

there's one more file if your desktop uses Wayland: `~/.local/share/applications/typeslayer.desktop`. without it, the window has the logo of Wayland instead of ours.

## what's in a bug report?

it's a zip file, and you can make one with "report a bug" at the bottom of the app, or by asking your agent. the app and your agent both tell you which files are in there before anything happens with it. in the app you can also read every one of them, in Raw Data. it has:

- what you wrote about the problem
- the outputs that you generated (`trace.json`, `types.json`, `analyze-trace.json`, `type-graph.json`, `tsc.cpuprofile`). that includes texts that are in your types, like the ones in string literal types.
- the `package.json` and tsconfig of your project, as they are
- TypeSlayer's settings and version, your operating system, and where the project is on your computer
- from the app: its log, and what you did in it so far
- from your agent: the report that it got from TypeSlayer, which quotes some of the lines that declare your types

none of your source files are in there. making one only saves it on your computer. you decide if you want to send it to me: with the feedback form in the app, through your agent, or by email.

### how sensitive is the data in the outputs?

it's about as tame as data can get. if you're worried about your source code being exposed, you can rest easy. the trace files are generated by the TypeScript compiler, which means they contain only information about the types in your code, not the actual code itself.

for that matter, too, all the data is stored in plaintext json so you can easily take a peek and see what exactly is in there

playing devil's advocate: the only even-potentially sensitive information in the trace files is the file paths of your source code files and the names of your types.

so if you're submitting a bug report and worried about getting in trouble with your employer, please ask first. that'd be a mondo bummer if you lost your job over trying to improve type performance, of all things.

## how do I send feedback?

with [the form on the website](https://typeslayer.dev/docs/feedback), with "send feedback" at the bottom of the app, or by telling your agent "send feedback about TypeSlayer". what didn't work is the most useful for me.

I get what you wrote, your version of TypeSlayer, and your operating system. from your agent also which agent it is, and how large your project is and how long it took to check. a bug report is only sent along if you want that, and those get deleted after 180 days. I don't store your IP address. if you'd like an answer then leave me a way to reach you.

## does TypeSlayer track me?

yep! but only super anonymous data (in fact, the same data used to power the leaderboard). if that bothers you then you can turn it off with `--disable-analytics` or `TYPESLAYER_DISABLE_ANALYTICS=true` or setting `settings.disableAnalytics=true` in your `typeslayer.toml`.

there's no evil empire here: it's very useful to have very basic "someone somewhere ran it at this time" diagnostics along with some some very very basic crash reporting.

that's the same when your agent uses it: it follows the settings of the app. for that it's which of TypeSlayer's tools was called, by which program (like `claude-code`), how long it took, whether it worked, and how long your project took to type check. not what the agent asked about.

and when it doesn't start, we'd like to know why, because otherwise we'd never hear about it. that's what went wrong (like `missing library: libwebkit2gtk-4.1.so.0`), how far it got, after how long, and the versions of TypeSlayer, your operating system and Node.js. there are no names and no paths in it. it follows the same settings, and it tells you when it did that.

on the command line and in CI it's which command it was, how long it took, whether it worked, and which CI it is (like GitHub Actions). for `check` also whether it found something, which limits it hit, and how many projects, types and type errors there are. with that come your version of TypeSlayer and your operating system. there are no paths, no names, and no code in it, and nothing that says whose project it is. to turn it off, use `--disable-analytics`, or set `TYPESLAYER_DISABLE_ANALYTICS=true` for your CI. if it can't be sent then nothing fails, and it never waits for more than two seconds.

it couldn't be more transparent: the settings page shows an example of exactly what's sent for each event individually. so, if you consider things like "the number of types in your project" to be secret (completely independent of any way to link it back to you or your project) (??????) then in this case you really can "shut that whole thing down" (as the politicians say).

## why does the Type Graph keep moving?

the Type Graph is a thing called a "force directed graph". it's a way of visualizing a graph where the nodes (in this case, your types) are connected by edges (in this case, the relationships between your types) via a physics simulation. the nodes are positioned based on the strength of the connections between them.

the reason it's always moving is that the layout of the nodes is constantly being updated based on the strength of the connections between the nodes. the layout algorithm is designed to minimize the overall energy of the system, which means that the nodes are constantly moving towards a more stable configuration.

eventually, the nodes will settle into a stable configuration (unless you change the filters, which will cause new/different forces to be in play, and thus get everything moving again).

if that makes you wonder: "why can't you just have it start on the stable layout", then consider that it's _a live simulation_, which means that the to display the stable equilibrium state for a given set of filters you'd have to wait for the simulation to run until it reaches a stable state, which could take a while. so while it's equalizing... you might as well just see it in action. and that's exactly what it does.

---

if you want to stop the movement, you can click on the ⏸ (pause) icon in the top left corner of the Type Graph view. this will lock the current layout and prevent the nodes from moving.

you can also hold your spacebar down to pause the movement of the nodes temporarily.

## how is testing a library different?

benchmarking the performance of types is actually quite akin to any other kid of performance testing. if I have a function in my library, let's say, and I want to test that function's performance.. what do I do? how do I do that? well.. I have to call the function. right?

the "meta" of this whole "TypeScript types performance" thing is ultimately thinking about types as functions. for example a type with no generics is sorta like a function with no parameters. a type with one generic is sorta like a function with one parameter. and so on. that's what people mean when they say "type-level programming".

so... to observe the real-world performance of your types, you have to make sure you're actually "calling" them, like a user might.

in the simplest of terms, that could mean making sure that TypeSlayer is being passed the unit tests for your library, since there is where you're actually calling your library's types.

but in more broad terms, **it might be best to test your library by running TypeSlayer on a different real-world project that uses your library.** that way you can ensure you're getting an accurate picture of how your types perform in a real-world scenario (exactly like you would want to do with any other kind of performance testing).

## how do I use this with my AI agent?

TypeSlayer has an MCP server. your agent starts it by itself, so you only have to tell it once that it's there.

these have a command for that:

```bash
claude mcp add typeslayer -- npx -y typeslayer mcp    # Claude Code
codex mcp add typeslayer -- npx -y typeslayer mcp     # Codex
opencode mcp add typeslayer -- npx -y typeslayer mcp  # OpenCode
pi mcp add typeslayer -- npx -y typeslayer mcp        # Pi
grok mcp add typeslayer -- npx -y typeslayer mcp      # Grok Build
```

and the others have a file. this one is for Cursor (`.cursor/mcp.json`), omp (`.omp/mcp.json`), and most of the ones that aren't here:

```json
{
  "mcpServers": {
    "typeslayer": {
      "command": "npx",
      "args": ["-y", "typeslayer", "mcp"]
    }
  }
}
```

VS Code (`.vscode/mcp.json`) wants the same thing, but with `servers` instead of `mcpServers`, and Zed (its `settings.json`) with `context_servers`. Grok Build isn't Cursor, but it reads Cursor's file too.

then ask for what you want, in your own words. for example:

- "use TypeSlayer to bench this project and fix what makes it slow"
- "use TypeSlayer to find the slowest package in this monorepo"
- "did my last change make the types slower? check it with TypeSlayer"
- "what's weird about the types in this project? ask TypeSlayer"
- "use TypeSlayer to find out which types are instantiated the most, and where they're used"
- "show me the type graph" (it opens the app right there)
- "open that in the TypeSlayer app, I wanna see it"

good to know:

- it works with every version of TypeScript, because it brings its own 7 for projects with an older one. if something else about your project is in the way, your agent gets told what it is and how to fix it.
- it doesn't matter if your project has type errors. the agent also gets to see it when a "fix" adds new ones.
- it can see what the app shows: every category of the findings, the treemap, and the types themselves. it can also query the trace in SQL, like [Perfetto](https://perfetto.dev/docs/analysis/trace-processor) does.
- it can open the app for you, right at what you want to see. in the type graph you can zoom in and click around.
- it teaches your agent how to do this well: how to read types and traces, and which fixes were measured to help. clients that support [skills over MCP](https://modelcontextprotocol.io/seps/2640-skills-extension) get it as the skill `type-performance`, and the others with the tool `guide`. it's also [in the repo](./skills/type-performance/SKILL.md), if you want to read it or install it yourself.
- it can make a [bug report](#whats-in-a-bug-report), and it can send me feedback. it shows you what it wants to send, and only sends that if you say yes.
- the app doesn't have to be open, and it doesn't touch what you have in there.
- on Linux it needs the same system libraries as the app (WebKitGTK), because it's the same program. it doesn't need a screen.
- the first `npx` has to download TypeSlayer. if your agent gives up on that, run `npx -y typeslayer mcp` once yourself.

## this is a lot. where do I start?

ask yourself these questions:

### 1. is there _actually_ a problem?

don't walk into any performance or analysis tool with preconceived notions. your goal is the pursuit of data and evidence. granted "my editor is slow" could absolutely be a piece of evidence - but that in itself is not enough. for example maybe it's slow because of an extension. now, if you add "my editor is slow and the CI is also slow and running `tsc` on the command line is slow" then you've got a good start.

do, though, go into this ready to accept the possibility that nothing is wrong (unless you have aforementioned evidence).

### 2. is there an outlier in the Treemap?

the treemap view is a great place to start. if there's one (or a few) rectangles that are _much larger_ than the rest.. that's a great place to start.

make sure you understand, though, that these files may not be the specific files where you need to fix your types. _they might just be the first file to import the file (perhaps many times removed, down the chain)._

### 3. does anything look weird in Perfetto?

yes, flamegraphs (which is the name of the graph Perfetto shows) can be intimidating - but they're such a powerful tool because you can quickly spot abnormalities. let's say you have a bunch of spans (that's the technical terms for all the little boxes) that are roughly equal in size and then there's one big huge one that dominates the rest. you're human (presumably) so use your highly advanced human skill of pattern matching (which, tragically, [JavaScript still doesn't have](https://github.com/tc39/proposal-pattern-matching)).

once you've found a type (it'll show up in `args` under `sourceId` or `targetId`) you can start to investigate by taking that type id number and dropping it into the Search module.

### 4. are there any Findings that stand out?

what does "stand out" mean? don't ask yourself "how big is a union that's _too big_" ask yourself "is there a union that's considerably larger than all the rest". that kind of logic goes for all the type metrics and type relation metrics. that's why they all have little red bars underneath - to show you _relative scale_ to other items in that list.

beyond that, look for type-level limits that are being reached in your project that were errors but someone ignored with `@ts-ignore` or `@ts-expect-error`. these are definitely things you want to address, whether or not you're concerned with slowness.

### 5. sometimes, you still gotta RTFM

if you feel lost _conceptually speaking_, you might need to take a few minutes and read through TypeScript's own documentation on performance tracing.

## can I pay you to help me? 💸

not me, Dimitri. I'm happily employed and not taking consulting gigs at the moment.

_HOWEVZ_ - Michigan TypeScript does have a small private program with some (currently 3) extremely excellent TypeScript experts that do consulting for exactly this kind of thing. I can promise they're the best from personal experience because it's their shoulder's that I cry on when I'm fighting with some arcane module resolution problem.

of course, they're not cheap ([see](https://youtu.be/jE53O1PzmNU)), partly because they're literally the best in the world at this stuff (you probably know their names and you definitely know their work) - but I'm happy to connect you (enough people ask that we formed this small group).

if and only if you're extremely interested: hollatcha boy, `dimitropoulos` on the [MiTS Discord](https://discord.michigantypescript.com).

## but I refuse to run postinstall scripts..

well lucky you, because you don't need them. the only one there is belongs to `typeslayer` (the app), and all it does is download the binary for your platform if your package manager didn't install that already. `@typeslayer/cli` doesn't have any.

| how                         | the app                           | the CLI                                |
| --------------------------- | --------------------------------- | -------------------------------------- |
| like everybody else         | `npx typeslayer`                  | `npx @typeslayer/cli`                  |
| has a postinstall script    | yes                               | no                                     |
| without running any scripts | `npx --ignore-scripts typeslayer` | `npx --ignore-scripts @typeslayer/cli` |
| only the binary for Linux   | `npx @typeslayer/linux-x64`       | `npx @typeslayer/cli-linux-x64`        |
| ... for Apple Silicon       | `npx @typeslayer/darwin-arm64`    | `npx @typeslayer/cli-darwin-arm64`     |
| ... for Windows             | `npx @typeslayer/win32-x64`       | `npx @typeslayer/cli-win32-x64`        |

without the script, the binary has to come from an optional dependency, so don't leave those out (like with `--omit=optional`).

## can it check my types in CI?

yep. it fails if someone hides a limit of the compiler behind a `@ts-expect-error` (the compiler still does all that work, you just don't hear about it), and it comments on pull requests that make type checking a lot slower, with how to fix it and a prompt for your agent. the others get a 👍. what's too much is [up to you](./packages/cli/README.md#thresholds).

there's [an action for GitHub, a template for GitLab, and a command for everything else](./packages/cli/README.md#in-ci-check).

## how do I use this with a monorepo?

one step at a time.

down, Lassie. the app is very single-package focused, so pick one package in your monorepo to analyze at a time.

to find out which one, run `npx @typeslayer/cli find-projects --measure` in the root. it type checks all of them, and lists the slowest ones first. [your agent](#how-do-i-use-this-with-my-ai-agent) can do the same, if you ask it to.

and to keep an eye on all of them, [your CI can check several at once](#can-it-check-my-types-in-ci).

## what if I already have trace files?

if you already have the `trace.json` and `types_0.json` (and `types_1.json`, etc.) files generated from previous runs of `tsc --generateTrace` with TypeScript 7.1 or later, you can still use TypeSlayer. I'm reluctant to give you these instructions because if _the reason_ you didn't use TypeSlayer to generate the trace is that something is wrong with TypeSlayer, I'd really like to know about it. Consider these instructions a last resort.

so whatch'yer gonna do is take your trace files and navigate to `Raw Data | trace.json`. there, you'll find an `Upload` button. those files always belong together, so if you upload one of them, TypeSlayer will find the others that are next to it.

once that completes, go to `Raw Data | analyze-trace.json` and `Raw Data | type-graph.json` and hit the `Regenerate` button on both of those pages.

(and if you have a cpu profile, then upload that - but the only module that uses that is SpeedScope, so it's not strictly necessary the way the other files are).

## who needs this stupid thing, anyway?

TypeSlayer is one of those things that most developers don't need. others might just find it lulzy to play around with.

but then there's the power users. the library authors. the people attending SquiggleConf. you know the kind.

for the people pushing the boundaries of TypeScript (or at companies doing so intentionally or not), a tool like this is something we haven't seen before. there were ways to trash _hours_ messing with multi-hundred-megabyte JSON files. and that's not even counting the time required to learn how the TypeScript compiler works so you can understand the problem... it's a lot.

consider the fact that this can sometimes feel like an impossible task for a library author because the code that actually exercises the library isn't directly accessible - it's in the _library user_'s code (which is usually private).

I made TypeSlayer because I learned delulu-levels-of-detail about TypeScript performance tuning [while getting Doom to run in TypeScript types](https://youtu.be/0mCsluv5FXA), yet many of those techniques are still opaque to most people.

I wanted to make it easy for others to put up PRs at their companies all like "I increased type-checking perf on this file by 380,000x and shaved 23 seconds off every CI run" (real story btw lol). I took what I learned about how to debug type performance and wrapped it all up into this tool.

## what if it's been going for a long time?

the first question on your mind might be "how long is a while?". the leaderboard is a tool that can help you understand that!

in this situation, the very first debugging step is to go to the "Customize Flags" button in the Start module and copy the example script you see there. then open a terminal (completely outside of TypeSlayer) and run that command (make sure it's from the path shown in TypeSlayer). this will tell you if it's a TypeSlayer bug - or something upstream at the level of the TypeScript compiler.

failing that - please submit a bug report! you can generate one with "report a bug" at the bottom of the app.
