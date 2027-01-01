import { Typography } from "@mui/material";
import { Code, InlineCode } from "@typeslayer/common";
import { type Doc, WithCode } from "./doc";
import { Section, Text } from "./layout";
import { DocLink, OpenPage } from "./platform";

const pages: { title: string; path: string; what: string }[] = [
  {
    title: "Start",
    path: "/start",
    what: "runs your compiler and makes everything that the other pages show. then it starts with what costs the most: how much of the time or of the types it is, and where it is. if your project needs special flags, this is where they go.",
  },
  {
    title: "Search Types",
    path: "/search",
    what: "shows what a type is made of and where it's declared. you find it by its name, or by its id, which is the number that the compiler gave it.",
  },
  {
    title: "Findings",
    path: "/findings",
    what: "the largest types, the ones that are used the most, the slowest code, every limit that the compiler hit, what kept its checkers waiting, and why each of your source files is there.",
  },
  {
    title: "Type Graph",
    path: "/type-graph",
    what: "all of your types, and how they refer to each other. a type that everything hangs on is easy to spot in there.",
  },
  {
    title: "Treemap",
    path: "/treemap",
    what: "how long each file and package took. the larger the rectangle, the longer it took.",
  },
  {
    title: "Perfetto",
    path: "/perfetto",
    what: "everything the compiler did, on a timeline. for when you want to know exactly what happened, and when.",
  },
  {
    title: "SpeedScope",
    path: "/speedscope",
    what: "the CPU profile of the compiler: which of its functions the time went to.",
  },
  {
    title: "Raw Data",
    path: "/raw-data/trace-json",
    what: "the files behind all of this. you can save them, or upload ones that you made somewhere else. the settings are in there as well, to change them as text, and so is everything that TypeSlayer wrote down.",
  },
  {
    title: "Leaderboard",
    path: "/leaderboard",
    what: "how your project compares with everybody else's.",
  },
];

export const theApp: Doc = {
  id: "the-app",
  title: "what's in the app",
  name: "what's in the app",
  summary:
    "the type graph, the treemap, the timeline and the findings: what every page of TypeSlayer shows you.",
  body: (
    <Text>
      <Typography>
        they all show the same thing, one run of your compiler, from different
        sides:
      </Typography>
      {pages.map(({ title, path, what }) => (
        <Section key={path} id={path.split("/")[1]} title={title}>
          <Typography>
            {what} <OpenPage to={path} />
          </Typography>
        </Section>
      ))}
    </Text>
  ),
};

export const slowTypes: Doc = {
  id: "slow-types",
  title: "what makes types slow?",
  name: "what makes types slow",
  summary:
    "the compiler makes too many types, compares large ones, or has to work out what nobody wrote down. here's how to tell which.",
  body: (
    <Text>
      <Typography>
        TypeScript is a black box. one type somewhere can bring down the type
        checking of your whole app, and all you see is that everything is slow.
        that hasn't changed with TypeScript 7: it does the same work, just
        faster.
      </Typography>
      <Typography>
        and even if it's fast enough for you, somebody is waiting for it: your
        editor, your CI, and every agent that type checks after each of its
        changes. if it takes 30 seconds and could take 9, then that's 21 seconds
        of waiting, every single time.
      </Typography>
      <Typography>there are three reasons why it gets slow:</Typography>
      <Section title="1. it makes too many types">
        <Typography>
          a small piece of code can stand for thousands of types: a template
          literal of unions, a mapped type over a mapped type, or a recursive
          type with a long input.
        </Typography>
      </Section>
      <Section title="2. it compares types that are large">
        <Typography>
          assigning, passing and returning are all the question "is this
          assignable to that?". for two objects or unions without names, the
          compiler has to look at every part.
        </Typography>
      </Section>
      <Section title="3. it has to work out a type that nobody wrote down">
        <Typography>
          the type of a large literal, a long chain of calls, or a function
          without a return type.
        </Typography>
      </Section>
      <Typography>
        the place that's slow is where the work was <em>asked for</em>. the
        cause is most often where a type is <em>declared</em>. so follow the
        types from the slow line to their declarations, and{" "}
        <DocLink id="fixes">change those</DocLink>.
      </Typography>
    </Text>
  ),
};

