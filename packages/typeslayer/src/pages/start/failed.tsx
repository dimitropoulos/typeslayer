import Replay from "@mui/icons-material/Replay";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Stack,
  Typography,
} from "@mui/material";
import {
  metal,
  Code as CommonCode,
  Headline,
  InlineCode,
  Molten,
} from "@typeslayer/common";
import { lowercaseSentences, WithCode } from "@typeslayer/docs";
import { useState } from "react";
import { BugReport } from "../../components/bug-report";
import { Code } from "../../components/code";
import { CustomizeFlagsDialog } from "../../components/customize-flags-dialog";
import { Page, PageLink } from "../../components/page";
import { stripAnsi } from "../../components/utils";
import { type Failure, useRun } from "../../contexts/run-context";
import {
  useBuildInfoFiles,
  useExplainFailure,
  useExtraTscFlags,
  useTscExample,
} from "../../hooks/tauri-hooks";

/** The start of an error that's from TypeSlayer itself, before it runs the compiler */
const TYPESCRIPT_TOO_OLD = "TypeSlayer needs TypeScript";
const INCREMENTAL = /\s*--incremental[ =]false/;
const MAX_ERRORS = 5;

/** What the compiler said, like `src/a.ts(1,2): error TS1234: Something is wrong.` */
const findErrors = (output: string) =>
  [...output.matchAll(/^(.*?)(?::\s)?error (TS\d+): (.*)$/gm)].map(
    ([, place, code, message]) => ({ place: place.trim(), code, message }),
  );

const CompilerError = ({
  place,
  code,
  message,
}: {
  place: string;
  code: string;
  message: string;
}) => (
  <Stack
    direction="row"
    sx={{
      gap: 2,
      alignItems: "baseline",
      px: 2,
      py: 1.5,
      borderLeft: 4,
      borderColor: "primary.light",
      background: "#A31D0E38",
    }}
  >
    <InlineCode primary>{code}</InlineCode>
    <Box sx={{ minWidth: 0 }}>
      <Typography sx={{ fontWeight: 600, fontSize: "1.1rem" }}>
        {message}
      </Typography>
      {place && (
        <Typography variant="body2" color="textSecondary">
          {place}
        </Typography>
      )}
    </Box>
  </Stack>
);

const CompositeFix = () => {
  const { run } = useRun();
  const { data: flags, set: setFlags } = useExtraTscFlags();
  const { data: tscExample } = useTscExample();
  const { data: buildInfo, deleteAll } = useBuildInfoFiles();
  const [shouldDelete, setShouldDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = buildInfo?.length ?? 0;
  const flag = tscExample?.match(INCREMENTAL)?.[0];

  const runWithout = async () => {
    try {
      if (shouldDelete) {
        await deleteAll();
      }
      await setFlags((flags ?? "").replace(INCREMENTAL, "").trim());
      await run();
    } catch (error) {
      setError(String(error));
    }
  };

  return (
    <>
      <Typography>
        TypeSlayer adds <InlineCode>--incremental false</InlineCode>, so that
        everything gets measured, and not only what's changed. a composite
        project doesn't allow that. so run it without that flag:
      </Typography>
      {tscExample && flag && (
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 2,
            whiteSpace: "pre-wrap",
            backgroundColor: metal[0],
            border: 1,
            borderColor: "divider",
          }}
        >
          {tscExample.split(flag)[0]}
          <Box component="del" sx={{ color: "primary.light" }}>
            {flag}
          </Box>
          {tscExample.split(flag)[1]}
        </Box>
      )}
      <Typography>
        <em>but be warned:</em> TypeSlayer comes with the incremental mode
        turned off by default because, in a composite project, when you run a
        trace with incremental mode on, TypeScript will skip projects it's
        already compiled in the past (and store that cache in{" "}
        <InlineCode>*.tsbuildinfo</InlineCode> files). you probably don't want
        that because it means you won't be seeing an accurate picture of the
        total work TypeScript has to do (cold), which is the whole point of this
        tool.
      </Typography>
      <Box>
        <FormControlLabel
          control={
            <Checkbox
              checked={shouldDelete}
              disabled={count === 0}
              onChange={event => setShouldDelete(event.target.checked)}
            />
          }
          label={
            <>
              delete the <InlineCode>*.tsbuildinfo</InlineCode> files of this
              project first {count === 0 ? "(there aren't any)" : `(${count})`}
            </>
          }
        />
        <Typography variant="body2" color="textSecondary" sx={{ pl: 4 }}>
          if they stay, the compiler skips what it has checked before, and the
          numbers look better than they are.
        </Typography>
        {shouldDelete && (
          <Box
            component="ul"
            sx={{ pl: 6, m: 0, maxHeight: 140, overflowY: "auto" }}
          >
            {buildInfo?.map(path => (
              <Typography key={path} component="li" variant="body2">
                {path}
              </Typography>
            ))}
          </Box>
        )}
      </Box>
      <Box>
        <Button
          variant="contained"
          size="large"
          startIcon={<Replay />}
          onClick={runWithout}
        >
          run again without it
        </Button>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      <Stack sx={{ gap: 1 }}>
        <Typography variant="body2" color="textSecondary">
          note: if you wanna be part of the TypeScript Intelligentsia, add
          something like this to your shell profile
        </Typography>
        <CommonCode
          lang="bash"
          value={`alias cleartsbuildinfo='find . -type f -name "*.tsbuildinfo" -print -delete'`}
        />
      </Stack>
    </>
  );
};

