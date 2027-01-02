import Replay from "@mui/icons-material/Replay";
import { Alert, Box, Button, Stack, Typography } from "@mui/material";
import {
  cellSelectionStyles,
  CellText,
  Code,
  Headline,
  headingStyles,
  Mark,
  Molten,
  plateStyles,
} from "@typeslayer/common";
import { Page, PageButton, PageLink } from "../../components/page";
import {
  fileName,
  formatElapsed,
  stripPackageJson,
} from "../../components/utils";
import { useRun } from "../../contexts/run-context";
import {
  useProjectRoot,
  useSelectedTsconfig,
  useTypeErrors,
  useWhy,
} from "../../hooks/tauri-hooks";
import { type Finding, useFindings, useTotals } from "../findings/use-findings";
import { CompilerErrors, findErrors } from "./compiler-errors";
import { Largest } from "./largest";

const Stat = ({
  value,
  label,
}: {
  value: number | string | undefined;
  label: string;
}) => (
  <Box sx={{ ...plateStyles, flex: "1 1 180px", px: 2.5, py: 1.75 }}>
    <Box sx={{ ...headingStyles, fontSize: "2.2rem", fontWeight: 700 }}>
      {value?.toLocaleString() ?? "…"}
    </Box>
    <Typography color="textSecondary">{label}</Typography>
  </Box>
);

const Row = ({
  finding: { title, value, meaning, isProblem, to, link },
}: {
  finding: Finding;
}) => (
  <Box component="tr">
    <Box component="td" sx={{ width: 28 }}>
      <Mark kind={isProblem ? "problem" : "fine"} />
    </Box>
    <Box component="th" scope="row" sx={{ whiteSpace: "nowrap" }}>
      <CellText>{title}</CellText>
    </Box>
    <Box
      component="td"
      sx={{
        ...headingStyles,
        fontSize: "1.4rem",
        fontWeight: 700,
        textAlign: "right",
        whiteSpace: "nowrap",
        color: isProblem ? "primary.light" : "text.primary",
      }}
    >
      <CellText>{value}</CellText>
    </Box>
    <Box component="td" sx={{ color: "text.secondary", width: "100%" }}>
      <CellText>{meaning}</CellText>
    </Box>
    <Box component="td" sx={{ whiteSpace: "nowrap", textAlign: "right" }}>
      <CellText>
        <PageLink to={to}>{link}</PageLink>
      </CellText>
    </Box>
  </Box>
);

/** They don't stop anything, but what's missing isn't measured */
const TypeErrors = ({ errors }: { errors: string[] }) => (
  <Stack component="section" id="type-errors" sx={{ gap: 0.75 }}>
    <Typography variant="h3" component="h2" sx={{ mb: 1 }}>
      {errors.length === 1
        ? "one type error"
        : `${errors.length.toLocaleString()} type errors`}
    </Typography>
    <CompilerErrors errors={findErrors(errors.join("\n"))} />
    {errors.length > 5 && (
      <Code
        title="all of them"
        value={errors.join("\n")}
        disableSyntaxHighlighting
        maxHeight={360}
      />
    )}
  </Stack>
);

const numbers = ["no", "one", "two", "three", "four", "five", "six", "seven"];

