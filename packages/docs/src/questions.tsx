import { BugReport } from "@mui/icons-material";
import Pause from "@mui/icons-material/Pause";
import { Divider, Stack, Typography } from "@mui/material";
import { Code, InlineCode, Step } from "@typeslayer/common";
import type { Doc } from "./doc";
import { Heading, Section, Table } from "./layout";
import { AppLink, DocLink, ExternalLink, useFeedbackForm } from "./platform";
import { mindset } from "./start";
import { UsefulLinks } from "./useful-links";

const contentMappers = (contentMapper: object) =>
  JSON.stringify({ contentMappers: [contentMapper] }, null, 2);

const Feedback = () => {
  const form = useFeedbackForm();
  return (
    <Stack sx={{ gap: 3 }}>
      {form}
      <Section title={form ? "other ways" : "how"} id="ways">
        <Typography>
          "send feedback" at the bottom of the app, or telling your agent "send
          feedback about TypeSlayer". what didn't work is the most useful for
          me.
        </Typography>
        {!form && (
          <Typography>
            if the app doesn't even start for somebody you know,{" "}
            <ExternalLink href="https://typeslayer.dev/docs/feedback">
              there's a form on the website
            </ExternalLink>{" "}
            too.
          </Typography>
        )}
        <Typography>
          or{" "}
          <ExternalLink href="https://github.com/dimitropoulos/typeslayer/issues">
            open an issue on GitHub
          </ExternalLink>
          , if others should see it too.
        </Typography>
      </Section>
      <Section title="what I get">
        <Typography>
          what you wrote, your version of TypeSlayer, and your operating system.
          from your agent also which agent it is, and how large your project is
          and how long it took to check. a bug report is only sent along if you
          want that, and those get deleted after 180 days. I don't store your IP
          address.
        </Typography>
      </Section>
    </Stack>
  );
};

