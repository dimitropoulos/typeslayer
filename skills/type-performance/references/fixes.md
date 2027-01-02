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

If the exact type is what you need, `satisfies` checks it but doesn't make it cheaper (0.30 s). It's the other way around for small objects that are spread, see "Keep the small type of what's spread". Generated files are better off with a declared type, or as data that's loaded.

Also write down the return type of exported functions that return something large. Then the files that use it don't depend on working it out.

## Keep the small type of what's spread

`{ ...a, ...b }` makes a union for every optional property that `b` could have, because it's either the one from `b` or the one from `a`. It's the type of `b` that counts, and not what's really in it. So if `b` is annotated with something like all CSS properties, that's hundreds of unions, again for every place that spreads it. In the report this looks like "unions that existed already", and as a large share of types that aren't declared anywhere.

```ts
// slow: every `{ ...muted }` goes over all CSS properties
const muted: Css = { color: "gray" };
function card(): Css {
  return { padding: 8 };
}

// fast: it's checked just the same, and the type has one property
const muted = { color: "gray" } satisfies Css;
function card() {
  return { padding: 8 } satisfies Css;
}
```

In a real web app with 89 of those, that changed 1,424,816 types to 952,706, and the check with one checker from 11.1 to 10.5 s. Those unions are small, so it saves a lot of types and memory, and less time than you'd expect. The JavaScript stays the same.

## Give data a declaration of its own

If a large literal is only data (test users, a list of countries, a snapshot), then nobody needs the types of everything in there. An annotation makes the type small, but every line is still compared with it. A declaration next to the file says what's in it, and then the compiler never reads the data.

- `users.js` and `users.d.ts` with `export const users: User[];`
- A generated `.ts` file with one large literal: `// @ts-nocheck` in its first line **and** a type for what's exported, like `Promise<Record<string, unknown>>`. One of them alone doesn't help, because the type is still worked out for the export, or every line is still checked. For a file with 330 KB that was 12% of a server's time. Change the script that generates it.
- `users.json` and `users.d.json.ts` with `declare const users: User[]; export = users;`, and `"allowArbitraryExtensions": true` in the tsconfig

For a real test project that imported one such file, that was 1.40 and 0.44 s. Nothing checks that the data matches the declaration anymore, so say that to the user.

## Work out an answer once per key

A generic function or hook whose signature says `ReturnType<typeof create<K>>`, or a conditional type about `K`, can't be worked out as long as `K` is a type parameter. Then the compiler compares the whole thing, everywhere it's used. With an object type that has an entry for every key, it's only a lookup:

```ts
// slow: has to be worked out again in everything that's generic
declare function client<K extends Group>(
  group: K,
): ReturnType<typeof createClient<K>>;

// fast
type Clients = { [K in Group]: ReturnType<typeof createClient<K>> };
declare function client<K extends Group>(group: K): Clients[K];
```

In a real app, a few of those made 35% fewer instantiations, and a check of 5.7 s took 5.1 s.

## Put the part that matches first

An intersection is compared part by part, in the order that it's written. So a mock with the type `Mock<T> & T` that's passed where `T` is expected is compared with every method of the mock first, and only then it turns out that `T` is in there. Write `T & Mock<T>`. In a large test suite there were four functions that made such a mock. The time was only gone after all four were changed, because before that the next one paid for it.

## Don't make key patterns for every property

``{ [K in keyof T as `${K}.${string}`]?: … }`` gives the result an index signature for every property of `T`, and everything that's compared with it goes over all of them. A library for databases had six of those patterns for each column. With one pattern for all columns, ``[key: `${string}.${string}`]: …``, a large server was checked in 5.55 instead of 6.01 s. What it doesn't do anymore is find a typo in the part before the dot.

## Leave out calls that only change the type

Some methods of a library return the same object with a type that's worked out again. Redux Toolkit's `api.enhanceEndpoints({})` does nothing when the object is empty, but the type of every endpoint is made again. In a project with 19 of those, leaving them out made 7% fewer instantiations. Look for it in generated code: then it's one line in the generator.

## Say which element a component is for

A component that takes `as: React.ElementType` (or `keyof JSX.IntrinsicElements`) as a type parameter and is used without it goes over the props of every HTML element. Write `<Content<"div"> />` where it's used, or only allow the few elements that make sense. For one component of an editor that was used in 4 places, that was about 0.5 of 12 s.

## Don't narrow if nobody needs it

A method with a type guard as its result (`state.matches("done")`, `isUser(value)`) makes a new type of the whole object every time it's called, also if the code only needs to know yes or no. If there's a plain property with the same answer, compare that: `state.value === "done"`. In the same web app, 15 of those were about 0.4 of 11.5 s.

## Don't work out a type that's thrown away

