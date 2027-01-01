# What makes types faster

The numbers are from TypeScript 7.1.2, with small projects that have nothing else in them. Yours will be different, and that's why you benchmark after every change.

## Extend interfaces instead of intersecting object types

The most common one. An `interface` that extends another is one type with a name, and the compiler remembers how it compares to others. An intersection is worked out again and compared part by part.

```ts
// slow: 0.88 s for a chain of 300 of these
type Admin = User & { permissions: Permission[] };

// fast: 0.02 s
interface Admin extends User {
  permissions: Permission[];
}
```

They aren't the same if a property is in both: an intersection combines the two, and an interface reports an error. That error is often a mistake that the intersection was hiding.

## Ask for the smallest type you need

A constraint, a parameter or a union that says `SomeLibraryClass` makes the compiler compare everything that's passed to it with that whole class: every method, with every type parameter filled in, again for each different argument. If the code only uses one property of it, that's wasted. In the report this looks like "different types are compared with", and the package has a large share of all types. The fix is most often one or two lines, where your own code mentions that type.

- Use the small base type if the library has one. Look in its types and docs for "core", "base", "any" or "for library authors".
- Or declare an `interface` with only what you use, like `{ parse(value: unknown): unknown }`.
- Don't get a type out with `T extends Library<infer Output>` if the library has a helper for it, or a property that holds it. An `infer` compares everything.

For Zod 4 the base type is `z.core.$ZodType`. It has no methods, so call the functions instead:

```ts
// slow: every schema is compared with the class and all of its methods
type Schema = z.ZodType | JsonSchema;
type Output<T> = T extends z.ZodType<infer O> ? O : unknown;
const parse = (schema: z.ZodType, value: unknown) => schema.parse(value);

// fast: only the part that says what it is
type Schema = z.core.$ZodType | JsonSchema;
type Output<T> = T extends z.core.$ZodType ? z.output<T> : unknown;
const parse = (schema: z.core.$ZodType, value: unknown) =>
  z.parse(schema, value);
```

In a real project with a few hundred schemas, that changed 1,737,834 types to 972,540, and the check from 8.1 to 5.7 s (75.7 to 61.3 s with TypeScript 6). Whoever passes a schema doesn't have to change anything.

## Look things up by key instead of filtering a union

`Extract`, `Exclude` and your own conditional types go over every member of a union, every time they're used with something new. An object type gets there right away.

```ts
// slow: 400 lookups in 400 events make 646,000 instantiations, 0.35 s
type EventOf<K> = Extract<Events, { type: K }>;

// fast: 1,600 instantiations, 0.02 s
interface EventData {
  created: { id: string };
  deleted: { id: string; reason: string };
}
type EventOf<K extends keyof EventData> = { type: K; data: EventData[K] };
type Events = { [K in keyof EventData]: EventOf<K> }[keyof EventData];
```

It's worse if a type does that for every key of something else, because then every key goes over the whole union. With 300 commands that's 90,000 steps. Go over the union once, and look up the rest:

```ts
// slow: for every handler, `Extract` goes over every command
type Needs<Commands, Handlers> = {
  [K in keyof Handlers]: NeedsOf<Extract<Commands, { name: K }>, Handlers[K]>;
}[keyof Handlers];

// fast: once over the commands, and every one looks up its own handler
type Needs<Commands, Handlers> = Commands extends {
  name: infer K extends keyof Handlers;
}
  ? NeedsOf<Commands, Handlers[K]>
  : never;
```

In a real server with a few hundred of them, one type like that made 23% of all instantiations of the project, and sometimes more than the compiler allows ("excessively deep and possibly infinite").

## Don't multiply unions

A template literal with unions in it is every combination of them. Three hex digits are 4,096 types, and six are more than the compiler allows (100,000). The same goes for an intersection of unions.

```ts
// slow: 4,763 types
type Color = `#${Hex}${Hex}${Hex}`;

// fast: 89 types, but it doesn't check the digits anymore
type Color = `#${string}`;
```

If the check matters, then check the text that's given instead of listing everything that's allowed. That takes 150 types:

```ts
type IsHex<S extends string> = S extends `${infer C}${infer Rest}`
  ? C extends Hex
    ? Rest extends ""
      ? true
      : IsHex<Rest>
    : false
  : false;
