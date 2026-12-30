# How to read a trace

A trace is a list of what the compiler did, when, and for how long. Things happen inside other things: a comparison is a part of an expression, and that's a part of a file.

- `dur_ms` is all of the time, with everything inside it. `self_ms` is without that. Adding up `dur_ms` counts the same time more than once, so add up `self_ms`, or stay at one level.
- **Small things aren't in it.** The compiler only writes down expressions, comparisons and so on that took a while. Something that isn't in the trace isn't slow by itself, but many of them together can be. Then the file takes much longer than everything inside it.
- Parsing and binding happen in parallel, so those times overlap.
- Tracing makes the compiler a bit slower. The times at the top of a report are from runs without it.
- The first use pays. If a file is the first one that needs an expensive type, then it gets the time, and the others get the result for free. So a fix in one file can seem to move the time to another one.

## The events

| `name`                                       | What it is                                                 | When it takes long                                                           |
| -------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `checkSourceFile`                            | Checking one file                                          | See what's inside                                                            |
| `checkExpression`                            | Working out the type of an expression                      | A call to something generic, or a large literal                              |
| `checkVariableDeclaration`                   | The same, for a variable                                   | It has no type of its own                                                    |
| `checkDeferredNode`                          | The body of a function, which is checked later             | See what's inside                                                            |
| `structuredTypeRelatedTo`                    | "Is `source_id` assignable to `target_id`?"                | Both are large and don't have names, or one of them is generic and recursive |
| `getVariancesWorker`                         | Finding out how a generic type changes with its parameters | A complicated generic type. It's done once for each                          |
| `findSourceFile`, `resolveModuleNamesWorker` | Looking for files                                          | Too many are imported, or the disk is slow                                   |
| `createSourceFile`, `bindSourceFile`         | Reading a file                                             | It's huge, and most likely generated                                         |

If finding and reading files takes the most time, then changing types won't help. Load less.

## The limits

A name that ends with `_DepthLimit` means that the compiler gave up on something. There isn't always an error, so the result can be a type that's silently wrong or too wide. These are worth fixing even if nothing is slow, except for `recursiveTypeRelatedTo_DepthLimit`: every project with recursive types has that, for example through Zod. `findings` lists all of them.

| `name`                                          | What happened                                                                                                                                  |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkCrossProductUnion_DepthLimit`             | A template literal or an intersection of unions would have more than 100,000 combinations                                                      |
| `instantiateType_DepthLimit`                    | A generic type went too deep, or was filled in too many times for one expression. It's the one behind "excessively deep and possibly infinite" |
| `checkTypeRelatedTo_DepthLimit`                 | A comparison was too deep or too complex                                                                                                       |
| `recursiveTypeRelatedTo_DepthLimit`             | Two recursive types were compared up to a depth where the compiler assumes that they are the same                                              |
| `removeSubtypes_DepthLimit`                     | A union was too large to simplify, most often of an array literal                                                                              |
| `traceUnionsOrIntersectionsTooLarge_DepthLimit` | Two large unions or intersections are compared member by member                                                                                |
| `typeRelatedToDiscriminatedType_DepthLimit`     | An object fits too many combinations of a discriminated union                                                                                  |
| `getTypeAtFlowNode_DepthLimit`                  | A function has too much control flow                                                                                                           |

The compiler doesn't always say which types it was about. Then look at what the event is a part of, with `parent_id`.