A function that takes `Effect<any, any>` or `Promise<any>` doesn't need the exact type of what's passed in, but the compiler works it out first. In generated API clients, a helper like that got the union of all responses of an endpoint, for more than 100 endpoints each. With a helper that returns the plain type from the start, one client was checked in 3.2 instead of 5.9 s, and another one in 4.9 instead of 6.2 s. The public interface still has the exact types, so nothing changes for those who use it. Look for calls in "In short" whose argument is large and whose result is `any`.

## Try the most common shape first

A conditional type that finds out what it got (`T extends StandardSchema<infer I, infer O> ? … : T extends Parser<infer I> ? … : …`) runs again for every call. Comparing with a generic interface like `StandardSchema` makes all of its types again each time. Comparing with two plain properties doesn't:

```ts
type InferSchema<T> =
  // most schemas have these, and nothing else of the schema is needed
  T extends { _zod: { input: infer I; output: infer O } } ? { in: I; out: O }
  : T extends StandardSchema<infer I, infer O> ? { in: I; out: O }
  : …;
```

Compare the results afterwards, also for unusual types: two shapes of the same library can give different ones, for example with and without a brand. A library won't see the difference in its own type check, because it has few calls. Measure it in an app, or generate one with a few thousand calls.

## Look it up by name instead of searching for it

```ts
// for every table, this goes through everything in the schema
type RelationsOf<Schema, Name extends string> = {
  [
    K in keyof Schema as Schema[K] extends Relations<Name> ? K : never
  ]: Schema[K];
};
// this is worked out once, and then it's only a lookup
type ByName<Schema> = {
  [
    K in keyof Schema as Schema[K] extends Relations<infer Name> ? Name : never
  ]: Schema[K];
};
type RelationsOf<Schema, Name extends string> = ByName<Schema>[Name &
  keyof ByName<Schema>];
```

With a parameter for what it looks for, the compiler does the whole search again for each name, so it grows with the square. It's hard to see in a small test: with 25 tables there was no difference, with 200 tables the second one took 17% off the time of an app. So measure it with as many as a large app has. If generic code needs to know what comes out of it, then add `extends infer Found extends Something ? Found : never`.

## Ask for "any of these" in the same way everywhere

```ts
type Query<Arg, Result, Path extends string = string> = …;
type Queries = Record<string, Query<any, any, any>>; // the constraint of a function
type Hook<T> = Extract<T, Query<any, any>>; // here it's Query<any, any, string>
```

Both are meant as "any query". But to the compiler they're two different types, so it compares every query with all of its properties two times. If the type arguments are the same, then it finds the result that it already has. Give that type a name, like `type AnyQuery = Query<any, any, any>`, and use it everywhere. In a library with a lot of generated hooks, that took 14% off the time of an app, without changing a single type.

## Overloads that don't fit cost time too

The compiler tries overloads one after the other for every call, and for components every time they're used. One that never fits is still worked out. The expensive case is a type parameter that's inferred from a callback too:

```ts
// tried for every <Field>, and T is inferred from both
export function Field<T>(props: {
  control: Selection<T>;
  render: (props: State<T>) => Element;
}): Element;
// T only comes from `control` now, so nobody has to look at the callback
export function Field<T>(props: {
  control: Selection<T>;
  render: (props: State<NoInfer<T>>) => Element;
}): Element;
```

`NoInfer` needs TypeScript 5.4. For older versions, `[T][T extends unknown ? 0 : never]` does the same. To find the expensive overload, leave one of them out at a time and run a benchmark. Changing the order can help too, but then check what each kind of call returns: another overload can match first.

## Say what a generic type always is

When `t` is still a type parameter, `FindKeys<t>` can't be worked out. But if it's passed where a `string` is needed, the compiler has to know if it always is one. Then it goes through everything that it could be, and with a recursive type that's a lot: in a library, two lines like that made 508,000 types, 18% of all.

```ts
type Keys<t> = Extract<FindKeys<t>, string>; // goes through all of it
type Keys<t> = FindKeys<t> extends infer k extends string ? k : never; // it's a string
```

The default of a type parameter needs the same answer: `keys extends string = FindKeys<t>`. Change all of these places together. With only one of them, the work moves to the next one, and it looks like it didn't help.

## Map once what's always the same

`interface Assertion<T> extends Mapped<Api, T>` makes every property of `Api` again for every `T`, also the ones where `T` doesn't matter. Put those in an interface without type parameters, so that they're made once. For an assertion library with about 90 methods that was used with 2,400 types, that was 24% of all properties and 13% of the time. Properties aren't in the number of types, so that number looks fine. Plain interfaces and classes don't have this problem, only mapped types.

## Make recursion end soon