```

It's the same with "every path in this object" types (`"a.b.c"`). Making the union of all paths took 2,913 types and 18,287 instantiations for an object of 12 × 12 × 12. Only following the path that's given took 344 and 125.

## Apply an expensive type once, to the part that needs it

When a deep mapped type is used on something that's different every time, nothing can be reused.

```ts
// slow: 0.16 s for 200 of these
type Props<T> = DeepReadonly<Config & T>;

// fast: 0.02 s, because the large part is the same every time
type ReadonlyConfig = DeepReadonly<Config>;
type Props<T> = ReadonlyConfig & T;
```

The same goes for a schema or a client that's inferred: give the result a name once, and use that name. Don't derive it again in every file.

## Write down the type of large values

The compiler makes a type for every element of an array literal, and then has to find out which of those are the same.

```ts
// slow: 0.31 s for 1,500 objects with different properties
export const items = [ … ];

// fast: 0.16 s
export const items: Item[] = [ … ];
```

If the exact type is what you need, `satisfies` checks it but doesn't make it cheaper (0.30 s). Generated files are better off with a declared type, or as data that's loaded.

Also write down the return type of exported functions that return something large. Then the files that use it don't depend on working it out.

## Make recursion end soon

- A type that recurses in a tail position can go to 1,000 levels, and elsewhere to about 50. Tail position means that the recursion is the whole result of the branch, so keep what you have so far in a parameter: `Chars<Rest, [...Done, C]>` and not `[C, ...Chars<Rest>]`.
- That only moves the limit. It doesn't make it cheap: with 600 letters it worked, and it made 183,432 types. Give it less input, or do it at runtime.
- "Excessively deep and possibly infinite" is a sign of real work, and `@ts-ignore` only hides the message.

## Check less

- Only the packages that you use in `types` in the tsconfig. With `"*"` in it, everything in `node_modules/@types` is loaded. Without `types` it's nothing, since TypeScript 6.
- Two versions of the same package have types that look the same and aren't. They're compared part by part. `findings` lists them. Get rid of one.
- `include` without build output, generated files and tests that belong to another project.
- Project references help when you often check only a part. They don't make the slow part faster.
- The same files in two projects are checked twice. `find_projects` with `measure: true` says which ones, and which compiler options are different. Often only one option is, and nobody remembers why both are there. In CI they also run at the same time, and then they take the memory twice too. In a large repository, leaving out one of two made that step 15% faster and took 28% less memory.
- If one of the two is `strict` and the other one isn't, try `strict` for all files. For a server that had such a pair, only 3 errors came up, and one check could go.
- `incremental` saves time if the `.tsbuildinfo` file of the last run is there. CI jobs usually start without it, and then collecting and writing it is for nothing: 18.1 instead of 15.4 s for a large web app. TypeSlayer measures without `incremental`, so this isn't in its numbers. Leave it in the tsconfig for local runs, and add `--incremental false` to the command in CI.
- A build that only writes declarations for the others (`emitDeclarationOnly`) checks everything too. If another project checks the same files anyway, `"noCheck": true` in the one that builds is enough, since TypeScript 5.6. Put the files that only the build had in the `include` of the other project, so that they're still checked. For a large web app, that build went from 42 to 21 s, and everything else waits for it.
- Sometimes it's the declarations of a dependency that take the time, also if nobody uses those types. The report says "Checking the declarations of", and what imports them. Ask the user about `skipLibCheck`: then the compiler doesn't look for mistakes inside of `.d.ts` files, also not in those of the project. For a few build scripts that import `sass`, which imports `immutable`, that was 7.9 and 1.8 s. It doesn't change anything about types that are slow where they're used.

If the time is in a dependency, look for what _you_ ask from it: which type arguments, how large, how many times. If it's slow with small ones too, then the user can report it, or upgrade. Don't edit `node_modules`.

## What didn't make a difference

This is advice that you'll find online, or remember. We measured it with 7.1.2 and couldn't see any improvement:

- Giving two large unions of objects a discriminating property, so that they compare faster (1,000 members on both sides, 0.016 s with and without).
- Moving a conditional return type to a type alias of its own (3,000 calls, the same time).

So don't do these for speed, unless your own benchmark says otherwise.
