import { Box, Stack, Typography } from "@mui/material";
import {
  Bar,
  CellText,
  codeStyles,
  headingStyles,
  InlineCode,
  Molten,
  plateStyles,
} from "@typeslayer/common";
import { lowercaseSentences, WithCode } from "@typeslayer/docs";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { OpenablePath } from "../../components/openable-path";
import { CopyPromptButton, Page, PageLink } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { formatMicroseconds } from "../../components/utils";
import {
  type Magnet,
  type OriginOfTypes,
  useGetAppStats,
  useWhy,
} from "../../hooks/tauri-hooks";
import { CategoryHeader } from "./category-header";
import { MappedPanel, RemadePanel } from "./patterns";

const percent = (share: number) =>
  `${(share * 100).toFixed(share < 0.01 ? 1 : 0)}%`;

const nameOf = ({ kind, name }: OriginOfTypes) =>
  ({
    package: name,
    project: "the files of the project",
    typescript: "TypeScript's own lib files",
    nowhere: "not declared anywhere",
  })[kind];

const meaningOf = ({ kind }: OriginOfTypes) =>
  kind === "nowhere"
    ? "unions, and parts of the others with something filled in"
    : undefined;

const promptFor = ({ name, path, line, sources, advice, mentions }: Magnet) =>
  `TypeScript compares at least ${sources.toLocaleString()} different types with \`${name}\` (${path}:${line}), and works out all of its members again for each of them. These lines ask for it, and the first ones are the most likely cause:\n${mentions
    .map(mention => `- ${mention.path}:${mention.line}  ${mention.code ?? ""}`)
    .join(
      "\n",
    )}\n\nChange the ones that don't need all of it, so that they ask for something smaller: a base type, or an \`interface\` with only what's used. ${advice ?? ""} Keep the types that come out of it the same. Then use the \`benchmark\` tool of TypeSlayer before and after, to see that there are no new errors, and how many types it saves.`;

const MagnetPanel = ({ magnet }: { magnet: Magnet }) => (
  <Box component="section" sx={{ ...plateStyles, p: 2.5 }}>
    <Stack
      direction="row"
      sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap" }}
    >
      <Box sx={{ flex: "1 1 460px" }}>
        <Typography variant="h4" component="h2">
          {magnet.sources.toLocaleString()} different types are compared with{" "}
          <PageLink
            to="/search/$typeId"
            params={{ typeId: String(magnet.id) }}
            sx={codeStyles}
          >
            {magnet.name}
          </PageLink>
        </Typography>
        <Typography sx={{ mt: 1, maxWidth: 760 }}>
          at least, and that took about {formatMicroseconds(magnet.ms * 1000)}.
          the compiler works out every property and method of both sides, again
          for each of them.{" "}
          {magnet.package && (
            <>
              that's a big part of why {percent(magnet.share)} of all types are
              from <InlineCode>{magnet.package}</InlineCode>.
            </>
          )}
        </Typography>
      </Box>
      <CopyPromptButton prompt={promptFor(magnet)} />
    </Stack>
    <Typography variant="h5" component="h3" sx={{ mt: 2.5 }}>
      what to do
    </Typography>
    <Typography sx={{ mt: 0.5, maxWidth: 860 }}>
      most often it's one constraint, parameter or union that asks for all of{" "}
      <InlineCode>{magnet.name}</InlineCode> and only needs a part of it. ask
      for something smaller there: a base type, or an{" "}
      <InlineCode>interface</InlineCode> with only what's used.
    </Typography>
    {magnet.advice && (
      <Typography component="div" sx={{ mt: 1, maxWidth: 860 }}>
        <WithCode>{lowercaseSentences(magnet.advice)}</WithCode>
      </Typography>
    )}
    <Typography variant="h5" component="h3" sx={{ mt: 2.5 }}>
      {magnet.mentions.length === 0
        ? "no line of the project mentions it"
        : "the lines that ask for it, the most likely ones first"}
    </Typography>
    {magnet.mentions.length === 0 && (
      <Typography>
        so it's a dependency that asks for it. look at what you pass to that.
      </Typography>
    )}
    <Box component="ol" sx={{ m: 0, mt: 1, p: 0, listStyle: "none" }}>
      {magnet.mentions.map(({ path, line, code }) => (
        <Box
          component="li"
          key={`${path}:${line}`}
          sx={{ py: 1, borderTop: 1, borderColor: "divider" }}
        >
          <OpenablePath absolutePath={path} line={line} character={1} />
          <Box sx={{ ...codeStyles, overflowX: "auto", whiteSpace: "pre" }}>
            {code}
          </Box>
        </Box>
      ))}
    </Box>
  </Box>
);

/** Which packages the types are from, and what they're all compared with */
export const Origins = () => {
  const { data: why, isLoading } = useWhy();
  const { data: stats } = useGetAppStats();

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!why || !stats || stats.typesCount === 0) {
    return <NoData />;
  }

  const largest = why.origins[0]?.types ?? 1;
  return (
    <Page width={1240}>
      <CategoryHeader title="Type Origins">
        making types is most of what the compiler does, so this says more than
        how long each file took. if one package has a large share, then some
        line in your project asks for a lot of it.
      </CategoryHeader>
      {why.magnets.map(magnet => (
        <MagnetPanel key={magnet.id} magnet={magnet} />
      ))}
      {why.mapped.map(mapped => (
        <MappedPanel key={`${mapped.path}:${mapped.line}`} mapped={mapped} />
      ))}
      {why.remade.map(remade => (
        <RemadePanel key={remade.path} remade={remade} />
      ))}
      <Box sx={{ overflowX: "auto" }}>
        <Box component="table" sx={tableStyles}>
          <thead>
            <tr>
              <th>declared in</th>
              <th className="number">types</th>
              <th className="number">of all types</th>
              <th aria-label="share" />
            </tr>
          </thead>
          <tbody>
            {why.origins.map(origin => (
              <tr key={`${origin.kind} ${origin.name}`}>
                <th scope="row">
                  <CellText>{nameOf(origin)}</CellText>
                  {meaningOf(origin) && (
                    <Typography variant="body2" color="textSecondary">
                      {meaningOf(origin)}
                    </Typography>
                  )}
                </th>
                <td className="number">{origin.types.toLocaleString()}</td>
                <td className="number">
                  <Box sx={{ ...headingStyles, fontSize: "1.3rem" }}>
                    {why.magnets.some(
                      magnet =>
                        magnet.package && magnet.package === origin.name,
                    ) ? (
                      <Molten>
                        {percent(origin.types / stats.typesCount)}
                      </Molten>
                    ) : (
                      percent(origin.types / stats.typesCount)
                    )}
                  </Box>
                </td>
                <td style={{ width: 200 }}>
                  <Bar share={origin.types / largest} />
                </td>
              </tr>
            ))}
          </tbody>
        </Box>
      </Box>
    </Page>
  );
};