export const DonePage = () => {
  const { run, clear, isStopping } = useRun();
  const { data: projectRoot } = useProjectRoot();
  const { data: tsconfig } = useSelectedTsconfig();
  const findings = useFindings();
  const totals = useTotals();
  const { data: why } = useWhy();
  const causes = why?.largest ?? [];
  const { data: typeErrors = [] } = useTypeErrors();
  const problems = findings.filter(({ isProblem }) => isProblem).length;

  return (
    <Page>
      <Stack
        direction="row"
        sx={{ gap: 3, alignItems: "flex-start", flexWrap: "wrap" }}
      >
        <Box sx={{ flex: "1 1 420px" }}>
          <Headline>
            {why?.isWorthALook && why.isQuick ? (
              "done. it's quick already"
            ) : why?.isWorthALook ? (
              <>
                done. start with{" "}
                <Molten>
                  {causes.length === 1
                    ? "the largest cause"
                    : `the ${numbers[causes.length]} largest causes`}
                </Molten>
              </>
            ) : problems === 0 ? (
              why ? (
                "done. the types look good"
              ) : (
                "done"
              )
            ) : (
              <>
                done.{" "}
                <Molten>
                  {numbers[problems] ?? problems}{" "}
                  {problems === 1 ? "thing" : "things"}
                </Molten>{" "}
                {problems === 1 ? "is" : "are"} worth a look
              </>
            )}
          </Headline>
          <Typography color="textSecondary" sx={{ mt: 1 }}>
            {fileName(stripPackageJson(projectRoot ?? ""))},{" "}
            {tsconfig ? fileName(tsconfig) : "no tsconfig"}
          </Typography>
        </Box>
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
          <Button
            variant="contained"
            startIcon={<Replay />}
            title="Ctrl/Cmd + Enter"
            onClick={run}
          >
            run again
          </Button>
          <PageButton to="/start/select-code" variant="outlined">
            change the project
          </PageButton>
          <Button
            variant="text"
            loading={isStopping}
            title="delete the outputs of the last run"
            onClick={clear}
          >
            clear
          </Button>
        </Stack>
      </Stack>

      <Stack direction="row" sx={{ gap: 0.75, flexWrap: "wrap" }}>
        <Stat
          value={
            totals.elapsed === undefined
              ? undefined
              : formatElapsed(totals.elapsed)
          }
          label="from start to end"
        />
        <Stat value={totals.types} label="types" />
        <Stat value={totals.relations} label="relations between them" />
        <Stat value={totals.files} label="files" />
      </Stack>

      {typeErrors.length > 0 && (
        <Alert severity="warning">
          <Typography>
            TypeScript reported{" "}
            <strong>
              {typeErrors.length === 1
                ? "one error"
                : `${typeErrors.length.toLocaleString()} errors`}
            </strong>{" "}
            (they're at the end of this page). it checked everything anyway, so
            this is as good as without them. only what it can't find, like a
            module that isn't installed, isn't in here.
          </Typography>
        </Alert>
      )}

      {causes.length > 0 && (
        <Largest
          causes={causes}
          areSmall={!why?.isWorthALook}
          isQuick={why?.isQuick ?? false}
        />
      )}

      <Box>
        <Box
          component="table"
          sx={{
            width: "100%",
            borderCollapse: "collapse",
            ...cellSelectionStyles,
            "& th": { textAlign: "left" },
            "& th, & td": {
              px: 1.25,
              py: 1.25,
              borderBottom: 1,
              borderColor: "divider",
            },
            "& thead th": {
              py: 0.75,
              color: "text.secondary",
              fontWeight: 400,
              fontSize: "0.9rem",
            },
            "& tbody tr:hover": { backgroundColor: "action.hover" },
          }}
        >
          <thead>
            <tr>
              <th aria-label="worth a look" />
              <th>what it found</th>
              <Box component="th" sx={{ "&&": { textAlign: "right" } }}>
                how much
              </Box>
              <th>what that means</th>
              <th aria-label="where to go next" />
            </tr>
          </thead>
          <tbody>
            {findings.map(finding => (
              <Row key={finding.title} finding={finding} />
            ))}
          </tbody>
        </Box>
        <Stack
          direction="row"
          sx={{ gap: 3, mt: 1.5, px: 1.25, color: "text.secondary" }}
        >
          <Stack direction="row" sx={{ gap: 1.25, alignItems: "center" }}>
            <Mark kind="problem" size={8} />
            worth a look
          </Stack>
          <Stack direction="row" sx={{ gap: 1.25, alignItems: "center" }}>
            <Mark kind="fine" size={8} />
            fine
          </Stack>
        </Stack>
      </Box>

      {typeErrors.length > 0 && <TypeErrors errors={typeErrors} />}
    </Page>
  );
};
