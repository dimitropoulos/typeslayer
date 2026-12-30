import {
  Alert,
  Button,
  Checkbox,
  DialogActions,
  DialogContent,
  FormControlLabel,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useState } from "react";
import { useToast } from "../contexts/toast-context";
import {
  type BugReportFile,
  type FeedbackOutcome,
  useSendFeedback,
} from "../hooks/tauri-hooks";
import { BugReportFiles } from "./bug-report-files";

/** the same as in `packages/feedback/shared.ts` */
const MAX_TEXT_LENGTH = 4_000;

const OUTCOMES: { value: FeedbackOutcome; label: string }[] = [
  { value: "solved", label: "yep" },
  { value: "partly", label: "kinda" },
  { value: "not_solved", label: "nope" },
];

const FIELDS = [
  { key: "goal", label: "What were you trying to do? (required)", rows: 1 },
  { key: "didNotWork", label: "What didn't work, or was confusing?", rows: 2 },
  { key: "worked", label: "What worked?", rows: 2 },
  { key: "suggestion", label: "What would have made it better?", rows: 2 },
  {
    key: "contact",
    label: "Your email address or so, if you'd like an answer (optional)",
    rows: 1,
  },
] as const;

type Texts = Record<(typeof FIELDS)[number]["key"], string>;

const EMPTY: Texts = {
  goal: "",
  didNotWork: "",
  worked: "",
  suggestion: "",
  contact: "",
};

export const FeedbackForm = ({
  files,
  stdout,
  stderr,
  attachByDefault,
  onClose,
}: {
  /** what would be in the bug report */
  files: BugReportFile[];
  stdout?: string;
  stderr?: string;
  attachByDefault: boolean;
  onClose: () => void;
}) => {
  const { showToast } = useToast();
  const { submit, isSubmitting, error } = useSendFeedback();
  const [outcome, setOutcome] = useState<FeedbackOutcome | null>(null);
  const [texts, setTexts] = useState(EMPTY);
  const [attachBugReport, setAttachBugReport] = useState(attachByDefault);

  const { goal, didNotWork, worked, suggestion } = texts;
  const isComplete =
    outcome !== null &&
    goal.trim() !== "" &&
    (didNotWork + worked + suggestion).trim() !== "";

  const send = async () => {
    if (!isComplete) {
      return;
    }
    try {
      const { hasReport } = await submit({
        feedback: { outcome, ...texts },
        attachBugReport,
        stdout,
        stderr,
      });
      showToast({
        message:
          attachBugReport && !hasReport
            ? "Sent, thank you! There was no space for the bug report though."
            : "Sent, thank you!",
        severity: "success",
      });
      onClose();
    } catch {
      // it's shown below the form
    }
  };

  return (
    <>
      <DialogContent dividers>
        <Stack sx={{ gap: 2 }}>
          <Typography>
            tell me how it went! I read all of these, and they decide what I
            work on next.
          </Typography>

          <Stack
            direction="row"
            sx={{ alignItems: "center", flexWrap: "wrap", gap: 2 }}
          >
            <Typography id="feedback-outcome">
              Did TypeSlayer get you what you wanted?
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={outcome}
              disabled={isSubmitting}
              aria-labelledby="feedback-outcome"
              onChange={(_event, value: FeedbackOutcome | null) => {
                if (value) {
                  setOutcome(value);
                }
              }}
            >
              {OUTCOMES.map(({ value, label }) => (
                <ToggleButton key={value} value={value}>
                  {label}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Stack>

          {FIELDS.map(({ key, label, rows }) => (
            <TextField
              key={key}
              fullWidth
              multiline={rows > 1}
              minRows={rows > 1 ? rows : undefined}
              label={label}
              value={texts[key]}
              disabled={isSubmitting}
              onChange={event =>
                setTexts(texts => ({ ...texts, [key]: event.target.value }))
              }
              slotProps={{ htmlInput: { maxLength: MAX_TEXT_LENGTH } }}
            />
          ))}

          <FormControlLabel
            control={
              <Checkbox
                checked={attachBugReport}
                disabled={isSubmitting}
                onChange={event => setAttachBugReport(event.target.checked)}
              />
            }
            label="Send a bug report too, so I can see what you're seeing"
          />
          {attachBugReport && (
            <>
              <Typography variant="body2">
                that's a zip file with these in it:
              </Typography>
              <BugReportFiles files={files} />
              <Alert severity="warning">
                <Typography variant="body2">
                  your source files aren't in there, but it does show file
                  paths, the names of your types, and texts that are in types.
                  if that's a secret at your work, please ask first.
                </Typography>
              </Alert>
            </>
          )}

          <Alert severity="info">
            <Typography variant="body2">
              this gets sent to me when you click "Send", along with your
              version of TypeSlayer and your operating system. nothing else.
            </Typography>
          </Alert>

          {error && <Alert severity="error">{error.toString()}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={send}
          disabled={!isComplete || isSubmitting}
          loading={isSubmitting}
        >
          Send
        </Button>
      </DialogActions>
    </>
  );
};
