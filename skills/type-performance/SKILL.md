---
name: type-performance
description: How to find out why TypeScript type checking is slow (in tsc, CI or the editor) and fix it, and how to understand what's in a project's types with TypeSlayer. Covers how to read benchmarks, types, relations, traces and compiler limits, which fixes work, and SQL queries to start from. Use it before changing types for performance, or when someone wants to know what's in their types.
---

# Type performance with TypeSlayer

TypeSlayer runs the TypeScript compiler with tracing on, and shows what it did. You use it through the tools of its MCP server. If you don't have those tools, tell the user how to add it: the command is `npx -y typeslayer mcp`, or `pnpm dlx typeslayer mcp` if the project only allows pnpm.

## What the compiler spends its time on

Checking gets slow for three reasons. Know which one you have before you change anything:

1. **It makes too many types.** A small piece of code can stand for thousands of types: a template literal of unions, a mapped type over a mapped type, a recursive type with a long input. You see it in the number of types and instantiations, and as a declaration with many versions.
2. **It compares types that are large.** Assigning, passing and returning are all the question "is this assignable to that?". For two objects or unions without names, the compiler looks at every part. You see it as `structuredTypeRelatedTo` in the slow code. If a lot of different types are compared with the same large one, the cause is the line that asks for that one.
3. **It has to work out a type that nobody wrote down.** The type of a large literal, a long chain of calls, or a function without a return type. You see it as `checkExpression` or `checkVariableDeclaration` that takes long, without a comparison to blame.

The place that's slow is where the work was _asked for_. The cause is most often where a type is _declared_. So follow the types from the slow line to their declarations, and change those.

## How to work

1. `benchmark` first. Its report starts with the largest causes, and what each of them costs. Then it has the time, the slow code, the declarations that make the most types, and the limits that were hit.
2. Read the declarations it points to, and say which of the three reasons it is. If you can't, use `inspect` on the line or the type, and then the other tools below.
3. Change one thing. Then `benchmark` again, and compare.
4. Believe the number of types and instantiations before the time. They're the same every run, and the time isn't. A time that's a few percent better can be luck.
5. Keep what helps, undo what doesn't, and go on with the next cause. Don't dismiss one because it's only 3% or 5%: in ten large projects, most of what was worth fixing in the types was that small, and a few of them together made a check up to about 10% faster. Stop when it's fast enough, or when the report says that the types are most likely in good shape. It still lists the largest causes then. That's no proof that there's nothing to find: a type that's used everywhere costs a little in a lot of places.
6. Look at the setup too. In the same ten projects it was often worth more than the types: files that two projects check, or a build that checks everything again only to write declarations. `find_projects` with `measure: true` and [Fixes](references/fixes.md) help with that. A project can also just be large: `files` shows which packages and imports make it that.

Never trade correctness for speed without asking: no `any`, no `@ts-ignore`, no leaving out files. If a fix makes a type wider (like a union that becomes `string`), say what isn't checked anymore, and let the user decide.

## Which tool answers what

| Question                                              | Tool                                          |
| ----------------------------------------------------- | --------------------------------------------- |
| Is it slow, and where? Did my change help?            | `benchmark`                                   |
| Which project of this monorepo?                       | `find_projects` with `measure: true`          |
| Is anything checked twice?                            | `find_projects` with `measure: true`          |
| What about this file, this line, this type?           | `inspect`                                     |
| What's the largest, the most used, the most unusual?  | `findings`                                    |
| Which part of the project does the time go to?        | `treemap`                                     |
| Why is this file or package there, what does it cost? | `files`                                       |
| Which types is everything else built with?            | `findings` with `types_loadBearing`           |
| Why don't more checkers make it faster?               | `checkers`                                    |
| Anything else                                         | `query`, see [Queries](references/queries.md) |
| The user wants to see it for themselves               | `open_in_app`                                 |
| Something to keep or share                            | `bug_report`                                  |
| Telling the makers of TypeSlayer how it went          | `feedback`, only with the user's permission   |

## Read more when you need it

- [Fixes](references/fixes.md): what usually helps, with measurements, and old advice that doesn't help anymore. Read it before you change types.
- [Types](references/types.md): what a type is to the compiler, why there are so many, how they refer to each other, and how to read the type graph.
- [Traces](references/trace.md): what the events in a trace mean, how to read their times, and what each limit of the compiler says.
- [Queries](references/queries.md): SQL to copy and change.

## When you're done

Tell the user what was slow and why, what you changed, and the numbers from before and after. Then offer once to send `feedback`. What didn't work is the most useful: advice that was wrong, numbers you couldn't explain, or something you had to find out by yourself.