export const questions: Doc[] = [
  {
    id: "my-code",
    title: '"but I just want to see my code"',
    name: "only your own code",
    summary:
      "why TypeSlayer also shows types from your dependencies and from TypeScript itself, and how to look at only yours.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography gutterBottom>
          here's a reminder from the last thing on the list of{" "}
          <DocLink id="start">what your project needs</DocLink>
        </Typography>
        {mindset(2)}
        <Divider sx={{ my: 2 }} />
        <Typography>
          in the context of diagnosing performance problems wanting to filter by
          "your code" is definitely wrongthink.
        </Typography>
        <Typography>
          if you don't believe me, I won't try to save you from yourself... some
          TypeSlayer users have skirted around things by adding{" "}
          <InlineCode>skipLibCheck</InlineCode> and/or{" "}
          <InlineCode>skipDefaultLibCheck</InlineCode> to their{" "}
          <InlineCode>tsconfig.json</InlineCode> (or via the corresponding
          command line flags).
        </Typography>
        <Typography>but again, it's your funeral...</Typography>
        <Typography>
          think of it this way{" "}
          <small>(I'm from Michigan, so excuse the car analogy)</small>: if you
          were on a team making the engine for a car, and you were trying to
          understand the gas mileage of the vehicle, would you go about this by
          taking a prototype of the car and removing all the seats, doors, and
          exterior panels? like... because you just make the engine so that's
          all you need to look at... right? see what I mean?
        </Typography>
        <Typography>
          and, feel free to tell me why I'm wrong, I can take it. I'd actually
          be curious to hear your thoughts. maybe there is a legit use-case I'm
          totally missing.
        </Typography>
        <Typography>
          usually people say "well I can't control what's going on in 3rd party
          dependencies" to which I say: refer to the prior point from the
          prerequisites about there being no such thing as 3rd party code by the
          time of typechecking.
        </Typography>
        <Typography>
          but for another thing, you{" "}
          <em>
            very much are in <strong>direct</strong> control of it
          </em>{" "}
          unless of course someone is holding you against your will to force
          dependencies into your project, to which I'd say your priority should
          be to get out of that abusive relationship.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "anonymous",
    title: "why do I see lots of `<anonymous>` everywhere?",
    name: "`<anonymous>` types",
    summary:
      "why so many TypeScript types show up as <anonymous> in a trace, and how to find out where they're from.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          you live in a world where some types don't have names. it's actually{" "}
          <ExternalLink href="https://worrydream.com/AlligatorEggs">
            a good thing
          </ExternalLink>
        </Typography>
        <Typography>
          although you may not think of them as distinct types, consider
          something like this:
        </Typography>
        <Code
          lang="typescript"
          value={`type Colors = ["red","green","blue"];`}
        />
        <Typography>how many types are there? four.</Typography>
        <Typography>
          <InlineCode>Colors</InlineCode> is a named tuple, but from the
          perspective of the compiler there's also three inlined literal string
          types,
          <InlineCode>"red"</InlineCode>, <InlineCode>"green"</InlineCode>, and{" "}
          <InlineCode>"blue"</InlineCode>. those types never got names.
        </Typography>
        <Typography>
          you could have given them names. that'd look like this:
        </Typography>
        <Code
          lang="typescript"
          value={`type Red = "red";\ntype Green = "green";\ntype Blue = "blue";\ntype Colors = [Red, Green, Blue];`}
        />
        <Typography>
          but you didn't give them names, did you? no. you didn't.
        </Typography>
        <Typography>
          in language parlance, that'd qualify them as an "anonymous types" in
          the same way that the arrow function in
        </Typography>
        <Code lang="typescript" value={"someArray.map(x => x + 1)"} />
        <Typography> is also anonymous.</Typography>
        <Typography>
          to cheat a bit: when it's a literal value (like a string literal,
          number literal, boolean literal, etc.), TypeSlayer will, we just show
          you the literal value <em>as though it were the name</em>.
          unfortunately, this trick doesn't work with template literal types
          because their display values are not recorded by TypeScript in the
          trace files - it'd be super sweet if they were though.
        </Typography>
        <Typography>
          but sometimes, try as one might, there's just no material way to
          "spell" the type in question. it's more common than you might realize,
          and in those situations all we can do is fallback to showing{" "}
          <InlineCode>&lt;anonymous&gt;</InlineCode> as a placeholder in the
          TypeSlayer UI.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "typescript-versions",
    title: "which versions of TypeScript does it work with?",
    name: "TypeScript versions",
    summary:
      "TypeSlayer works with every version of TypeScript, because it brings its own 7 for projects that have an older one. here's what that means for you.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          7.1 and later. if your project has an older one, TypeSlayer uses the
          version 7 that it brings along, and nothing in your project changes.
          what makes types slow is mostly the same in both, so what you find
          there helps your own version too.
        </Typography>
        <Typography>
          to see what it's worth for the version that you have now, run{" "}
          <InlineCode>
            npx @typeslayer/cli benchmark --with-own-version
          </InlineCode>
          . that times your project with both.
        </Typography>
        <Typography>
          if you have performance problems and you're not on TypeScript 7 yet,
          then upgrading is the best thing you can do, and you may not even need
          TypeSlayer anymore after that.
        </Typography>
        <Typography>a few things that are good to know:</Typography>
        <Typography>
          <strong>
            TypeSlayer runs it with <InlineCode>--checkers 1</InlineCode>.
          </strong>{" "}
          by default TypeScript splits your project over several type checkers
          that work in parallel, and they all do some of the same work because
          they don't share types with each other. that's great for getting done
          quickly, but not so great for finding out what's slow. if you want to
          see what it looks like with more of them, add something like{" "}
          <InlineCode>--checkers 4</InlineCode> to the flags in{" "}
          <InlineCode>customize flags</InlineCode>. TypeSlayer will merge the
          results, but the same type can then be in there more than once.
        </Typography>
        <Typography>
          <strong>the CPU profile is a converted one.</strong> TypeScript isn't
          written in JavaScript anymore, so there's no V8 profile. TypeSlayer
          converts the profile that it writes instead (
          <InlineCode>--pprofDir</InlineCode>). it tells you where the time
          went, but not in which order things happened.
        </Typography>
        <Typography>
          <strong>
            some of the type-level limits don't say which types were involved.
          </strong>{" "}
          that's because TypeScript doesn't record it.
        </Typography>
        <Typography>
          <strong>there are no options for memory and stack size.</strong>{" "}
          TypeScript doesn't run in Node.js anymore, so it uses as much memory
          as it needs. if that's too much for your computer,{" "}
          <InlineCode>GOMEMLIMIT=4GiB npx typeslayer</InlineCode> makes it clean
          up more often (which is slower). that's not a hard limit though: if it
          really needs more, it takes more.
        </Typography>
        <Typography>
          what about <InlineCode>tsgo</InlineCode>? that was the name of the
          previews. it's just called <InlineCode>tsc</InlineCode> now.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "botique-frameworks",
    title: "what about `Svelte` or `Vue`?",
    name: "Svelte and Vue",
    summary:
      "which parts of Svelte and Vue projects TypeSlayer can check, and what your tsconfig needs for that.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          yes, both. since 7.1 the TypeScript compiler can read other kinds of
          files with something called a{" "}
          <ExternalLink href="https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/">
            content mapper
          </ExternalLink>
          , and TypeSlayer runs that same compiler. install the one for your
          framework:
        </Typography>
        <Code
          disableSyntaxHighlighting
          value={`npm install --save-dev @sveltejs/ts-content-mapper
npm install --save-dev @vue/content-mapper@alpha`}
        />
        <Typography>
          and tell your <InlineCode>tsconfig.json</InlineCode> about it:
        </Typography>
        <Code
          title="tsconfig.json, for Svelte"
          value={contentMappers({ package: "@sveltejs/ts-content-mapper" })}
        />
        <Code
          title="tsconfig.json, for Vue"
          value={contentMappers({
            package: "@vue/content-mapper",
            extensions: [".vue"],
            options: { target: 3.5 },
          })}
        />
        <Typography>
          the one for Vue is still an alpha version, but our tests check a Vue
          and a Svelte component with every change, and both work.
        </Typography>
        <Typography>
          then run TypeSlayer like you always would. the compiler only uses
          content mappers with <InlineCode>--runExternalCode</InlineCode>, and
          TypeSlayer adds that by itself if your project needs it.
        </Typography>
        <Typography>
          one thing to know: for the code in a <InlineCode>.vue</InlineCode> or{" "}
          <InlineCode>.svelte</InlineCode> file, the compiler only says which
          file is slow, and not always which line. it looks at the TypeScript
          that the content mapper made of it, and the lines in there aren't
          yours.
        </Typography>
        <Typography>
          there are content mappers for Astro, MDX, Ember and CSS Modules too.
          we didn't try those, but they work the same way.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "data-storage",
    title: "where does TypeSlayer store my data?",
    name: "where the data is stored",
    summary:
      "the directories where TypeSlayer keeps its traces and everything else that it made, on Linux, macOS and Windows.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Stack>
          <Typography>
            Linux: <InlineCode>~/.local/share/typeslayer/</InlineCode>
          </Typography>
          <Typography>
            macOS:{" "}
            <InlineCode>~/Library/Application Support/typeslayer/</InlineCode>
          </Typography>
          <Typography>
            Windows: <InlineCode>%APPDATA%\typeslayer\</InlineCode>
          </Typography>
        </Stack>
        <Typography>
          then, from those locations, the outputs are stored in a{" "}
          <InlineCode>./outputs</InlineCode> directory.
        </Typography>
        <Typography>
          there's one more file if your desktop uses Wayland:{" "}
          <InlineCode>
            ~/.local/share/applications/typeslayer.desktop
          </InlineCode>
          . without it, the window has the logo of Wayland instead of ours.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "bug-report-contents",
    title: "what's in a bug report?",
    name: "what's in a bug report",
    summary:
      "every file in a TypeSlayer bug report, and how sensitive that is if your code isn't public.",
    body: (
      <Stack sx={{ gap: 1 }}>
        <Typography>
          it's a zip file, and you can make one with "report a bug" at the
          bottom of the app, or by asking your agent. both tell you which files
          are in there before anything happens with it. in the app you can also
          read every one of them, in{" "}
          <AppLink to="/raw-data/typeslayer-toml">Raw Data</AppLink>.
        </Typography>
        <Typography>
          it has what you wrote about the problem, the outputs that you
          generated (including texts that are in your types), your project's{" "}
          <InlineCode>package.json</InlineCode> and tsconfig, and TypeSlayer's
          settings. from the app also its log and what you did in it so far, and
          from your agent the report that it got, which quotes some of the lines
          that declare your types.
        </Typography>
        <Typography>
          none of your source files are in there. making one only saves it on
          your computer. you decide if you want to send it to me: with the
          feedback form, through your agent, or by email.
        </Typography>
        <Section
          title="how sensitive is the data in the outputs?"
          id="sensitivity"
        >
          <Typography>
            it's about as tame as data can get. if you're worried about your
            source code being exposed, you can rest easy. the trace files are
            generated by the TypeScript compiler, which means they contain only
            information about the types in your code, not the actual code
            itself.
          </Typography>
          <Typography>
            for that matter, too, all the data is stored in plaintext json so
            you can easily take a peek and see what exactly is in there
          </Typography>
          <Typography>
            playing devil's advocate: the only even-potentially sensitive
            information in the trace files is the file paths of your source code
            files and the names of your types.
          </Typography>
          <Typography>
            so if you're submitting a bug report and worried about getting in
            trouble with your employer, please ask first. that'd be a mondo
            bummer if you lost your job over trying to improve type performance,
            of all things.
          </Typography>
        </Section>
      </Stack>
    ),
  },
  {
    id: "feedback",
    title: "how do I send feedback?",
    name: "sending feedback",
    summary:
      "tell me what worked and what didn't, right here on the website, in the app, or through your agent.",
    body: <Feedback />,
  },
  {
    id: "data-tracking",
    title: "does TypeSlayer track me?",
    name: "analytics",
    summary:
      "what TypeSlayer and this website count, what they don't, and how to turn it off.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          yep! but only super anonymous data (in fact, the same data used to
          power the leaderboard). if that bothers you then you can turn it off
          with <InlineCode>--disable-analytics</InlineCode> or{" "}
          <InlineCode>TYPESLAYER_DISABLE_ANALYTICS=true</InlineCode> or setting{" "}
          <InlineCode>settings.disableAnalytics=true</InlineCode> in your{" "}
          <InlineCode>typeslayer.toml</InlineCode>.
        </Typography>
        <Typography>
          there's no evil empire here: it's very useful to have very basic
          "someone somewhere ran it at this time" diagnostics along with some
          some very very basic crash reporting.
        </Typography>
        <Typography>
          it couldn't be more transparent: the settings page shows an example of
          exactly what's sent for each event individually. so, if you consider
          things like "the number of types in your project" to be secret
          (completely independent of any way to link it back to you or your
          project) (??????) then in this case you really can "shut that whole
          thing down" (as the politicians say).
        </Typography>
        <Section title="does it know which packages I use?" id="packages">
          <Typography>
            only well-known public ones, like <InlineCode>zod</InlineCode> or{" "}
            <InlineCode>@types/react</InlineCode>: the ten that make the most
            types, and the ones that are in there more than once. that's to find
            out which libraries make TypeScript slow for everybody.{" "}
            <ExternalLink href="https://github.com/dimitropoulos/typeslayer/blob/main/packages/core/src/analytics/public_packages.rs">
              they're all in this list
            </ExternalLink>
            , and a name that isn't on it is never sent, so nobody finds out
            what your own packages are called.
          </Typography>
        </Section>
        <Section title="and when an agent uses it?" id="agent-analytics">
          <Typography>
            that follows the settings of the app. for that it's which of
            TypeSlayer's tools was called, by which program (like{" "}
            <InlineCode>claude-code</InlineCode>), how long it took, whether it
            worked, and how long your project took to type check. not what the
            agent asked about.
          </Typography>
        </Section>
        <Section title="and when it doesn't start?" id="launch-analytics">
          <Typography>
            then we'd like to know why, because otherwise we'd never hear about
            it. that's what went wrong (like{" "}
            <InlineCode>missing library: libwebkit2gtk-4.1.so.0</InlineCode>
            ), how far it got, after how long, and the versions of TypeSlayer,
            your operating system and Node.js. there are no names and no paths
            in it. it follows the same settings, and it tells you when it did
            that.
          </Typography>
        </Section>
        <Section title="and on the command line, or in CI?" id="cli-analytics">
          <Typography>
            that's which command it was, how long it took, whether it worked,
            and which CI it is (like GitHub Actions). for{" "}
            <InlineCode>check</InlineCode> also whether it found something,
            which limits it hit, and how many projects, types and type errors
            there are. with that come your version of TypeSlayer and your
            operating system. there are no paths, no names, and no code in it,
            and nothing that says whose project it is.
          </Typography>
          <Typography>
            to turn it off, use <InlineCode>--disable-analytics</InlineCode>, or
            set <InlineCode>TYPESLAYER_DISABLE_ANALYTICS=true</InlineCode> for
            your CI. on your own computer it also follows the settings of the
            app. if it can't be sent then nothing fails, and it never waits for
            more than two seconds.
          </Typography>
          <Typography>
            up to version 0.3.0 the command line didn't send anything.
          </Typography>
        </Section>
        <Section title="and this website?" id="website">
          <Typography>
            typeslayer.dev counts visits on its server: which page, which
            website you came from, your country and city, your internet
            provider, and your browser. there are no cookies, there's no script
            for it, and nobody else gets to see it.
          </Typography>
          <Typography>
            your IP address isn't stored. to know that two pages were the same
            visit, it keeps a hash of it with a random text that gets deleted
            after a day. so nobody can tell that you came back tomorrow, me
            included.
          </Typography>
        </Section>
      </Stack>
    ),
  },
  {
    id: "type-graph-moving",
    title: "why does the Type Graph keep moving?",
    name: "why the Type Graph moves",
    summary:
      "the Type Graph is a physics simulation of your types and how they're related. here's why it never stops.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          the Type Graph is a thing called a "force directed graph". it's a way
          of visualizing a graph where the nodes (in this case, your types) are
          connected by edges (in this case, the relationships between your
          types) via a physics simulation. the nodes are positioned based on the
          strength of the connections between them.
        </Typography>
        <Typography>
          the reason it's always moving is that the layout of the nodes is
          constantly being updated based on the strength of the connections
          between the nodes. the layout algorithm is designed to minimize the
          overall energy of the system, which means that the nodes are
          constantly moving towards a more stable configuration.
        </Typography>
        <Typography>
          eventually, the nodes will settle into a stable configuration (unless
          you change the filters, which will cause new/different forces to be in
          play, and thus get everything moving again).
        </Typography>
        <Typography>
          if that makes you wonder: "why can't you just have it start on the
          stable layout", then consider that it's <em>a live simulation</em>,
          which means that the to display the stable equilibrium state for a
          given set of filters you'd have to wait for the simulation to run
          until it reaches a stable state, which could take a while. so while
          it's equalizing... you might as well just see it in action. and that's
          exactly what it does.
        </Typography>
        <Divider />
        <Typography>
          if you want to stop the movement, you can click on the{" "}
          <Pause fontSize="small" /> (pause) icon in the top left corner of the
          Type Graph view. this will lock the current layout and prevent the
          nodes from moving.
        </Typography>
        <Typography>
          you can also hold your spacebar down to pause the movement of the
          nodes temporarily.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "testing-libraries",
    title: "how is testing a library different?",
    name: "testing a library",
    summary:
      "why the types of a library have to be measured with code that uses them, and how to do that.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          benchmarking the performance of types is actually quite akin to any
          other kid of performance testing. if I have a function in my library,
          let's say, and I want to test that function's performance.. what do I
          do? how do I do that? well.. I have to call the function. right?
        </Typography>
        <Typography>
          the "meta" of this whole "TypeScript types performance" thing is
          ultimately thinking about types as functions. for example a type with
          no generics is sorta like a function with no parameters. a type with
          one generic is sorta like a function with one parameter. and so on.
          that's what people mean when they say "type-level programming".
        </Typography>
        <Typography>
          so... to observe the real-world performance of your types, you have to
          make sure you're actually "calling" them, like a user might.
        </Typography>
        <Typography>
          in the simplest of terms, that could mean making sure that TypeSlayer
          is being passed the unit tests for your library, since there is where
          you're actually calling your library's types.
        </Typography>
        <Typography>
          but in more broad terms,{" "}
          <strong>
            it might be best to test your library by running TypeSlayer on a
            different real-world project that uses your library.
          </strong>{" "}
          that way you can ensure you're getting an accurate picture of how your
          types perform in a real-world scenario (exactly like you would want to
          do with any other kind of performance testing).
        </Typography>
      </Stack>
    ),
  },
  {
    id: "overwhelmed",
    title: "this is a lot. where do I start?",
    name: "where to look first",
    summary:
      "five steps to find out if your types are slow at all, and then which ones do it: treemap, Perfetto, findings, and the manual.",
    body: (
      <Stack
        sx={{
          gap: 2,
        }}
      >
        <Typography>ask yourself these questions:</Typography>
        <Step step={1}>
          <Stack
            direction="column"
            sx={{
              gap: 1,
            }}
          >
            <Heading
              id="is-there-a-problem"
              title={
                <>
                  is there <em>actually</em> a problem?
                </>
              }
            />
            <Typography>
              don't walk into any performance or analysis tool with preconceived
              notions. your goal is the pursuit of data and evidence. granted
              "my editor is slow" could absolutely be a piece of evidence - but
              that in itself is not enough. for example maybe it's slow because
              of an extension. now, if you add "my editor is slow and the CI is
              also slow and running <InlineCode>tsc</InlineCode> on the command
              line is slow" then you've got a good start.
            </Typography>
            <Typography>
              do, though, go into this ready to accept the possibility that
              nothing is wrong (unless you have aforementioned evidence).
            </Typography>
          </Stack>
        </Step>
        <Step step={2}>
          <Stack
            direction="column"
            sx={{
              gap: 1,
            }}
          >
            <Heading
              id="treemap"
              title={
                <>
                  is there an outlier in the{" "}
                  <AppLink to="/treemap">Treemap</AppLink>?
                </>
              }
            />
            <Typography>
              the treemap view is a great place to start. if there's one (or a
              few) rectangles that are <em>much larger</em> than the rest..
              that's a great place to start.
            </Typography>
            <Typography>
              make sure you understand, though, that these files may not be the
              specific files where you need to fix your types.{" "}
              <em>
                they might just be the first file to import the file (perhaps
                many times removed, down the chain).
              </em>
            </Typography>
          </Stack>
        </Step>
        <Step step={3}>
          <Stack
            direction="column"
            sx={{
              gap: 1,
            }}
          >
            <Heading
              id="perfetto"
              title={
                <>
                  does anything look weird in{" "}
                  <AppLink to="/perfetto">Perfetto</AppLink>?
                </>
              }
            />
            <Typography>
              yes, flamegraphs (which is the name of the graph Perfetto shows)
              can be intimidating - but they're such a powerful tool because you
              can quickly spot abnormalities. let's say you have a bunch of
              spans (that's the technical terms for all the little boxes) that
              are roughly equal in size and then there's one big huge one that
              dominates the rest. you're human (presumably) so use your highly
              advanced human skill of pattern matching (which, tragically,{" "}
              <ExternalLink href="https://github.com/tc39/proposal-pattern-matching">
                JavaScript still doesn't have
              </ExternalLink>
              ).
            </Typography>
            <Typography>
              once you've found a type (it'll show up in{" "}
              <InlineCode>args</InlineCode> under{" "}
              <InlineCode>sourceId</InlineCode> or{" "}
              <InlineCode>targetId</InlineCode>) you can start to investigate by
              taking that type id number and dropping it into the{" "}
              <AppLink to="/search">Search</AppLink> module.
            </Typography>
          </Stack>
        </Step>
        <Step step={4}>
          <Stack
            direction="column"
            sx={{
              gap: 1,
            }}
          >
            <Heading
              id="findings"
              title={
                <>
                  are there any <AppLink to="/findings">Findings</AppLink> that
                  stand out?
                </>
              }
            />
            <Typography>
              what does "stand out" mean? don't ask yourself "how big is a union
              that's <em>too big</em>" ask yourself "is there a union that's
              considerably larger than all the rest". that kind of logic goes
              for all the type metrics and type relation metrics. that's why
              they all have little bars next to them - to show you{" "}
              <em>relative scale</em> to other items in that list. the ones that
              are far ahead of the rest are red.
            </Typography>
            <Typography>
              beyond that, look for type-level limits that are being reached in
              your project that were errors but someone ignored with{" "}
              <InlineCode>@ts-ignore</InlineCode> or{" "}
              <InlineCode>@ts-expect-error</InlineCode>. these are definitely
              things you want to address, whether or not you're concerned with
              slowness.
            </Typography>
          </Stack>
        </Step>
        <Step step={5}>
          <Stack
            direction="column"
            sx={{
              gap: 1,
            }}
          >
            <Heading id="rtfm" title={<>sometimes, you still gotta RTFM</>} />
            <Typography>
              if you feel lost <em>conceptually speaking</em>, you might need to
              take a few minutes and read through TypeScript's own documentation
              on performance tracing.
            </Typography>
            <UsefulLinks />
          </Stack>
        </Step>
      </Stack>
    ),
  },
  {
    id: "consulting",
    title: "can I pay you to help me? 💸",
    name: "consulting",
    summary:
      "if your TypeScript is still slow, you can hire the person who made TypeSlayer to look at it.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          not me, Dimitri. I'm happily employed and not taking consulting gigs
          at the moment.
        </Typography>
        <Typography>
          <em>HOWEVZ</em> - Michigan TypeScript does have a small private
          program with some (currently 3) extremely excellent TypeScript experts
          that do consulting for exactly this kind of thing. I can promise
          they're the best from personal experience because it's their
          shoulder's that I cry on when I'm fighting with some arcane module
          resolution problem.
        </Typography>
        <Typography>
          of course, they're not cheap (
          <ExternalLink href="https://youtu.be/jE53O1PzmNU">see</ExternalLink>
          ), partly because they're literally the best in the world at this
          stuff (you probably know their names and you definitely know their
          work) - but I'm happy to connect you (enough people ask that we formed
          this small group).
        </Typography>
        <Typography>
          if and only if you're extremely interested:{" "}
          <AppLink to="/about">hollatcha boy</AppLink>.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "postinstall",
    title: "but I refuse to run postinstall scripts..",
    name: "postinstall scripts",
    summary:
      "how to run the TypeSlayer app and its CLI without postinstall scripts on Linux, macOS and Windows.",
    body: (
      <Stack sx={{ gap: 2 }}>
        <Typography>
          well lucky you, because you don't need them. the only one there is
          belongs to <InlineCode>typeslayer</InlineCode> (the app), and all it
          does is download the binary for your platform if your package manager
          didn't install that already. <InlineCode>@typeslayer/cli</InlineCode>{" "}
          doesn't have any.
        </Typography>
        <Table
          head={["how", "the app", "the CLI"]}
          rows={[
            ["the usual way", "`npx typeslayer`", "`npx @typeslayer/cli`"],
            ["has a postinstall script", "yes", "no"],
            [
              "without scripts",
              "`npx --ignore-scripts typeslayer`",
              "`npx --ignore-scripts @typeslayer/cli`",
            ],
            [
              "on Linux, directly",
              "`npx @typeslayer/linux-x64`",
              "`npx @typeslayer/cli-linux-x64`",
            ],
            [
              "on macOS, directly",
              "`npx @typeslayer/darwin-arm64`",
              "`npx @typeslayer/cli-darwin-arm64`",
            ],
            [
              "on Windows, directly",
              "`npx @typeslayer/win32-x64`",
              "`npx @typeslayer/cli-win32-x64`",
            ],
          ]}
        />
        <Typography>
          without the script, the binary has to come from an optional
          dependency, so don't leave those out (like with{" "}
          <InlineCode>--omit=optional</InlineCode>).
        </Typography>
      </Stack>
    ),
  },
  {
    id: "monorepo",
    title: "how do I use this with a monorepo?",
    name: "monorepos",
    summary:
      "how to find the slowest package in a monorepo, and look at each of them in TypeSlayer.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>one step at a time.</Typography>
        <Typography>
          down, Lassie. the app is very single-package focused, so pick one
          package in your monorepo to analyze at a time.
        </Typography>
        <Typography>
          to find out which one, run{" "}
          <InlineCode>npx @typeslayer/cli find-projects --measure</InlineCode>{" "}
          in the root. it type checks all of them, and lists the slowest ones
          first. your agent can do the same, if you ask it to.
        </Typography>
        <Typography>
          and to keep an eye on all of them,{" "}
          <DocLink id="ci">your CI can check several at once</DocLink>.
        </Typography>
      </Stack>
    ),
  },
  {
    id: "yarn-pnp",
    title: "does it work with Yarn Plug'n'Play?",
    name: "Yarn Plug'n'Play",
    summary:
      "TypeScript 7 doesn't support Yarn Plug'n'Play yet, so TypeSlayer can't look at a project that uses it. here's what to do instead.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          not yet, because TypeScript 7 doesn't. it can't find any of your
          packages, so you get{" "}
          <InlineCode>TS2307: Cannot find module</InlineCode> for all of them.
          it's the same if you run <InlineCode>yarn tsc</InlineCode> yourself.
        </Typography>
        <Typography>
          until then, tell Yarn to make a normal{" "}
          <InlineCode>node_modules</InlineCode>. put this in{" "}
          <InlineCode>.yarnrc.yml</InlineCode>, and run{" "}
          <InlineCode>yarn install</InlineCode>:
        </Typography>
        <Code value="nodeLinker: node-modules" disableSyntaxHighlighting />
        <Typography>
          if you don't want that in your project, do it in a separate git
          worktree. what makes your types slow is the same in there.
        </Typography>
        <Typography>
          TypeSlayer is ready for it, so once TypeScript can do it, this works
          without changing anything.{" "}
          <ExternalLink href="https://github.com/microsoft/TypeScript/issues/63769">
            this is where they're talking about that
          </ExternalLink>
          .
        </Typography>
      </Stack>
    ),
  },
  {
    id: "manual-mode",
    title: "what if I already have trace files?",
    name: "your own trace files",
    summary:
      "how to open the trace.json, types.json and CPU profile that you already have in TypeSlayer.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          if you already have the <InlineCode>trace.json</InlineCode> and{" "}
          <InlineCode>types_0.json</InlineCode> (and{" "}
          <InlineCode>types_1.json</InlineCode>, etc.) files generated from
          previous runs of <InlineCode>tsc --generateTrace</InlineCode> with
          TypeScript 7.1 or later, you can still use TypeSlayer. I'm reluctant
          to give you these instructions because if <em>the reason</em> you
          didn't use TypeSlayer to generate the trace is that something is wrong
          with TypeSlayer, I'd really like to know about it. consider these
          instructions a last resort.
        </Typography>
        <Typography>
          so whatch'yer gonna do is take your trace files and navigate to{" "}
          <AppLink to="/raw-data/trace-json">Raw Data | trace.json</AppLink> .
          there, you'll find an <InlineCode>upload</InlineCode> button. those
          files always belong together, so if you upload one of them, TypeSlayer
          will find the others that are next to it.
        </Typography>
        <Typography>
          once that completes, go to{" "}
          <AppLink to="/raw-data/analyze-trace">
            Raw Data | analyze-trace.json
          </AppLink>{" "}
          and{" "}
          <AppLink to="/raw-data/type-graph">
            Raw Data | type-graph.json
          </AppLink>{" "}
          and hit the <InlineCode>regenerate</InlineCode> button on both of
          those pages.
        </Typography>
        <Typography>
          (and if you have a cpu profile, then upload that - but the only module
          that uses that is SpeedScope, so it's not strictly necessary the way
          the other files are).
        </Typography>
      </Stack>
    ),
  },
  {
    id: "going-for-a-while",
    title: "what if it's been going for a long time?",
    name: "when it takes too long",
    summary:
      "what to do when generating a trace doesn't finish, and how to find out if it's TypeSlayer or the TypeScript compiler.",
    body: (
      <Stack
        sx={{
          gap: 1,
        }}
      >
        <Typography>
          the first question on your mind might be "how long is a while?". the
          leaderboard is a tool that can help you understand that!
        </Typography>
        <Typography>
          in this situation, the very first debugging step is to go to the
          "customize flags" button in the <AppLink to="/start">Start</AppLink>{" "}
          module and copy the example script you see there. then open a terminal
          (completely outside of TypeSlayer) and run that command (make sure
          it's from the path shown in TypeSlayer). this will tell you if it's a
          TypeSlayer bug - or something upstream at the level of the TypeScript
          compiler.
        </Typography>
        <Typography>
          failing that - please submit a bug report! you can generate one with
          "report a bug" (<BugReport sx={{ verticalAlign: "sub" }} />) at the
          bottom of the app.
        </Typography>
      </Stack>
    ),
  },
];
