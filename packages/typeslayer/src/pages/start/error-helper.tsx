import { Alert, AlertTitle, Divider, Stack, Typography } from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import { Code } from "../../components/code";

const maxWidth = 700;

const CompositeProjectsError = ({
  processingErrorStdout,
}: {
  processingErrorStdout: string | null;
}) => {
  if (!processingErrorStdout) {
    return null;
  }
  if (
    !processingErrorStdout.includes(
      "Composite projects may not disable incremental compilation",
    )
  ) {
    return null;
  }

  return (
    <Alert severity="error" sx={{ maxWidth: maxWidth + 100 }}>
      <AlertTitle>There's an easy fix!</AlertTitle>

      <Stack sx={{ gap: 1 }}>
        <Typography>
          your project uses composite mode and you just got an error because of
          it. one way to address this is to customize the compiler flags to
          remove
          <InlineCode>--incremental false</InlineCode> (which is enabled in
          TypeSlayer by default).
        </Typography>
        <Typography gutterBottom>
          <em>but be warned:</em> TypeSlayer comes with the incremental mode
          turned off by default because it's intended to signal to you that in a
          composite project, when you run a trace with incremental mode on,
          TypeScript will skip projects it's already compiled in the past (and
          store that cache in <InlineCode>*.tsbuildinfo</InlineCode> files). you
          probably don't want to do that because it means you won't be seeing an
          accurate picture of the total work TypeScript has to do (cold), which
          is the whole point of this tool.
        </Typography>
        <Typography>
          so, if you <em>do</em> turn incremental mode off, make sure you clear
          all <InlineCode>*.tsbuildinfo</InlineCode> files first.
        </Typography>
        <Divider />
        <Typography variant="body2">
          note: if you wanna be part of the TypeScript Intelligentsia, add
          something like this to your shell profile
        </Typography>
        <Code
          lang="bash"
          value={`alias cleartsbuildinfo='find . -type f -name "*.tsbuildinfo" -print -delete'`}
        />
      </Stack>
    </Alert>
  );
};

/** The start of an error that's from TypeSlayer itself, before it runs the compiler */
export const TYPESCRIPT_TOO_OLD = "TypeSlayer needs TypeScript";

export const TypeScriptTooOldError = ({
  processingError,
}: {
  processingError: string;
}) => {
  return (
    <Alert severity="error" sx={{ maxWidth }}>
      <AlertTitle>good news: there's an easy way to go faster!</AlertTitle>
      <Stack sx={{ gap: 1 }}>
        <Typography>{processingError}</Typography>
        <Typography>
          <strong>
            if you're here because of performance problems, upgrading TypeScript
            is the best thing you can do.
          </strong>{" "}
          version 7 is a complete rewrite and it's a whole lot faster, so you
          may not even need TypeSlayer anymore after that.
        </Typography>
        <Typography>
          if you can't upgrade (yet), use an older version of TypeSlayer:
        </Typography>
        <Code lang="bash" value="npx typeslayer@0.1.32" />
      </Stack>
    </Alert>
  );
};

export const ErrorHelper = ({
  processingErrorStdout,
}: {
  processingErrorStdout: string | null;
}) => {
  return (
    <CompositeProjectsError processingErrorStdout={processingErrorStdout} />
  );
};