const fixes: {
  title: string;
  why: string;
  slow: string;
  fast: string;
  note?: string;
}[] = [
  {
    title: "extend interfaces instead of intersecting object types",
    why: "the most common one. an interface that extends another is one type with a name, and the compiler remembers how it compares to others. an intersection is worked out again and compared part by part.",
    slow: `// slow: 0.88 s for a chain of 300 of these
type Admin = User & { permissions: Permission[] };`,
    fast: `// fast: 0.02 s
interface Admin extends User {
  permissions: Permission[];
}`,
    note: "they aren't the same if a property is in both: an intersection combines the two, and an interface reports an error. that error is often a mistake that the intersection was hiding.",
  },
  {
    title: "look things up by key instead of filtering a union",
    why: "`Extract`, `Exclude` and your own conditional types go over every member of a union, every time they're used with something new. an object type gets there right away.",
    slow: `// slow: 400 lookups in 400 events make 646,000 instantiations, 0.35 s
type EventOf<K> = Extract<Events, { type: K }>;`,
    fast: `// fast: 1,600 instantiations, 0.02 s
interface EventData {
  created: { id: string };
  deleted: { id: string; reason: string };
}
type EventOf<K extends keyof EventData> = { type: K; data: EventData[K] };
type Events = { [K in keyof EventData]: EventOf<K> }[keyof EventData];`,
  },
  {
    title: "don't multiply unions",
    why: "a template literal with unions in it is every combination of them. three hex digits are 4,096 types, and six are more than the compiler allows.",
    slow: `// slow: 4,763 types
type Color = \`#\${Hex}\${Hex}\${Hex}\`;`,
    fast: `// fast: 89 types, but it doesn't check the digits anymore
type Color = \`#\${string}\`;`,
    note: "if the check matters, then check the text that's given instead of listing everything that's allowed.",
  },
  {
    title: "apply an expensive type once, to the part that needs it",
    why: "when a deep mapped type is used on something that's different every time, nothing can be reused.",
    slow: `// slow: 0.16 s for 200 of these
type Props<T> = DeepReadonly<Config & T>;`,
    fast: `// fast: 0.02 s, because the large part is the same every time
type ReadonlyConfig = DeepReadonly<Config>;
type Props<T> = ReadonlyConfig & T;`,
  },
  {
    title: "write down the type of large values",
    why: "the compiler makes a type for every element of an array literal, and then has to find out which of those are the same.",
    slow: `// slow: 0.31 s for 1,500 objects with different properties
export const items = [ … ];`,
    fast: `// fast: 0.16 s
export const items: Item[] = [ … ];`,
    note: "`satisfies` checks it, but doesn't make it cheaper.",
  },
];

export const howToFix: Doc = {
  id: "fixes",
  title: "how do I make them faster?",
  name: "how to make them faster",
  summary:
    "the changes that make TypeScript types faster, with measurements before and after, and the ones that don't help.",
  body: (
    <Text>
      <Typography>
        the numbers are from TypeScript 7.1.2, with small projects that have
        nothing else in them. yours will be different, so run TypeSlayer again
        after every change. believe the number of types and instantiations
        before the time: they're the same every run, and the time isn't.
      </Typography>
      {fixes.map(({ title, why, slow, fast, note }) => (
        <Section key={title} title={title}>
          <Typography>
            <WithCode>{why}</WithCode>
          </Typography>
          <Code lang="typescript" value={slow} />
          <Code lang="typescript" value={fast} />
          {note && (
            <Typography color="textSecondary">
              <WithCode>{note}</WithCode>
            </Typography>
          )}
        </Section>
      ))}
      <Section title="check less">
        <Typography>
          only have the packages that you use in <InlineCode>types</InlineCode>{" "}
          in your tsconfig, and leave build output and generated files out of{" "}
          <InlineCode>include</InlineCode>. and if there are two versions of the
          same package, get rid of one: their types look the same and aren't, so
          they're compared part by part.
        </Typography>
      </Section>
      <Section title="what didn't make a difference">
        <Typography>
          you'll find this advice online, but we couldn't measure an improvement
          with 7.1.2: giving two large unions of objects a discriminating
          property, and moving a conditional return type to a type alias of its
          own.
        </Typography>
      </Section>
    </Text>
  ),
};
