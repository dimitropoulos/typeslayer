import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { DocLink, FeedbackFields, useFeedbackFields } from "@typeslayer/docs";
import {
  type FeedbackReceipt,
  MAX_FACT_LENGTH,
  MAX_REPORT_BYTES,
} from "@typeslayer/feedback";
import { type FormEvent, useRef, useState } from "react";

type State =
  | { kind: "writing"; error?: string }
  | { kind: "sending" }
  | { kind: "sent"; hasReport: boolean };

const SYSTEMS = ["Windows", "Android", "iPhone", "Mac", "Linux"];

/** The same as in the app, for everybody who can't use that one */
export const FeedbackForm = () => {
  const fields = useFeedbackFields();
  const { feedback } = fields;
  const [version, setVersion] = useState("");
  const [report, setReport] = useState<File | null>(null);
  const [state, setState] = useState<State>({ kind: "writing" });
  const trap = useRef<HTMLInputElement>(null);
  const isSending = state.kind === "sending";

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!feedback || isSending) {
      return;
    }
    if (trap.current?.value) {
      setState({ kind: "sent", hasReport: false });
      return;
    }
    if (report && report.size > MAX_REPORT_BYTES) {
      setState({ kind: "writing", error: "that file is too large." });
      return;
    }
    setState({ kind: "sending" });
    const form = new FormData();
    form.set(
      "feedback",
      JSON.stringify({
        ...feedback,
        version,
        platform:
          SYSTEMS.find(system => navigator.userAgent.includes(system)) ?? "",
        client: "typeslayer.dev",
      }),
    );
    if (report) {
      form.set("report", report);
    }
    try {
      const response = await fetch("/feedback", { method: "POST", body: form });
      const answer: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const { error } = (answer ?? {}) as { error?: string };
        throw new Error(error ?? "the server didn't want it. try it again?");
      }
      const { hasReport } = answer as FeedbackReceipt;
      setState({ kind: "sent", hasReport });
    } catch (error) {
      setState({
        kind: "writing",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  if (state.kind === "sent") {
    return (
      <Alert severity="success">
        sent, thank you!
        {report && !state.hasReport
          ? " there was no space for the bug report though."
          : ""}
      </Alert>
    );
  }

  return (
    <Paper
      component="form"
      variant="outlined"
      onSubmit={send}
      sx={{ p: { xs: 2, sm: 3 } }}
    >
      <Stack sx={{ gap: 2 }}>
        <Typography>
          tell me how it went, right here. I read all of these, and they decide
          what I work on next. if it doesn't start, put what it says into "what
          didn't work".
        </Typography>
        <FeedbackFields fields={fields} disabled={isSending} />
        <TextField
          id="feedback-version"
          fullWidth
          label="your version of TypeSlayer, if you know it"
          value={version}
          disabled={isSending}
          onChange={event => setVersion(event.target.value)}
          slotProps={{ htmlInput: { maxLength: MAX_FACT_LENGTH } }}
        />
        <Stack
          direction="row"
          sx={{ gap: 2, alignItems: "center", flexWrap: "wrap" }}
        >
          <Button component="label" variant="outlined" disabled={isSending}>
            {report ? report.name : "add a bug report"}
            <Box
              component="input"
              type="file"
              accept=".zip,application/zip"
              onChange={event => setReport(event.target.files?.[0] ?? null)}
              sx={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
            />
          </Button>
          <Typography
            variant="body2"
            color="textSecondary"
            sx={{ flex: "1 1 260px" }}
          >
            only if you have one.{" "}
            <DocLink id="bug-report-contents">here's what's in it</DocLink>.
          </Typography>
        </Stack>
        {/* people don't see this one, so whoever fills it in isn't one */}
        <input
          ref={trap}
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden
          style={{ display: "none" }}
        />
        {state.kind === "writing" && state.error && (
          <Alert severity="error">{state.error}</Alert>
        )}
        <Box>
          <Button
            type="submit"
            variant="contained"
            disabled={!feedback || isSending}
            loading={isSending}
          >
            send
          </Button>
        </Box>
      </Stack>
    </Paper>
  );
};