const TooOldPage = ({ summary }: { summary: string }) => {
  const { run } = useRun();
  return (
    <Page width={860}>
      <Headline>
        this TypeScript is <Molten>too old</Molten>
      </Headline>
      <Typography sx={{ fontSize: "1.1rem" }}>
        {lowercaseSentences(summary)}
      </Typography>
      <Stack sx={{ gap: 1.5 }}>
        <Typography variant="h4" component="h2">
          good news: there's an easy way to go faster!
        </Typography>
        <Typography>
          <strong>
            if you're here because of performance problems, upgrading TypeScript
            is the best thing you can do.
          </strong>{" "}
          version 7 is a complete rewrite and it's a whole lot faster, so you
          may not even need TypeSlayer anymore after that.
        </Typography>
        <Typography>
          if you can't upgrade (yet), start TypeSlayer with{" "}
          <InlineCode>npx</InlineCode>. then it brings its own TypeScript 7, and
          nothing in your project changes:
        </Typography>
        <CommonCode lang="bash" value="npx typeslayer" />
      </Stack>
      <Stack direction="row" sx={{ gap: 2, alignItems: "center" }}>
        <Button variant="contained" startIcon={<Replay />} onClick={run}>
          run again
        </Button>
        <PageLink to="/start/select-code">change the project</PageLink>
      </Stack>
    </Page>
  );
};

const Output = ({ title, text }: { title: string; text: string | null }) =>
  text ? (
    <CommonCode
      title={title}
      value={stripAnsi(text)}
      disableSyntaxHighlighting
      maxHeight={360}
    />
  ) : null;

export const FailedPage = ({
  failure: { summary, stdout, stderr },
}: {
  failure: Failure;
}) => {
  const { run } = useRun();
  const [isFlagsDialogOpen, setIsFlagsDialogOpen] = useState(false);
  const output = stripAnsi([stdout, stderr].filter(Boolean).join("\n"));
  const { data: advice } = useExplainFailure(output);

  if (summary.includes(TYPESCRIPT_TOO_OLD)) {
    return <TooOldPage summary={summary} />;
  }

  const errors = findErrors(output);
  const isComposite = output.includes(
    "Composite projects may not disable incremental compilation",
  );
  const isInternal = output === "";

  return (
    <Page width={960}>
      <Headline>
        {isInternal ? (
          <>
            TypeSlayer <Molten>stopped</Molten> with an error
          </>
        ) : (
          <>
            TypeScript <Molten>stopped</Molten> with an error
          </>
        )}
      </Headline>

      {isInternal ? (
        <Code value={summary} disableSyntaxHighlighting />
      ) : (
        <Stack sx={{ gap: 0.75 }}>
          {errors.slice(0, MAX_ERRORS).map((error, index) => (
            <CompilerError key={index} {...error} />
          ))}
          {errors.length === 0 && (
            <Typography color="textSecondary">{summary}</Typography>
          )}
          {errors.length > MAX_ERRORS && (
            <Typography color="textSecondary">
              and {(errors.length - MAX_ERRORS).toLocaleString()} more, see the
              output below
            </Typography>
          )}
        </Stack>
      )}

      {(isComposite || (advice && advice.length > 0)) && (
        <Stack sx={{ gap: 1.5 }}>
          <Typography variant="h4" component="h2">
            how to fix it
          </Typography>
          {isComposite ? (
            <CompositeFix />
          ) : (
            advice?.map(line => (
              <Typography key={line}>
                <WithCode>{lowercaseSentences(line)}</WithCode>
              </Typography>
            ))
          )}
        </Stack>
      )}

      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
        {!isComposite && (
          <Button variant="contained" startIcon={<Replay />} onClick={run}>
            run again
          </Button>
        )}
        <Button variant="outlined" onClick={() => setIsFlagsDialogOpen(true)}>
          change flags
        </Button>
        <PageLink to="/start/select-code" sx={{ alignSelf: "center", ml: 1 }}>
          change the project
        </PageLink>
      </Stack>

      {!isInternal && (
        <Stack sx={{ gap: 1.5 }}>
          <Typography variant="h4" component="h2">
            compiler output
          </Typography>
          <Output title="stdout" text={stdout} />
          <Output title="stderr" text={stderr} />
          <Typography color="textSecondary">
            to debug a problem, you should start by running the same command
            yourself. "change flags" has it.
          </Typography>
        </Stack>
      )}

      <Stack direction="row" sx={{ gap: 2, alignItems: "center" }}>
        <Typography>that doesn't help?</Typography>
        <BugReport
          stdout={stdout ?? undefined}
          stderr={stderr ?? undefined}
          fullButton
        />
      </Stack>
      <CustomizeFlagsDialog
        open={isFlagsDialogOpen}
        onClose={() => setIsFlagsDialogOpen(false)}
      />
    </Page>
  );
};
