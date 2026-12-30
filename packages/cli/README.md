# TypeSlayer for the command line

Finds out why type checking a TypeScript project is slow, and fails your CI when the compiler gives up on a type without telling you.

It can do everything that [TypeSlayer's MCP server](https://github.com/dimitropoulos/typeslayer#readme) can, for people and for scripts. It works with TypeScript 7.1 and newer, and it never sends analytics.

```bash
npx @typeslayer/cli benchmark
```

Or add it to a project with `npm install --save-dev @typeslayer/cli`, and use it as `typeslayer-cli`. There are binaries for Linux (x64), macOS (arm64) and Windows (x64).

## Find out what's slow

```bash
typeslayer-cli benchmark
```

That type checks the project in this directory with its own compiler, and says where the time goes, which types are the likely cause, and what to do about it. Run it again after a change, and it compares the two.

After that, these are about the last benchmark:

| Command                             | What it shows                                                       |
| ----------------------------------- | ------------------------------------------------------------------- |
| `inspect <file, file:line or type>` | Everything about one thing                                          |
| `awards [category]`                 | The largest types, and the ones that are used the most              |
| `treemap [directory]`               | How long every directory and file took                              |
| `query <sql>`                       | Anything else about the trace and the types, in SQL                 |
| `open [page]`                       | The type graph, the treemap and the rest, in the TypeSlayer app     |
| `bug-report`                        | Makes a zip file of it, to share with someone else. Nothing is sent |

And these work without one:

| Command                     | What it does                                                               |
| --------------------------- | -------------------------------------------------------------------------- |
| `find-projects [--measure]` | Lists the projects in a monorepo, with the slowest ones first              |
| `guide [topic]`             | Explains what makes types slow, and which fixes were measured to help      |
| `feedback`                  | Tells us how it went. You see the text first, and it asks before it's sent |

`typeslayer-cli help <command>` has the options.

## In CI: `check`

```bash
typeslayer-cli check
```

The compiler has limits on how deep and how large types can be. When it hits one, it gives up and carries on with a type that's wrong, and that's easy to miss: a `@ts-expect-error` hides it, and one of the limits doesn't have an error at all. `check` finds all of them:

```
tsconfig.json: the compiler gave up once.
It doesn't report an error, so that's easy to miss.

somewhere in src/routes.ts
  checkCrossProductUnion (size: 1,000,000)
  This means that a template literal or intersection of unions would have more than 100,000 combinations.
  Don't multiply the unions with each other. Check the parts separately, or use `string` for one of them.
```

The exit code is 0 if everything is fine, 1 if the compiler gave up on something, and 2 if the project couldn't be checked. Type errors don't change it, because `tsc` is there for those. A tsconfig that only refers to other projects makes it check all of those.

- `--allow <limit>` accepts one of the limits
- `--json` is for scripts
- `--trace <directory>` uses what `tsc --generateTrace` already made, so that CI doesn't have to run the compiler twice

| Limit                                | What the compiler says                                                 | Fails the check |
| ------------------------------------ | ---------------------------------------------------------------------- | --------------- |
| `checkCrossProductUnion`             | TS2590, "too complex to represent"                                     | yes             |
| `removeSubtypes`                     | TS2590, "too complex to represent"                                     | yes             |
| `checkTypeRelatedTo`                 | TS2859, "Excessive complexity comparing types"                         | yes             |
| `getTypeAtFlowNode`                  | TS2563, "too large for control flow analysis"                          | yes             |
| `instantiateType`                    | TS2589, "excessively deep and possibly infinite", or TS5114 and TS5115 | yes             |
| `typeRelatedToDiscriminatedType`     | nothing: it assumes that the types don't match                         | yes             |
| `recursiveTypeRelatedTo`             | nothing: it assumes that the types match                               | with `--strict` |
| `traceUnionsOrIntersectionsTooLarge` | nothing: it carries on, but this is slow                               | with `--strict` |

The last two are a normal part of comparing types. Every project that uses something like Zod has a lot of the first one.

## Instead of `@typescript/analyze-trace`

```bash
tsc --generateTrace traces
typeslayer-cli analyze-trace traces
```

This finds the same hot spots as [Microsoft's analyze-trace](https://github.com/microsoft/typescript-analyze-trace), with the same thresholds: `--forceMillis` and `--skipMillis` work here too. The output is always JSON, made for scripts, and its shape is different. It's for TypeScript 7.1 and newer, and for one project at a time.

It finds more:

- **Every limit of the compiler that was hit**, with the file and often the line. The original leaves these out.
- **Packages that are there more than once**, also in the traces of TypeScript 7.1
- How long it took to parse, bind and check the files
- Where all packages are that were used
- Which checker a type belongs to. TypeScript 7 has several, and the same id means another type in each of them.
- A warning if the trace isn't complete, for example because the compiler ran out of memory

### How fast it is

Both tools on the same files, with `--forceMillis=50 --skipMillis=10`. They found the same number of hot spots every time.

| Trace                      | Hot spots | `@typescript/analyze-trace` | `typeslayer-cli`   |
| -------------------------- | --------- | --------------------------- | ------------------ |
| 3 MB, with types           | 182       | 4.18 s, 378 MB              | **0.14 s, 14 MB**  |
| 3 MB, `--no-expandTypes`   | 182       | 0.28 s, 69 MB               | **0.03 s, 12 MB**  |
| 52 MB, `--no-expandTypes`  | 3,640     | 2.13 s, 156 MB              | **0.38 s, 32 MB**  |
| 519 MB, `--no-expandTypes` | 36,400    | 18.83 s, 573 MB             | **3.86 s, 233 MB** |

The memory is the most that one process used. The first trace is of TypeSlayer's own app, with 69 MB of types. The larger ones are the same events 20 and 200 times. With types it isn't exactly the same work: the original follows them further, and `typeslayer-cli` stops after two steps and 1,000 types per checker.

This was version 0.11.1 of the original on Node.js 24, on a Threadripper 2950X with Linux. To run it yourself, in the repository of TypeSlayer:

```bash
cargo build --profile cli --package typeslayer_cli
node packages/cli/benchmarks/compare.ts <traces> target/cli/typeslayer-cli <path of analyze-trace/bin/analyze-trace> --no-expandTypes --forceMillis=50 --skipMillis=10
```
