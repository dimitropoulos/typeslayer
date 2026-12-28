# suspected bugs in the traces of TypeScript 7.1

TypeSlayer depends on what `tsc --generateTrace` writes. these are the things that look wrong in there, written up so that somebody (or an agent) can fix them in [microsoft/TypeScript](https://github.com/microsoft/TypeScript) without having to find anything out again.

- **nothing has been reported or fixed yet.** a search of the issues on 2026-12-28 found no reports of these bugs. search again before you start: things may have changed.
- checked with TypeScript **7.1.2** on Linux x64, and compared with TypeScript **6.0.3**.
- all links and line numbers are for [`89f33179f`](https://github.com/microsoft/TypeScript/commit/89f33179f4362995cc4a9d523e49493f52127b31), which was `main` on 2026-12-23. the code of every bug is still in there, but that commit wasn't built or run. paths are relative to `tsc/internal`.
- **the fixes in here are ideas. none of them has been compiled or tested.** write the failing test first.

## read this before you open anything

upstream has [strict rules about agents](https://github.com/microsoft/TypeScript/blob/main/CONTRIBUTING.md), and breaking them can get the account that you use blocked. read `CONTRIBUTING.md` and `AGENTS.md` over there yourself. this is what matters most for this list:

- **a PR needs an issue that has a milestone.** PRs without one are closed automatically. there are no issues for these bugs yet, so none of them is ready for a PR.
- **don't do anything "at scale" with AI** (like opening a lot of issues or PRs) unless it has been discussed with a maintainer first.
- **a human has to bring the specific bug.** agents aren't allowed to go looking for bugs to open PRs for. part of this list was found by an agent that was reading the source (see "how it was found" below), so be honest about that in the issue and in the PR.
- **don't post automated comments**, don't ask to be assigned, and don't open a second PR for an issue that already has one.
- an agent has to offer the human the choice to let the TypeScript team run its own agent on the issue. the exact text is in `CONTRIBUTING.md`.
- there are exemptions in there for people with a certain environment variable or membership. those are for the maintainers to hand out: don't set anything up to get one.

so the order is:

1. **a human picks** which bugs are worth it, and talks to a maintainer. `--generateTrace` was ported by the owner of this repo ([typescript-go#2914](https://github.com/microsoft/typescript-go/pull/2914)), and [@jakebailey](https://github.com/jakebailey) did most of the work on it since then ([typescript-go#3703](https://github.com/microsoft/typescript-go/pull/3703), [#64159](https://github.com/microsoft/TypeScript/pull/64159), [#65468](https://github.com/microsoft/TypeScript/pull/65468)).
2. **a human files the issues**, or has an agent do it with [the skill that upstream wants you to use for that](https://github.com/microsoft/typescript-skills/blob/main/plugins/typescript/skills/typescript-report-issue/SKILL.md).
3. an agent can **prepare** branches locally in the meantime: failing test, fix, baselines. don't push them.
4. **open a PR** when its issue has a milestone and the human says so. one at a time.

## overview

| #   | what                                                                                                                      | status          | how it was found   | worse than 6.0.3? | PR  |
| --- | ------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------ | ----------------- | --- |
| 1   | [`tsc -b` crashes on relative paths](#1-tsc--b-crashes-on-relative-paths)                                                 | reproduced      | running it         | yes               | A   |
| 2   | [the estimate of `removeSubtypes` is rounded down too early](#2-the-estimate-of-removesubtypes-is-rounded-down-too-early) | reproduced      | reading the source | yes               | B   |
| 3   | [writing the types adds events to the trace](#3-writing-the-types-adds-events-to-the-trace)                               | reproduced      | reading the source | yes               | C   |
| 4   | [paths in the types files are always lowercase](#4-paths-in-the-types-files-are-always-lowercase)                         | reproduced      | TypeSlayer         | yes               | D   |
| 5   | [`checkTypeRelatedTo_DepthLimit` always has a depth of 0](#5-checktyperelatedto_depthlimit-always-has-a-depth-of-0)       | reproduced      | TypeSlayer         | no, same          | E   |
| 6   | [limits don't say which types they're about](#6-limits-dont-say-which-types-theyre-about)                                 | reproduced      | TypeSlayer         | yes               | E   |
| 7   | [`tsc -b` ignores `--generateTrace`](#7-tsc--b-ignores---generatetrace)                                                   | reproduced      | running it         | yes               | F   |
| 8   | [old types files stay behind](#8-old-types-files-stay-behind)                                                             | reproduced      | TypeSlayer         | yes               | G   |
| 9   | [`processTypeReferenceDirective` measures nothing](#9-processtypereferencedirective-measures-nothing)                     | reproduced      | reading the source | yes               | H   |
| 10  | [arguments that got lost while loading files](#10-arguments-that-got-lost-while-loading-files)                            | from the source | reading the source | yes               | H   |
| 11  | [one file can have two threads](#11-one-file-can-have-two-threads)                                                        | from the source | reading the source | yes               | I   |
| 12  | [parallel work on the main thread](#12-parallel-work-on-the-main-thread)                                                  | from the source | reading the source | yes               | -   |
| 13  | [the legend can point to a file that doesn't exist](#13-the-legend-can-point-to-a-file-that-doesnt-exist)                 | from the source | reading the source | yes               | -   |

- **reproduced** means that it was seen in real output. **from the source** means that it follows from reading the code, but nobody has watched it go wrong.
- the numbers and letters are only for this file. don't use them upstream.

## how to split it up

| PR  | bugs  | files                                                         | size  | depends on | notes                                                                                            |
| --- | ----- | ------------------------------------------------------------- | ----- | ---------- | ------------------------------------------------------------------------------------------------ |
| A   | 1     | `tsoptions/commandlineparser.go`                              | small | -          | a crash, and a clear regression. **start here.**                                                 |
| B   | 2     | `checker/checker.go`                                          | small | -          | not about traces: valid on its own, and the most interesting one for people who don't use traces |
| C   | 3     | `tracing/tracing.go` (`StopTracing`)                          | small | -          | also leaves a complete trace behind if the compiler dies while it's writing the types            |
| D   | 4     | `tracing/tracing.go` (`getLocation`)                          | small | -          | changes all 6 trace baselines                                                                    |
| E   | 5, 6  | `checker/checker.go`, `checker/relater.go`, `checker/flow.go` | small | B          | touches the same `if` as B. ask what they want to have in there first                            |
| F   | 7     | `execute/build/*`, `execute/tsc.go`, `tracing/tracing.go`     | large | A, C       | more of a feature. needs a design that a maintainer agrees with                                  |
| G   | 8     | `tracing/tracing.go` (`StartTracing`)                         | small | -          | it's debatable if this is a bug, because the legend is right. deletes files, so be careful       |
| H   | 9, 10 | `compiler/fileloader.go`, `compiler/filesparser.go`           | small | -          | ask if they'd rather remove these events                                                         |
| I   | 11    | `compiler/program.go`, `compiler/emitter.go`                  | small | -          | prove that it happens first (there's a way to do that on Linux)                                  |

- **A, B, C, D, H and I can be done in parallel**, in separate worktrees. they don't touch the same functions.
- C, D, F and G are all in `tracing/tracing.go`, but in different functions. git can merge C, D and G in any order. conflicts are only likely in the tests, if everyone adds theirs at the end of `tracing_test.go`.
- D changes the baselines in `tsc/testdata/baselines/reference/tsc/generateTrace`, and C, E and I add new ones there. never merge those by hand: rebase, run the tests, and accept them again.
- **12 and 13 have no PR on purpose.** they've never been seen to go wrong. leave them alone unless you can reproduce them.
- if a maintainer only wants a few, then A, B, C and D are the ones to do.

work that's going on upstream (as of 2026-12-28):

- [#65485](https://github.com/microsoft/TypeScript/issues/65485) (open, has a milestone): programs that are made with the API don't write traces. somebody said in the comments that they're working on it. it's the same kind of change as F, so look at what they've done first.
- [#64729](https://github.com/microsoft/TypeScript/pull/64729) (open): removes identical object literal types before `removeSubtypes` runs. it's in `checker.go` as well, but not in the same lines as B. the types in the example of B aren't identical, so it shouldn't make a difference.
- [#65568](https://github.com/microsoft/TypeScript/issues/65568) (fixed): the compiler ran out of memory while it was writing the types. good background for C.

## setup

for the compiler you need **Go 1.27**, **Node.js 24** and npm.

```bash
git clone https://github.com/microsoft/TypeScript.git
cd TypeScript
npm ci
npx hereby build                                          # makes built/local/tsc
go -C ./tsc test ./internal/tracing                       # unit tests of the trace writer
go -C ./tsc test -run TestGenerateTrace ./internal/execute/tsctests # trace baselines
go -C ./tsc test ./internal/tsoptions                     # command line parsing
go -C ./tsc test -run='TestLocal/<test name>' ./internal/testrunner # one compiler test
npx hereby baseline-accept                                # after looking at the differences!
```

before a PR:

```bash
npx hereby validate --all
npx hereby tidy
git diff --exit-code
```

- commit the failing test (with its wrong baseline) first and the fix after that, so that reviewers can see what the fix changes.
- use the PR description from `AGENTS.md`, and not your own. it asks for the issue, the model, how the human was involved, an analysis and the fix.
- commit messages and PR titles are plain descriptions over there. the rule about lyrics is only for the TypeSlayer repo.
- don't add anything to `tsc/CHANGES.md`, and don't remove assertions or panics.

to compare versions, all of the examples below use this:

```bash
mkdir trace-bugs && cd trace-bugs && npm init -y
npm i typescript@7.1.2 typescript-6@npm:typescript@6.0.3
printf '#!/bin/sh\nexec node "%s/node_modules/typescript/lib/tsc.js" "$@"\n' "$PWD" > tsc7
printf '#!/bin/sh\nexec node "%s/node_modules/typescript-6/lib/tsc.js" "$@"\n' "$PWD" > tsc6
chmod +x tsc7 tsc6
```

and, unless it says something else, this `tsconfig.json` with the code in `src/a.ts`:

```json
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true,
    "skipLibCheck": true,
    "target": "es2022",
    "module": "esnext",
    "moduleResolution": "bundler",
    "types": []
  },
  "include": ["src"]
}
```

### how traces work

- `startTracingIfNeeded` ([`execute/tsc.go:28`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/execute/tsc.go#L28)) starts a trace, and passes it on with `ProgramOptions.Tracing`. `stopTracing` finishes it.
- it writes `trace.json` (events), one `types_<checker>.json` for every checker, and `legend.json` (which files belong together).
- `Push(…, true)` writes a `B` and an `E` event. `Push(…, false)` writes one `X` event, but only if it crosses a boundary of 10 ms: most of the short ones aren't in the trace. `Instant` writes an `I` event.
- every event has a thread (`tid`). it's picked by `traceThreadKeyFromArgs`: the checker if there's a `checkerId`, else the first path in the arguments, else the main thread.
- in tests the timestamps are a counter (`deterministic`), and **`X` events are never written**. so you can't test 9, 10 and 12 with baselines.
- if you add a trace test to `TestGenerateTrace` ([`execute/tsctests/tsc_test.go:5332`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/execute/tsctests/tsc_test.go#L5332)), use `--singleThreaded` like the others do, or the output isn't stable.

---

## 1. `tsc -b` crashes on relative paths

`tsc -b --generateTrace trace` panics. so does `tsc -b --pprofDir profile`, and probably every other option with a path that works with `-b`. absolute paths don't crash, and neither does `tsc -p` with a relative path.

```bash
mkdir build && cd build && mkdir a && echo 'export const a = 1;' > a/a.ts
echo '{ "compilerOptions": { "composite": true, "types": [], "rootDir": ".", "outDir": "dist" }, "files": ["a.ts"] }' > a/tsconfig.json
echo '{ "files": [], "references": [{ "path": "a" }] }' > tsconfig.json
../tsc7 -b --generateTrace trace
```

- **6.0.3:** exit code 0, and it makes `trace`.
- **7.1.2:** exit code 2, and this:

```
panic: path must be rooted and normalized: trace
…tspath.RootedPathFromNormalized                 tspath/rooted_path.go:79
…tsoptions.parseDirectoryName                    tsoptions/parsinghelpers.go:82
…tsoptions.parseCompilerOptions                  tsoptions/options_generated.go:258
…tsoptions.ParseBuildCommandLine                 tsoptions/commandlineparser.go:77
```

**cause:** `ParseCommandLine` makes all the paths absolute with `convertToOptionsWithAbsolutePaths` before it parses the options. `ParseBuildCommandLine` ([`tsoptions/commandlineparser.go:74`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tsoptions/commandlineparser.go#L74)) doesn't. that was harmless until paths got their own types in [#64159](https://github.com/microsoft/TypeScript/pull/64159) (2026-10-02), because `parseDirectoryName` panics if the path isn't absolute.

**idea:** do the same thing in `ParseBuildCommandLine`:

```go
options := convertToOptionsWithAbsolutePaths(parser.options.Clone(), CommandLineCompilerOptionsMap, currentDirectory)
compilerOptions := &core.CompilerOptions{}
for key, value := range options.Entries() {
```

keep `Raw: parser.options` as it is. that's why it needs the `Clone()`, and `ParseCommandLine` does it like that as well. don't remove the panic.

**test:** `TestParseBuildCommandLine` ([`tsoptions/commandlineparser_test.go:609`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tsoptions/commandlineparser_test.go#L609)), with a relative `--generateTrace` and a relative `--pprofDir`. check that the option is absolute, and that nothing panics.

**good to know:** without the panic, `--generateTrace` still does nothing with `-b`. that's bug 7. `--pprofDir` works after this.

## 2. the estimate of `removeSubtypes` is rounded down too early

this is a bug in the checker, and not in the trace: 7.1.2 accepts code that 6.0.3 has an error for.

[`checker/checker.go:27022`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/checker.go#L27022), and the same thing in 6.0.3:

```go
estimatedCount := (count / (length - i)) * length // Go: these are integers
if estimatedCount > 1000000 {
```

```ts
const estimatedCount = (count / (len - i)) * len;
if (estimatedCount > 1000000) {
```

in Go, `count / (length - i)` is rounded down before it's multiplied. an estimate that should be just above the limit ends up below it.

**reproduce:** a union of 4,000 types, where the last 371 are subtypes of the first one:

```js
// node generate.js > src/a.ts
const range = (length, map) => Array.from({ length }, (_, i) => map(i));
const types = [
  ...range(3629, i => `{ k: ${i} }`),
  ...range(371, i => `{ k: 0; x: ${i} }`),
];
console.log(`type Union = ${types.join(" | ")};
declare const u: Union;
export const list = [u, u];`);
```

- **6.0.3:** `src/a.ts(3,21): error TS2590: Expression produces a union type that is too complex to represent.`
- **7.1.2:** no errors.

why these numbers: it goes through the types from the last to the first. the 371 subtypes are each removed after 1 check, and all the others need 3,628. so it gets to check 100,000 when it's at type 399 from the end. 100,000 / 399 × 4,000 = 1,002,506, which is too much. but 100,000 / 399 = 250.6 is rounded to 250, and 250 × 4,000 = 1,000,000 is not.

it takes longer too, because it does all the work that it should have refused. with 9,012 and 988 types (the same idea, with 10,000 in total) 7.1.2 needs 2.7 s without an error, and 6.0.3 stops after 0.6 s with one.

**idea:** calculate it like 6.0.3 does:

```go
estimatedCount := int(float64(count) / float64(length-i) * float64(length))
```

better: compare the `float64` with the limit, and only convert it to an `int` for the trace, so that 1,000,000.5 counts as too much as well. `count * length / (length - i)` works too, but it can overflow where `int` has 32 bits.

**test:** a compiler test in `tsc/testdata/tests/cases/compiler/` with the output of the script above (57 KB). upstream may not like the size of its baselines (every type is written to `.types`), so use `// @noTypesAndSymbols: true`. check that existing baselines don't change: code that's just above the limit gets an error back.

**don't change** the limits themselves (100,000 and 1,000,000), or the order of the checks.

## 3. writing the types adds events to the trace

`StopTracing` ([`tracing/tracing.go:442`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tracing/tracing.go#L442)) writes the types files first, and closes the trace after that. writing the types calls `Display()`, which calls `TypeToString`, which can make the checker do work that it hadn't done yet. the events of that work end up in the trace, although they have nothing to do with checking the project.

**reproduce:**

```ts
// src/lib.d.ts
type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export declare const z: { x: `${D}${D}${D}${D}${D}${D}` };

// src/a.ts
import { z } from "./lib";
export const q = z;
```

```bash
./tsc7 --generateTrace t7; echo $?; grep -c checkCrossProductUnion_DepthLimit t7/trace.json
./tsc6 --generateTrace t6; echo $?; grep -c checkCrossProductUnion_DepthLimit t6/trace.json
```

- **6.0.3:** exit code 0, no errors, 0 events.
- **7.1.2:** exit code 0, no errors, **1 event**. it's the last one in the file, after everything has ended:

```json
{"pid":1,"tid":1,"ph":"E","cat":"emit","ts":62944.345,"name":"emit"},
{"pid":1,"tid":5,"ph":"I","cat":"checkTypes","ts":64819.675,"name":"checkCrossProductUnion_DepthLimit","s":"g","args":{"checkerId":3,"size":1000000}}
```

**for TypeSlayer:** it shows a limit that was never hit while checking the project, and it can't tell the difference.

**cause:** the comment in `StopTracing` says that the types have to be written before it takes the lock, because `Display()` can call `Push` and would wait for itself. that's right, but it doesn't mean that the trace has to stay open. 6.0.3 closes the trace first, and then writes the types.

**idea:** close the trace first, and give the lock back before writing the types:

1. take the lock, write what's left of the trace and the `]`, set `traceStarted` to `false`, give the lock back.
2. write the types of every checker.
3. write the legend.

`Push`, `Instant` and the functions that `Push` returns all check `traceStarted` before they do anything (and again after they get the lock), so nothing is written and nothing waits for itself in step 2.

this has one more advantage. if the compiler dies in step 2, `trace.json` is complete. in [#65568](https://github.com/microsoft/TypeScript/issues/65568) it ran out of memory there, and one of the complaints was that `trace.json` was cut off.

**look out for:** what's returned when both the trace and the types have an error. today a failing `DumpTypes` returns before the trace is closed.

**test:** in `tracing/tracing_test.go`, with a fake `TracedType` that calls `tr.Instant(…)` in its `Display()`. check that the event isn't in `trace.json`, and that the test finishes. also add the example above to `TestGenerateTrace`. the existing baselines shouldn't change.

## 4. paths in the types files are always lowercase

`src/SubDir/MyFile.ts` is `src/subdir/myfile.ts` in `types_0.json`, even on a file system where that's not the same file. `trace.json` has the right one.

**reproduce:** `mkdir src/SubDir && echo 'export interface CamelCase { a: string }' > src/SubDir/MyFile.ts`

```bash
./tsc7 --generateTrace t7; grep -ohi 'subdir/myfile.ts' t7/types_*.json | sort -u # subdir/myfile.ts
./tsc6 --generateTrace t6; grep -ohi 'subdir/myfile.ts' t6/types.json | sort -u   # SubDir/MyFile.ts
```

**it's visible in upstream's own baselines.** [`generateTrace-generates-types-file.js`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/testdata/baselines/reference/tsc/generateTrace/generateTrace-generates-types-file.js) says `useCaseSensitiveFileNames::true`, and it has `/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts` in `trace.json` and `/home/src/tslibs/ts/lib/lib.es2026.full.d.ts` in `types_0.json`.

**for TypeSlayer:** opening the file of a type in an editor doesn't work on Linux when there's an uppercase letter anywhere in its path, and the paths in the types and the trace can't be compared.

**cause:** `getLocation` ([`tracing/tracing.go:758`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tracing/tracing.go#L758)):

```go
Path: tspath.CaseInsensitive.PathKey(tspath.RootedPath(file.FileName())).AsString(),
```

it has been like this since the first version of [typescript-go#2914](https://github.com/microsoft/typescript-go/pull/2914), where it was `tspath.ToPath(file.FileName(), "", false)`. the `false` means "not case-sensitive". 6.0.3 uses `file.path`, which is only lowercase if the file system isn't case-sensitive.

**idea:** use the real name everywhere: `Path: file.FileName().AsString()`. that's better than 6.0.3 on macOS and Windows too, and it makes the types files agree with `trace.json`. the alternative that stays closest to 6.0.3 is `string(file.PathKey())`. ask which one they prefer. check that `tspath` is still used in that file.

**test:** the 6 baselines in `tsc/testdata/baselines/reference/tsc/generateTrace` all change from `/ts/lib/` to `/TS/Lib/`, and nothing else in them should.

## 5. `checkTypeRelatedTo_DepthLimit` always has a depth of 0

`depth` and `targetDepth` are read after the comparison has returned, so the stacks are empty again. 6.0.3 has the same bug, so this one has always been there.

**reproduce:**

```ts
type N = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
type Big<P extends string> = `${P}${N}${N}${N}${0 | 1}`;
type A = Big<"a">;
type B = Big<"a"> | Big<"q">;
declare let o1: { [K in A]: { k: K } }[A];
export let o2: { [K in B]: { k: K } | { z: K } }[B] = o1;
```

both versions give a TS2859 error (after about 5 seconds), and:

```json
"name":"checkTypeRelatedTo_DepthLimit","s":"g","args":{"checkerId":3,"depth":0,"sourceId":9231,"targetDepth":0,"targetId":21237}
```

**cause:** [`checker/relater.go:398`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/relater.go#L398) uses `len(r.sourceStack)` and `len(r.targetStack)` after `r.isRelatedToEx(…)` is done.

**idea:** remember the depths where the overflow happens. there's only one place that does `r.overflow = true` ([`checker/relater.go:3244`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/relater.go#L3244)). a `Relater` is used more than once, but `putRelater` clears every field that it doesn't mention, so new fields are reset by themselves.

**test:** the example in `TestGenerateTrace`. it takes a few seconds, so try to find a smaller one, or ask if it needs a test at all.

## 6. limits don't say which types they're about

these events used to have the types that caused them, which was the most useful thing about them:

| event                               | 6.0.3                            | 7.1.2            | where                                                                                                                                                      |
| ----------------------------------- | -------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `removeSubtypes_DepthLimit`         | `typeIds`                        | `estimatedCount` | [`checker/checker.go:27025`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/checker.go#L27025) |
| `checkCrossProductUnion_DepthLimit` | `typeIds`, `size`                | `size`           | [`checker/checker.go:27731`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/checker.go#L27731) |
| `recursiveTypeRelatedTo_DepthLimit` | `sourceIdStack`, `targetIdStack` | -                | [`checker/relater.go:3287`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/relater.go#L3287)   |
| `getTypeAtFlowNode_DepthLimit`      | `flowId`                         | `depth`          | [`checker/flow.go:122`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/checker/flow.go#L122)           |

everything else that these events have is the same (`recursiveTypeRelatedTo_DepthLimit` still has `sourceId`, `targetId` and the depths).

**reproduce:** each of these gives one of the events in both versions.

```ts
// checkCrossProductUnion_DepthLimit, and a TS2590 error
type D = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
export type T = `${D}${D}${D}${D}${D}${D}`;
```

```ts
// recursiveTypeRelatedTo_DepthLimit, no error
interface A<T> {
  x: A<{ v: T }>;
  y: T;
}
interface B<T> {
  x: B<{ v: T }>;
  y: T;
}
declare const a: A<string>;
export const b: B<string> = a;
```

```js
// node generate.js > src/a.ts: removeSubtypes_DepthLimit, and a TS2590 error
const types = Array.from({ length: 1100 }, (_, i) => `{ p${i}: string }`);
console.log(`type Union = ${types.join(" | ")};
declare const u: Union;
export const list = [u, u];`);
```

```js
// node generate.js > src/a.ts: getTypeAtFlowNode_DepthLimit, and a TS2563 error
const lines = Array.from(
  { length: 2100 },
  (_, i) => `if (x === ${i}) y = ${i};`,
);
console.log(`export function f(x: string | number) {
let y: string | number = x;
${lines.join("\n")}
return y;
}`);
```

**for TypeSlayer:** `removeSubtypes`, `checkCrossProductUnion` and `getTypeAtFlowNode` are only a number now, without a way to find out where it happened.

**idea:** add the ids back, in addition to what's there now (`typeIds`, `sourceIdStack` and `targetIdStack`). only make those lists inside of the `if tr := …; tr != nil`, so that it costs nothing without a trace.

`getTypeAtFlowNode_DepthLimit` is different. `flowId` was only a counter that started at 1 (it's `1` in 6.0.3 for the example above), so don't bring that back. `depth` isn't useful either: it's always 2,000, because that's the condition for writing the event. what would help is the location of the reference (`f.reference`), with `path`, `pos` and `end`, like `checkExpression` has. that's new, so ask first.

**look out for:** B changes the code right above the first event. do this one after B, or base it on that branch. `typeIds` can have thousands of ids: that was already so in 6.0.3.

**test:** the first two examples in `TestGenerateTrace`.

## 7. `tsc -b` ignores `--generateTrace`

with an absolute path (a relative one crashes: that's bug 1), it doesn't write anything and doesn't say so either. the same goes for `generateTrace` in the `tsconfig.json` of a project.

**reproduce:** the project of bug 1, and `../tsc7 -b --generateTrace "$PWD/trace"`

- **6.0.3:** a `trace.<pid>-<n>.json` and a `types.<pid>-<n>.json` for every project that's built, and one `legend.json` with all of them.
- **7.1.2:** exit code 0, no output, no directory.

**cause:** only the normal compilations in [`execute/tsc.go`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/execute/tsc.go#L28) call `startTracingIfNeeded`. `BuildTask.compileAndEmit` makes its program without `Tracing` ([`execute/build/buildtask.go:273`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/execute/build/buildtask.go#L273)), and calls `EmitAndReportStatistics` without it a few lines later.

**this needs a decision first**, because `-b` can build several projects at the same time now, and `Tracing` writes to files with fixed names (`trace.json`, `types_<n>.json` and `legend.json`):

- a trace per project, with a number in the file names (what 6.0.3 does), and a legend that's shared. the legend has to be written once, at the end, and has to stay correct when projects finish in a different order.
- a directory per project.
- or, as the smallest step: say that it isn't supported, instead of ignoring it.

don't start with this without an issue where somebody has picked one. look at what happened with [#65485](https://github.com/microsoft/TypeScript/issues/65485) too, which has the same question for the API.

(`build.host.Trace` panics with "does not support tracing". that's about `--traceResolution`, and has nothing to do with this.)

## 8. old types files stay behind

**reproduce:**

```bash
./tsc7 --generateTrace t --checkers 4; ls t # legend.json trace.json types_0.json types_1.json types_2.json types_3.json
./tsc7 --generateTrace t --checkers 1; ls t # the same, but only types_0.json is new
```

`types_1.json`, `types_2.json` and `types_3.json` are from the first run, next to a trace that has nothing to do with them. `legend.json` is right: it only lists `types_0.json`. in 6.0.3 there's only one types file, which is overwritten.

**for TypeSlayer:** it removes them itself before it runs the compiler. tools that read all the `types_*.json` files, instead of the legend, mix up two runs.

**idea:** remove them in `StartTracing` ([`tracing/tracing.go:152`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tracing/tracing.go#L152)), with `GetAccessibleEntries` and `Remove` of `vfs.FS`. only files directly in the trace directory, and only when the name is exactly `types_<number>.json`: people point `--generateTrace` at all kinds of directories. `Remove` deletes directories with everything in them, so make sure that it's a file.

**test:** in `tracing/tracing_test.go`: start with a `types_3.json`, a `types_x.json` and a `types.json`, and check that only the first one is gone.

## 9. `processTypeReferenceDirective` measures nothing

this event always takes about 0 ms. events that short aren't written, so it never shows up: not even with 60 packages in `node_modules/@types` and `"types": ["*"]` (0 times in 3 runs, while `processTypeReferences`, which is around it, was there every time).

**cause:** in both places ([`compiler/fileloader.go:323`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/fileloader.go#L323) and [`:817`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/fileloader.go#L817)), it starts after `ResolveTypeReferenceDirective` has returned. it was like that in 6.0.3 too, but there it was around the loading of the file. now that's done later, by another task, so there's nothing left to measure.

**idea:** there are two options, so ask:

- remove it. the time is already in `processTypeReferences` and `resolveTypeReferenceDirectiveNamesWorker`, and the loading is in `findSourceFile`.
- start it before `ResolveTypeReferenceDirective`, so that it measures that. `hasResolved` isn't known yet at that point, and `Push` makes a copy of the arguments, so you can't add it later without changing how `Push` works.

**test:** not possible with baselines, because `X` events aren't written in tests.

## 10. arguments that got lost while loading files

| event                   | 6.0.3                                         | 7.1.2      | where                                                                                                                                                            |
| ----------------------- | --------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `findSourceFile`        | `fileName`, `fileIncludeKind`, `isDefaultLib` | `fileName` | [`compiler/filesparser.go:78`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/filesparser.go#L78)   |
| `processTypeReferences` | `count`                                       | -          | [`compiler/filesparser.go:222`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/filesparser.go#L222) |

`fileIncludeKind` says why a file is in the program (`"Import"`, `"LibReferenceDirective"`, …), which is nice to have if you want to know where all those files come from.

**idea:** a `parseTask` has an `includeReason` with a `kind` and `isDefaultLib`. `fileIncludeKind` is a number in Go, and it was a name in 6.0.3. check that `includeReason` is never `nil` there. several files can include the same one, so this is only one of the reasons, like it was in 6.0.3. the names of the automatic type directives are only known inside of `resolveAutomaticTypeDirectives`, so `count` isn't available where the event starts.

nobody has asked for this. it's only worth it together with bug 9.

## 11. one file can have two threads

`bindSourceFile`, `emit`, `emitPrint` and `transformNodes` use `PathKey()` for their `path`. all the other events use the real file name. on file systems that aren't case-sensitive, `PathKey()` is lowercase. the thread of an event depends on its path, so the same file is split over two threads as soon as there's an uppercase letter in its path (`/Users/…`, for example).

**where:** [`compiler/program.go:673`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/program.go#L673), and [`compiler/emitter.go`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/compiler/emitter.go#L51), lines 51, 63, 87 and 97. `refPath` in `compiler/fileloader.go:817` uses `t.path`, which has the same problem, but it isn't used to pick a thread.

**reproduce:** this hasn't been done yet. you don't need macOS or Windows: `tscInput` in `execute/tsctests` has `ignoreCase: true` ([`runner.go:41`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/execute/tsctests/runner.go#L41)). copy the first case of `TestGenerateTrace`, add that, and look at the baseline. if this is right, `createSourceFile` and `bindSourceFile` of `/home/src/tslibs/TS/Lib/lib.es2026.full.d.ts` have a different `tid` and a different `path`.

**idea:** use `file.FileName()` in those five places. `traceThreadKeyFromArgs` accepts both a `string` and a `RootedFilePath`.

**test:** the case that you made to reproduce it. the 6 existing baselines are case-sensitive, so they shouldn't change.

## 12. parallel work on the main thread

`resolveLibrary` and `processTypeReferenceDirective` have no argument that's in `traceThreadArgKeys` ([`tracing/tracing.go:105`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tracing/tracing.go#L105)), so they're put on the main thread, although they can run in parallel with each other. `X` events on the same thread have to be nested. if two of them overlap only partly, trace viewers show them wrong.

it wasn't seen in 6 runs, because these events are usually too short to be written. **don't open anything for this without a trace where it goes wrong.** if you do find one: `resolveLibrary` has its path in `resolveFrom`, and `processTypeReferenceDirective` could get a `containingFileName`.

## 13. the legend can point to a file that doesn't exist

`DumpTypes` ([`tracing/tracing.go:504`](https://github.com/microsoft/TypeScript/blob/89f33179f4362995cc4a9d523e49493f52127b31/tsc/internal/tracing/tracing.go#L504)) returns early if a checker has no types, but `legend.json` still lists its `types_<n>.json`.

it doesn't seem possible with the real compiler, because every checker makes the built-in types: with 8 checkers for 1 file, all 8 files were there. it's only worth mentioning if you're changing `StopTracing` or `DumpTypes` anyway.

---

## not bugs

these are different from 6.0.3 too, but they're fine or were changed on purpose. **don't open anything for these.**

- **`pos` and `end` are byte offsets.** in `trace.json` they count UTF-8 bytes now, and in 6.0.3 they counted UTF-16 code units. it's on the [list of intentional changes](https://github.com/microsoft/TypeScript/blob/v7.1.2/tsc/CHANGES.md) ("Node positions use UTF8 offsets"). the lines and characters in the types files are still UTF-16.
- **`emitJsFileOrBundle` and `emitDeclarationFileOrBundle` are on another thread than their `emit`.** the first ones use the path of the output, and `emit` uses the path of the source file. [#65468](https://github.com/microsoft/TypeScript/pull/65468) did that on purpose, and there's a test for it (`TestTypedEmitPathsUseFileThreads`).
- **`emitBuildInfo` has no `buildInfoPath`.** the code of 6.0.3 has that argument, but it was always empty in the traces that were checked.
- **there's one types file for every checker**, and types of different checkers can have the same id. that's what `checkerId` is for ([typescript-go#3703](https://github.com/microsoft/typescript-go/pull/3703)).
- **unions, intersections and template literal types have no `display`.** 6.0.3 didn't have it either. 7.0 did, and that used too much memory ([#65685](https://github.com/microsoft/TypeScript/pull/65685)).
- **locations in the types files start at the first token** of a declaration, and not at the whitespace and comments in front of it.
