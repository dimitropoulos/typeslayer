import { Box, Stack, Typography } from "@mui/material";
import {
  CellText,
  codeStyles,
  InlineCode,
  plateStyles,
} from "@typeslayer/common";
import { lowercaseSentences, WithCode } from "@typeslayer/docs";
import type { ReactNode } from "react";
import { OpenablePath } from "../../components/openable-path";
import { CopyPromptButton } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { fileName, formatMicroseconds } from "../../components/utils";
import type {
  LiteralData,
  MappedType,
  RemadeUnions,
  SlowCalls,
  TwicePackage,
} from "../../hooks/tauri-hooks";

const percent = (share: number) => `${(share * 100).toFixed(0)}%`;

const Panel = ({
  title,
  prompt,
  children,
}: {
  title: string;
  prompt: string;
  children: ReactNode;
}) => (
  <Box component="section" sx={{ ...plateStyles, p: 2.5 }}>
    <Stack
      direction="row"
      sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap", mb: 1 }}
    >
      <Typography variant="h4" component="h2" sx={{ flex: "1 1 460px" }}>
        {title}
      </Typography>
      <CopyPromptButton prompt={prompt} />
    </Stack>
    <Stack sx={{ gap: 1.5, maxWidth: 1000 }}>{children}</Stack>
  </Box>
);

/** A mapped type that makes the same properties for every type argument */
export const MappedPanel = ({
  mapped: { name, path, line, package: from, times, properties, share, over },
}: {
  mapped: MappedType;
}) => {
  const what = over ?? "a large type";
  return (
    <Panel
      title={`${name} is made ${times.toLocaleString()} times, each time with all of its properties`}
      prompt={`TypeScript makes the mapped type \`${name}\` (${path}:${line}${from ? `, from the package ${from}` : ""}) ${times.toLocaleString()} times. It goes over everything in ${what}, and that's done again for every different type argument, also for properties that are always the same. That's about ${properties.toLocaleString()} properties, around ${percent(share)} of everything that the compiler keeps.\n\nMake the part that doesn't depend on the type argument only once: put it in an interface without type parameters, and only map over the few properties that are really different. ${from ? `See first if a newer version of ${from} is better. If not, then try the change on its declarations in node_modules to see what it saves, and write down what to tell its maintainers. ` : ""}Use the \`benchmark\` tool of TypeSlayer before and after, to see that there are no new errors, and how much time it saves.`}
    >
      <Typography>
        it's a mapped type that goes over everything in{" "}
        {over ? <InlineCode>{over}</InlineCode> : what}, and the compiler does
        that again for every different type argument, also for properties that
        are always the same. that's about{" "}
        <strong>{properties.toLocaleString()} properties</strong>, around{" "}
        {percent(share)} of all. they aren't in the number of types, so that
        looks fine.
      </Typography>
      <OpenablePath absolutePath={path} line={line} character={1} />
      <Typography variant="h5" component="h3">
        what to do
      </Typography>
      <Typography>
        {from ? (
          <>
            nothing in your project is wrong. everyone who uses{" "}
            <InlineCode>{from}</InlineCode> pays for it. see if a newer version
            is better, and if not, then it's worth telling its maintainers, with
            these numbers.
          </>
        ) : (
          <>
            put what doesn't depend on the type argument in an interface without
            type parameters, so that it's made once, and only map over the few
            properties that are really different.
          </>
        )}
      </Typography>
    </Panel>
  );
};

