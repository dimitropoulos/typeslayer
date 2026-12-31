import {
  Alert,
  Box,
  Button,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import { metal } from "@typeslayer/common";
import {
  DocLink,
  feedbackAnswers,
  FeedbackFields,
  MissingFeedback,
  useFeedbackFields,
} from "@typeslayer/docs";
import {
  type FeedbackReceipt,
  MAX_FACT_LENGTH,
  MAX_REPORT_BYTES,
} from "@typeslayer/feedback";
import { type FormEvent, Fragment, useRef, useState } from "react";
import { REPOSITORY } from "./layout";

type State =
  | { kind: "writing"; error?: string }
  | { kind: "sending" }
  | {
      kind: "sent";
      hasReport: boolean;
      answers: ReturnType<typeof feedbackAnswers>;
    };

const SYSTEMS = ["Windows", "Android", "iPhone", "Mac", "Linux"];

const Sent = ({
  answers,
  wantsAnswer,
  onAgain,
}: {
  answers: { question: string; answer: string }[];
  wantsAnswer: boolean;
  onAgain: () => void;
}) => (
  <Stack sx={{ gap: 3 }}>
    <Stack
      role="status"
      sx={{
        gap: 0.5,
        p: 2.5,
        borderLeft: 4,
        borderColor: "success.main",
        backgroundColor: "#5FA53A26",
      }}
    >
      <Typography variant="h5" component="p" sx={{ color: "success.light" }}>
        it's sent, thank you!
      </Typography>
      <Typography>
        I read all of these, and they decide what I work on next.
        {wantsAnswer &&
          " you left an address, so if I have a question, or an answer, I'll write to you."}
      </Typography>
    </Stack>
    <Box>
      <Typography variant="h5" component="p" sx={{ mb: 1 }}>
        what you sent
      </Typography>
      <Box
        component="dl"
        sx={{
          m: 0,
          display: "grid",
          gridTemplateColumns: { sm: "minmax(160px, 240px) minmax(0, 1fr)" },
          borderTop: 1,
          borderColor: "divider",
          "& > *": { m: 0, py: 1.25, pr: 2 },
          "& > dt": {
            color: "text.secondary",
            borderBottom: { sm: `1px solid ${metal[4]}` },
            pb: { xs: 0, sm: 1.25 },
          },
          "& > dd": {
            borderBottom: `1px solid ${metal[4]}`,
            pt: { xs: 0, sm: 1.25 },
            whiteSpace: "pre-wrap",
            overflowWrap: "anywhere",
          },
        }}
      >
        {answers.map(({ question, answer }) => (
          <Fragment key={question}>
            <dt>{question}</dt>
            <dd>{answer}</dd>
          </Fragment>
        ))}
      </Box>
    </Box>
    <Stack direction="row" sx={{ gap: 1.5, flexWrap: "wrap" }}>
      <Button variant="outlined" onClick={onAgain}>
        send another one
      </Button>
      <Button
        component="a"
        variant="outlined"
        href={`${REPOSITORY}/issues/new`}
      >
        open an issue on GitHub
      </Button>
    </Stack>
    <Typography variant="body2" color="textSecondary">
      an issue is better if others should see it too.
    </Typography>
  </Stack>
);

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
      setState({ kind: "sent", hasReport: false, answers: [] });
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
      setState({ kind: "sent", hasReport, answers: feedbackAnswers(feedback) });
    } catch (error) {
      setState({
        kind: "writing",
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  if (state.kind === "sent") {
    return (
      <Sent
        answers={[
          ...state.answers,
          ...(version.trim()
            ? [{ question: "version", answer: version.trim() }]
            : []),
          {
            question: "bug report",
            answer: state.hasReport
              ? (report?.name ?? "yes")
              : report
                ? "there was no space for it, sorry"
                : "none",
          },
        ]}
        wantsAnswer={Boolean(feedback?.contact.trim())}
        onAgain={() => {
          fields.clear();
          setReport(null);
          setState({ kind: "writing" });
        }}
      />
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
        <Stack sx={{ gap: 0.75 }}>
          <Typography
            component="label"
            htmlFor="feedback-version"
            sx={{ fontWeight: 600 }}
          >
            your version of TypeSlayer{" "}
            <Typography component="span" color="textSecondary">
              (optional)
            </Typography>
          </Typography>
          <TextField
            id="feedback-version"
            fullWidth
            variant="outlined"
            size="small"
            value={version}
            disabled={isSending}
            onChange={event => setVersion(event.target.value)}
            slotProps={{ htmlInput: { maxLength: MAX_FACT_LENGTH } }}
          />
        </Stack>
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
        <Stack
          direction="row"
          sx={{ gap: 2, alignItems: "center", flexWrap: "wrap" }}
        >
          <Button
            type="submit"
            variant="contained"
            disabled={!feedback || isSending}
            loading={isSending}
          >
            send
          </Button>
          <MissingFeedback missing={fields.missing} />
        </Stack>
      </Stack>
    </Paper>
  );
};