- A type that recurses in a tail position can go to 1,000 levels, and elsewhere to about 50. Tail position means that the recursion is the whole result of the branch, so keep what you have so far in a parameter: `Chars<Rest, [...Done, C]>` and not `[C, ...Chars<Rest>]`.
- That only moves the limit. It doesn't make it cheap: with 600 letters it worked, and it made 183,432 types. Give it less input, or do it at runtime.
- "Excessively deep and possibly infinite" is a sign of real work, and `@ts-ignore` only hides the message.

## Check less

- Only the packages that you use in `types` in the tsconfig. With `"*"` in it, everything in `node_modules/@types` is loaded. Without `types` it's nothing, since TypeScript 6.
- Two versions of the same package have types that look the same and aren't. They're compared part by part. `findings` lists them. It's rarely what's slow: we looked for it in ten large projects, and didn't find one where it took a noticeable part of the time.
- `include` without build output, generated files and tests that belong to another project.
- Project references help when you often check only a part. They don't make the slow part faster. But if a repository uses them, then a project without one checks the source code of everything that it imports, and nothing says so. `find_projects` with `measure: true` lists those with "No reference to it". In a repository with 74 projects, seven of those and the generated clients from above were a quarter of the whole check.
- TypeScript 7.1 instead of 7.0. In two large repositories, the update alone took 24% and 40% off the time. With `declaration` or `composite`, 7.0 needs more time for the declarations than for everything else, also with `noEmit`, and it's not in the "Check time" that it prints. There, some packages were checked in 2.6 instead of 9.8 s. Most projects can just update. Only scripts that use the API of the compiler have to change, because its names are different.
- Imports with a path into the source code of a package (`@acme/sdk/src/models/user`), when everything else uses its declarations. Then all of it is there twice, with every type of every library that it uses. In a server with about 3,500 files, two such imports in tests were 30% of the time. The report says "is checked as source code, and its declarations are there too".
- Packages of a monorepo that import each other as source code. If every one has its own check, then the ones that are used the most are checked again by all of the others. Make one tsconfig that includes all of them, and leave out the ones that need other options. With 14 packages, the whole check took 24 instead of 37 s after that. To see if nothing is missing, compare the lists of `tsc --listFilesOnly`. What's different: global types of one package are known in all of them.
- A check that was split into parts, so that it runs in parallel or doesn't run out of memory. What the parts have in common is checked in each of them. With three parts instead of six, a job took 330 instead of 495 s with TypeScript 5.9. TypeScript 7 needs about half of the memory, so after updating see if it has to be split at all.
- The same files in two projects are checked twice. `find_projects` with `measure: true` says which ones, and which compiler options are different. Often only one option is, and nobody remembers why both are there. In CI they also run at the same time, and then they take the memory twice too. In a large repository, leaving out one of two made that step 15% faster and took 28% less memory.
- If one of the two is `strict` and the other one isn't, try `strict` for all files. For a server that had such a pair, only 3 errors came up, and one check could go.
- `incremental` saves time if the `.tsbuildinfo` file of the last run is there. CI jobs usually start without it, and then collecting and writing it is for nothing: 18.1 instead of 15.4 s for a large web app. TypeSlayer measures without `incremental`, so this isn't in its numbers. Leave it in the tsconfig for local runs, and add `--incremental false` to the command in CI.
- A build that only writes declarations for the others (`emitDeclarationOnly`) checks everything too. If another project checks the same files anyway, `"noCheck": true` in the one that builds is enough, since TypeScript 5.6. Put the files that only the build had in the `include` of the other project, so that they're still checked. For a large web app, that build went from 42 to 21 s, and everything else waits for it.
- Sometimes it's the declarations of a dependency that take the time, also if nobody uses those types. The report says "Checking the declarations of", and what imports them. Ask the user about `skipLibCheck`: then the compiler doesn't look for mistakes inside of `.d.ts` files, also not in those of the project. For a few build scripts that import `sass`, which imports `immutable`, that was 7.9 and 1.8 s. It doesn't change anything about types that are slow where they're used.

If the time is in a dependency, look for what _you_ ask from it: which type arguments, how large, how many times. If it's slow with small ones too, then the user can report it, or upgrade. Don't edit `node_modules`.

## The first one to need a type pays for it

The compiler works out most types once, and remembers them. So the slowest line can just be the first one that needed something. If you change it, the time moves to the next one, and the total stays the same. Before you put work into such a line, replace it with `any` for one benchmark. If that doesn't save anything in total, look at the type instead, or change all of the places that need it together. Don't keep the `any`.

It also matters which version you measure with. TypeScript 6 and 7 remember different things, so something that was slow in one can be free in the other. Use the one that the project uses.

## What didn't make a difference

This is advice that you'll find online, or remember. We measured it with 7.1.2 and couldn't see any improvement:

- Giving two large unions of objects a discriminating property, so that they compare faster (1,000 members on both sides, 0.016 s with and without).
- Moving a conditional return type to a type alias of its own (3,000 calls, the same time).

So don't do these for speed, unless your own benchmark says otherwise.
