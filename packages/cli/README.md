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

The exit code is 0 if everything is fine, 1 if there's something wrong with the types, and 2 if the project couldn't be checked. Type errors don't change it, because `tsc` is there for those. A tsconfig that only refers to other projects makes it check all of those, and `check packages/a packages/b` checks several.

- `--allow <limit>` accepts one of the limits
- `--json` is for scripts
- `--trace <directory>` uses what `tsc --generateTrace` already made, so that CI doesn't have to run the compiler twice

### On GitHub

```yaml
name: Types

on:
  pull_request:
  push:
    branches: [main] # what the pull requests are compared with

permissions:
  contents: read
  pull-requests: write # to comment

jobs:
  types:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npm ci
      - uses: dimitropoulos/typeslayer@v0
        with:
          max-increase: 10% # optional: fail if type checking is more than 10% more work than on main
```

It shows the limits next to the code, and comments on the pull request if type checking became a lot more or less work, with where the types are from. [action.yml](https://github.com/dimitropoulos/typeslayer/blob/main/action.yml) has all of the options. It keeps what it finds on the main branch in the cache of GitHub Actions, so the first pull request has nothing to compare with. One from a fork can't get a comment, but the same report is in the summary of the job.

### On GitLab

```yaml
include:
  - remote: https://raw.githubusercontent.com/dimitropoulos/typeslayer/v0/ci/gitlab/templates/typeslayer.yml
    inputs:
      options: "--max-increase 10%" # optional
```

What it finds is in the merge request, as Code Quality. To get comments too, make an access token with the scope `api`, and save it as the CI/CD variable `TYPESLAYER_GITLAB_TOKEN`. [The template](https://github.com/dimitropoulos/typeslayer/blob/main/ci/gitlab/templates/typeslayer.yml) has the other inputs, for example to install the dependencies with something else than `npm ci`.

### Everywhere else

Save the results once, and compare with them later:

```bash
typeslayer-cli check --save typeslayer-baseline.json
typeslayer-cli check --baseline typeslayer-baseline.json --only-new --max-increase 10%
```

- `--only-new` doesn't fail for the limits that are in the baseline too. That's for a project that has some already.
- `--max-increase 10%` fails if there are more than 10% more instantiations, which are how often the compiler filled in a generic type. They're the best measure of how much work it is, and always the same for the same code, so a busy computer can't make it fail. `types=10%`, `memory=10%` and `check-time=30%` work too, also together. An increase that nobody would notice doesn't count: 1,000 instantiations or types, 10 MB, or 0.1 seconds.
- `--markdown <file>` writes a report for people
- `--comment` puts it on the pull request, on GitHub (with `GITHUB_TOKEN`) and GitLab (with `TYPESLAYER_GITLAB_TOKEN`), and updates it the next time
- `--annotate` shows the problems next to the code on GitHub, and `--code-quality <file>` does that for GitLab

The baseline doesn't depend on the computer, so it can be in the repository too. Save it again after upgrading TypeScript, because that changes the numbers.

### The limits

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
