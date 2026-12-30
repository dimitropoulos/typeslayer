import {
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { Fragment, useState } from "react";

/** the same as in `packages/feedback/shared.ts` */
const MAX_TEXT_LENGTH = 4_000;

const OUTCOMES = [
  { value: "solved", label: "yep" },
  { value: "partly", label: "kinda" },
  { value: "not_solved", label: "nope" },
] as const;

type Outcome = (typeof OUTCOMES)[number]["value"];

const FIELDS = [
  { key: "goal", label: "what were you trying to do? (required)", rows: 1 },
  { key: "didNotWork", label: "what didn't work, or was confusing?", rows: 2 },
  { key: "worked", label: "what worked?", rows: 2 },
  { key: "suggestion", label: "what would have made it better?", rows: 2 },
  {
    key: "contact",
    label: "your email address or so, if you'd like an answer (optional)",
    rows: 1,
  },
] as const;

export type FeedbackTexts = Record<(typeof FIELDS)[number]["key"], string> & {
  outcome: Outcome;
};

/** Everything that somebody can write. `feedback` is null until there's enough of it. */
export const useFeedbackFields = () => {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [texts, setTexts] = useState({
    goal: "",
    didNotWork: "",
    worked: "",
    suggestion: "",
    contact: "",
  });
  const { goal, didNotWork, worked, suggestion } = texts;
  const isComplete =
    goal.trim() !== "" && (didNotWork + worked + suggestion).trim() !== "";
  const feedback: FeedbackTexts | null =
    outcome !== null && isComplete ? { outcome, ...texts } : null;
  return { feedback, outcome, setOutcome, texts, setTexts };
};

export const FeedbackFields = ({
  fields: { outcome, setOutcome, texts, setTexts },
  disabled,
}: {
  fields: ReturnType<typeof useFeedbackFields>;
  disabled: boolean;
}) => (
  <>
    <Stack
      direction="row"
      sx={{ alignItems: "center", flexWrap: "wrap", gap: 2 }}
    >
      <Typography id="feedback-outcome">
        did TypeSlayer get you what you wanted?
      </Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        value={outcome}
        disabled={disabled}
        aria-labelledby="feedback-outcome"
        onChange={(_event, value: Outcome | null) => {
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
      <Fragment key={key}>
        <TextField
          id={`feedback-${key}`}
          fullWidth
          multiline={rows > 1}
          minRows={rows > 1 ? rows : undefined}
          label={label}
          value={texts[key]}
          disabled={disabled}
          onChange={event =>
            setTexts(texts => ({ ...texts, [key]: event.target.value }))
          }
          slotProps={{ htmlInput: { maxLength: MAX_TEXT_LENGTH } }}
        />
        {key === "goal" && (
          <Typography>and at least one of these three:</Typography>
        )}
      </Fragment>
    ))}
  </>
);
