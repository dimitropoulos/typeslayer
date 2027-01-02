import { Box, Stack, Typography } from "@mui/material";
import {
  CellText,
  headingStyles,
  InlineCode,
  Molten,
} from "@typeslayer/common";
import { CenterLoader } from "../../components/center-loader";
import { Code } from "../../components/code";
import { NoData } from "../../components/no-data";
import { OpenablePath } from "../../components/openable-path";
import { CopyPromptButton, Page } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { friendlyPath } from "../../components/utils";
import {
  useAnalyzeTrace,
  useProjectRoot,
  useRelativePaths,
  useWhy,
} from "../../hooks/tauri-hooks";
import type { DuplicatedPackage } from "../../types/analyze-trace";
import { CategoryHeader } from "./category-header";
import { TwicePanel } from "./patterns";

/** The project that a package is installed in */
const ownerOf = (path: string) =>
  path.slice(0, Math.max(0, path.search(/[\\/]node_modules[\\/]/)));

const countMajors = ({ instances }: DuplicatedPackage) =>
  new Set(instances.map(({ version }) => version.split(".")[0])).size;

const promptFor = (packages: DuplicatedPackage[]) =>
  `TypeScript loads more than one copy of these packages:\n${packages
    .map(
      ({ name, instances }) =>
        `- ${name}: ${instances.map(({ version, path }) => `${version} (${path})`).join(", ")}`,
    )
    .join(
      "\n",
    )}\n\nFind out with the package manager of this project why (for example \`pnpm why <package>\`), and get to one version of each where that's possible. Then check with the \`benchmark\` tool of TypeSlayer that type checking works and is faster than before.`;

export const DuplicatePackages = () => {
  const { data: analyzeTrace, isLoading } = useAnalyzeTrace();
  const { data: projectRoot } = useProjectRoot();
  const { data: relativePaths } = useRelativePaths();
  const { data: why } = useWhy();

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!analyzeTrace) {
    return <NoData />;
  }

  const packages = analyzeTrace.duplicatePackages;
  const twice = why?.twice ?? [];
  const twicePanel = twice.length > 0 && <TwicePanel twice={twice} />;
  if (packages.length === 0) {
    return (
      <Page {...(twicePanel ? { width: 1240 } : {})}>
        <CategoryHeader
          title="no duplicate packages found"
          {...(twicePanel ? {} : { color: "success.main" })}
        >
          {twicePanel ? (
            <strong>but one is there in two ways.</strong>
          ) : (
            <strong>that's a good thing!</strong>
          )}{" "}
          with two versions of a package, the compiler reads and checks both of
          them, and the same type from two versions is never the same.
        </CategoryHeader>
        {twicePanel}
      </Page>
    );
  }

  const owners = [
    ...new Set(
      packages.flatMap(({ instances }) =>
        instances.map(({ path }) => ownerOf(path)),
      ),
    ),
  ];

  return (
    <Page width={1240}>
      <Stack
        direction="row"
        sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap" }}
      >
        <Box sx={{ flex: "1 1 460px" }}>
          <CategoryHeader title="Duplicate Packages">
            <strong>
              {packages.length === 1
                ? "one package is"
                : `${packages.length.toLocaleString()} packages are`}{" "}
              in your project more than once.
            </strong>{" "}
            the compiler reads and checks every one of them, and the same type
            from two versions is never the same.
          </CategoryHeader>
        </Box>
        <CopyPromptButton prompt={promptFor(packages)} />
      </Stack>

      {twicePanel}

      <Box sx={{ overflowX: "auto" }}>
        <Box
          component="table"
          sx={{
            ...tableStyles,
            "& th, & td": {
              ...tableStyles["& th, & td"],
              py: 1.5,
              verticalAlign: "top",
            },
          }}
        >
          <thead>
            <tr>
              <th>package</th>
              <th className="number">copies</th>
              {owners.map(owner => (
                <th key={owner}>
                  {friendlyPath(owner || "/", projectRoot, relativePaths)}
                </th>
              ))}
              <th>find out why</th>
            </tr>
          </thead>
          <tbody>
            {packages.map(duplicate => {
              const { name, instances } = duplicate;
              const majors = countMajors(duplicate);
              return (
                <tr key={name}>
                  <th scope="row">
                    <CellText>{name}</CellText>
                    <Typography
                      variant="body2"
                      color="textSecondary"
                      sx={{ width: "fit-content" }}
                    >
                      {majors === 1
                        ? "one major version"
                        : `${majors} major versions`}
                    </Typography>
                  </th>
                  <td className="number">
                    <Box
                      sx={{
                        ...headingStyles,
                        display: "inline-block",
                        fontSize: "1.5rem",
                        lineHeight: 1,
                        fontWeight: 700,
                      }}
                    >
                      <Molten>{instances.length}</Molten>
                    </Box>
                  </td>
                  {owners.map(owner => (
                    <td key={owner}>
                      {instances
                        .filter(({ path }) => ownerOf(path) === owner)
                        .map(({ path, version }) => (
                          <Box
                            key={path}
                            title={path}
                            sx={{ display: "grid", justifyItems: "start" }}
                          >
                            <strong>{version}</strong>
                            <OpenablePath absolutePath={path} />
                          </Box>
                        ))}
                    </td>
                  ))}
                  <td>
                    <Code lang="bash" value={`pnpm why ${name}`} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Box>
      </Box>

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
          gap: 5,
        }}
      >
        <Box>
          <Typography variant="h4" component="h2">
            what to do
          </Typography>
          <Box component="ol" sx={{ pl: 2.5, "& li": { mb: 0.75 } }}>
            <li>run the command, to see who wants which version</li>
            <li>
              update the older one, or set one version for everything (a{" "}
              <InlineCode>catalog</InlineCode>, or{" "}
              <InlineCode>overrides</InlineCode>)
            </li>
            <li>install, and run TypeSlayer again</li>
          </Box>
        </Box>
        <Box>
          <Typography variant="h4" component="h2">
            good to know
          </Typography>
          <Typography color="textSecondary" sx={{ mt: 1 }}>
            TypeScript doesn't keep track of where these were included from, but
            at least now you know they're there. your package manager knows the
            rest (or just look at your lockfile).
          </Typography>
        </Box>
      </Box>
    </Page>
  );
};