/** Where the cost comes from when objects with a large type are spread */
export const RemadePanel = ({ remade }: { remade: RemadeUnions }) => {
  const { types, share, different, spreads } = remade;
  const whose = remade.package ?? fileName(remade.path);
  return (
    <Panel
      title={`${percent(share)} of all types are unions that existed already`}
      prompt={`TypeScript makes ${types.toLocaleString()} unions with types of ${whose} that existed already (${percent(share)} of all types). That happens when an object is spread whose type has a lot of optional properties. These have a type that's written down, and are spread the most:\n${spreads
        .map(
          ({ name, typeName, path, line, times }) =>
            `- \`${name}: ${typeName}\` ${path}:${line}, ${times.toLocaleString()} times`,
        )
        .join(
          "\n",
        )}\n\nIt's found by name, so see if it's the right type first. Then use \`satisfies\` instead of the annotation or the return type, for these and all others like them, so that they keep the small type of what's in them. Don't change what the code does. Use the \`benchmark\` tool of TypeSlayer before and after, to see that there are no new errors, and how many types and how much time it saves.`}
    >
      <Typography>
        {different.toLocaleString()} different unions with types of{" "}
        <InlineCode>{whose}</InlineCode> are made again and again. that's what
        happens when an object is spread whose type has a lot of optional
        properties: <InlineCode>{"{ ...a, ...b }"}</InlineCode> makes a union
        for every property that <InlineCode>b</InlineCode> could have, and not
        only for those that are in it. they're small, so this is more about
        memory than about time.
      </Typography>
      <Typography variant="h5" component="h3">
        what to do
      </Typography>
      <Typography>
        keep the small type of what's really in there:{" "}
        <InlineCode>{"const b = { … } satisfies Css"}</InlineCode> instead of{" "}
        <InlineCode>{"const b: Css = { … }"}</InlineCode>, and the same in what
        a function returns.
      </Typography>
      {spreads.length > 0 && (
        <Box sx={{ overflowX: "auto" }}>
          <Box component="table" sx={tableStyles}>
            <thead>
              <tr>
                <th>has a type that's written down</th>
                <th>where</th>
                <th className="number">spread</th>
              </tr>
            </thead>
            <tbody>
              {spreads.map(({ name, typeName, path, line, times }) => (
                <tr key={name}>
                  <Box component="td" sx={codeStyles}>
                    <CellText>
                      {name}: {typeName}
                    </CellText>
                  </Box>
                  <td>
                    <OpenablePath
                      absolutePath={path}
                      line={line}
                      character={1}
                    />
                  </td>
                  <td className="number">
                    {times === 1 ? "once" : `${times.toLocaleString()} times`}
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
      )}
    </Panel>
  );
};

/** A package whose source code and declarations are both in the program */
export const TwicePanel = ({ twice }: { twice: TwicePackage[] }) => (
  <Panel
    title={
      twice.length === 1
        ? "one package is there as source code and as declarations"
        : `${twice.length} packages are there as source code and as declarations`
    }
    prompt={`TypeScript checks the source code of these packages, although their declarations are in the program as well. So it makes all of their types twice, and those of everything that they use:\n${twice
      .map(
        ({ path, built, files, imports }) =>
          `- ${path}: ${files.toLocaleString()} files are also in ${built}. ${imports.length === 0 ? "I don't know what imports the source code" : `The source code is imported in ${imports.map(place => `${place.path}:${place.line}`).join(", ")}`}`,
      )
      .join(
        "\n",
      )}\n\nMost likely that isn't on purpose. Change these imports, so that they use the package like the others do. Use the \`benchmark\` tool of TypeSlayer before and after, to see that there are no new errors, and how much time it saves.`}
  >
    <Typography>
      one import with a path into <InlineCode>src</InlineCode> is enough for
      that. then the compiler makes every type of the package twice, and those
      of everything that it uses.
    </Typography>
    <Typography variant="h5" component="h3">
      what to do
    </Typography>
    <Typography>
      import from the package like everyone else does, without{" "}
      <InlineCode>/src</InlineCode> in the path.
    </Typography>
    <Box sx={{ overflowX: "auto" }}>
      <Box
        component="table"
        sx={{
          ...tableStyles,
          "& th, & td": { ...tableStyles["& th, & td"], verticalAlign: "top" },
        }}
      >
        <thead>
          <tr>
            <th>source code and declarations</th>
            <th>what imports the source code</th>
            <th className="number">files</th>
            <th className="number">types</th>
          </tr>
        </thead>
        <tbody>
          {twice.map(({ path, built, files, types, imports }) => (
            <tr key={path}>
              <td>
                <OpenablePath absolutePath={path} />
                <OpenablePath absolutePath={built} />
              </td>
              <td>
                {imports.length === 0
                  ? "TypeSlayer didn't find it"
                  : imports.map(place => (
                      <OpenablePath
                        key={place.path}
                        absolutePath={place.path}
                        line={place.line}
                        character={1}
                      />
                    ))}
              </td>
              <td className="number">{files.toLocaleString()}</td>
              <td className="number">{types.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </Box>
    </Box>
  </Panel>
);

/** Calls that are too short to be a hot spot, and aren't when they're added up */
export const SlowCallsPanel = ({ calls }: { calls: SlowCalls[] }) => (
  <Panel
    title="calls that are slow together"
    prompt={`Calls of these functions take long to type check when they're added up, although none of them does by itself:\n${calls
      .map(
        ({ name, ms, share, places, example, declared }) =>
          `- \`${name}\`: about ${formatMicroseconds(ms * 1000)} (${percent(share)}) in at least ${places.toLocaleString()} places, like ${example.path}:${example.line}${declared ? `. declared at ${declared.path}:${declared.line}` : ""}`,
      )
      .join(
        "\n",
      )}\n\nFind out what makes the signature expensive, and make it cheaper without changing what the calls accept and return. The topic \`fixes\` of TypeSlayer's \`guide\` tool has what helps. Check with the \`benchmark\` and \`inspect\` tools.`}
  >
    <Typography>
      none of these is slow by itself, so they aren't in the list of hot spots.
      every call pays for what the signature asks for, so that's what to make
      cheaper. short calls are only in the trace now and then, so the times are
      an estimate.
    </Typography>
    <Box sx={{ overflowX: "auto" }}>
      <Box component="table" sx={tableStyles}>
        <thead>
          <tr>
            <th>calls of</th>
            <th>declared at</th>
            <th>one of the slowest</th>
            <th className="number">places</th>
            <th className="number">time</th>
          </tr>
        </thead>
        <tbody>
          {calls.map(
            ({ name, ms, share, places, example, declared, candidates }) => (
              <tr key={name}>
                <Box component="td" sx={codeStyles}>
                  <CellText>{name}</CellText>
                </Box>
                <td>
                  {declared ? (
                    <OpenablePath
                      absolutePath={declared.path}
                      line={declared.line}
                      character={1}
                    />
                  ) : (
                    <Typography variant="body2" color="textSecondary">
                      {candidates > 0
                        ? `one of ${candidates.toLocaleString()} with that name, see where it's called`
                        : "not in the project, so there's rarely something to do"}
                    </Typography>
                  )}
                </td>
                <td>
                  <OpenablePath
                    absolutePath={example.path}
                    line={example.line}
                    character={1}
                  />
                </td>
                <td className="number">{places.toLocaleString()}</td>
                <td className="number">
                  {formatMicroseconds(ms * 1000)} ({percent(share)})
                </td>
              </tr>
            ),
          )}
        </tbody>
      </Box>
    </Box>
    {calls.map(
      ({ name, advice }) =>
        advice && (
          <Typography key={name} component="div">
            <InlineCode>{name}</InlineCode>:{" "}
            <WithCode>{lowercaseSentences(advice)}</WithCode>
          </Typography>
        ),
    )}
  </Panel>
);

const isByHand = ({ isGenerated }: LiteralData) => !isGenerated;

const sizeOf = ({
  lines,
  isGenerated,
}: Pick<LiteralData, "lines" | "isGenerated">) =>
  isGenerated ? "generated, on one line" : `${lines.toLocaleString()} lines`;

/** Large literals, where nobody needs a type for every line */
export const DataPanel = ({ data }: { data: LiteralData[] }) => (
  <Panel
    title="data that's checked like code"
    prompt={`These literals are only data, and type checking them takes a noticeable part of the time:\n${data
      .map(
        ({ path, line, ms, share, ...literal }) =>
          `- ${path}:${line}, ${sizeOf(literal)}, ${formatMicroseconds(ms * 1000)} (${percent(share)})`,
      )
      .join(
        "\n",
      )}\n\n${data.some(isByHand) ? "Keep the data in a \`.js\` or \`.json\` file, and put a declaration next to it that only says what kind of data it is (\`users.d.ts\` for \`users.js\`, and \`users.d.json.ts\` with the compiler option \`allowArbitraryExtensions\` for \`users.json\`). Make sure that it's still loaded the same way at runtime. " : ""}${data.every(isByHand) ? "" : "For what's generated: change what generates it, so that the file starts with \`// @ts-nocheck\` and what's exported has a small type, like \`Promise<Record<string, unknown>>\`. It needs both. "}Check with the \`benchmark\` tool of TypeSlayer.`}
  >
    <Typography>
      the compiler makes a type for everything in there, and most likely nobody
      needs those.
    </Typography>
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: "none" }}>
      {data.map(({ path, line, ms, share, ...literal }) => (
        <Box
          component="li"
          key={`${path}:${line}`}
          sx={{ py: 1, borderTop: 1, borderColor: "divider" }}
        >
          <OpenablePath absolutePath={path} line={line} character={1} />
          <Typography variant="body2" color="textSecondary">
            {sizeOf(literal)}, {formatMicroseconds(ms * 1000)} ({percent(share)}
            )
          </Typography>
        </Box>
      ))}
    </Box>
    <Typography variant="h5" component="h3">
      what to do
    </Typography>
    {!data.every(isByHand) && (
      <Typography>
        for what's generated: change what generates it, so that the file starts
        with <InlineCode>{"// @ts-nocheck"}</InlineCode> <strong>and</strong>{" "}
        what's exported has a small type, like{" "}
        <InlineCode>{"Promise<Record<string, unknown>>"}</InlineCode>. one of
        them alone doesn't help.
      </Typography>
    )}
    {data.some(isByHand) && (
      <Typography>
        keep the data in a <InlineCode>.js</InlineCode> or{" "}
        <InlineCode>.json</InlineCode> file, and put a declaration next to it
        that only says what kind of data it is. for{" "}
        <InlineCode>users.js</InlineCode> that's{" "}
        <InlineCode>users.d.ts</InlineCode>, and for{" "}
        <InlineCode>users.json</InlineCode> it's{" "}
        <InlineCode>users.d.json.ts</InlineCode> with the compiler option{" "}
        <InlineCode>allowArbitraryExtensions</InlineCode>.
      </Typography>
    )}
  </Panel>
);
