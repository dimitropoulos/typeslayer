import {
  Box,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { type ReactNode, useState } from "react";

/** the same as in `packages/feedback/shared.ts` */
const MAX_TEXT_LENGTH = 4_000;

const OUTCOMES = [
  { value: "solved", label: "yep" },
  { value: "partly", label: "kinda" },
  { value: "not_solved", label: "nope" },
] as const;

type Outcome = (typeof OUTCOMES)[number]["value"];

const EXPERIENCES = [
  { key: "didNotWork", label: "what didn't work, or was confusing?" },
  { key: "worked", label: "what worked?" },
  { key: "suggestion", label: "what would have made it better?" },
] as const;

type TextKey = "goal" | "contact" | (typeof EXPERIENCES)[number]["key"];

export type FeedbackTexts = Record<TextKey, string> & { outcome: Outcome };

const NOTHING = {
  goal: "",
  didNotWork: "",
  worked: "",
  suggestion: "",
  contact: "",
};

/** Everything that somebody can write. `feedback` is null until nothing is missing. */
export const useFeedbackFields = () => {
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [texts, setTexts] = useState(NOTHING);
  const { goal, didNotWork, worked, suggestion } = texts;
  const hasGoal = goal.trim() !== "";
  const hasExperience = (didNotWork + worked + suggestion).trim() !== "";
  const missing = [
    outcome === null && "whether you got what you wanted",
    !hasGoal && "what you were trying to do",
    !hasExperience && "how it went",
  ].filter(text => text !== false);
  const feedback: FeedbackTexts | null =
    outcome !== null && missing.length === 0 ? { outcome, ...texts } : null;
  const clear = () => {
    setOutcome(null);
    setTexts(NOTHING);
  };
  return { feedback, missing, outcome, setOutcome, texts, setTexts, clear };
};

/** What somebody wrote, with the questions, and without the ones that they left out */
export const feedbackAnswers = ({
  outcome,
  goal,
  contact,
  ...experiences
}: FeedbackTexts) =>
  [
    [
      "did it get you what you wanted?",
      OUTCOMES.find(({ value }) => value === outcome)?.label ?? "",
    ],
    ["what were you trying to do?", goal],
    ...EXPERIENCES.map(({ key, label }) => [label, experiences[key]]),
    ["your address", contact],
  ].flatMap(([question, answer]) =>
    answer.trim() ? [{ question, answer: answer.trim() }] : [],
  );

/** Next to the button, so that it's clear why it can't be clicked yet */
export const MissingFeedback = ({ missing }: { missing: string[] }) =>
  missing.length === 0 ? null : (
    <Typography variant="body2" color="textSecondary" role="status">
      still missing: {missing.join(", ")}
    </Typography>
  );

const Question = ({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <Stack sx={{ gap: 0.75, minWidth: 0, justifyContent: "flex-end" }}>
    <Typography component="label" htmlFor={id} sx={{ fontWeight: 600 }}>
      {label}{" "}
      {hint && (
        <Typography component="span" color="textSecondary">
          {hint}
        </Typography>
      )}
    </Typography>
    {children}
  </Stack>
);

export const FeedbackFields = ({
  fields: { missing, outcome, setOutcome, texts, setTexts },
  disabled,
}: {
  fields: ReturnType<typeof useFeedbackFields>;
  disabled: boolean;
}) => {
  const text = (key: TextKey, rows: number) => (
    <TextField
      id={`feedback-${key}`}
      fullWidth
      variant="outlined"
      size="small"
      multiline={rows > 1}
      minRows={rows > 1 ? rows : undefined}
      value={texts[key]}
      disabled={disabled}
      onChange={event =>
        setTexts(texts => ({ ...texts, [key]: event.target.value }))
      }
      slotProps={{ htmlInput: { maxLength: MAX_TEXT_LENGTH } }}
    />
  );
  // it's the only thing that can still be missing when somebody thinks they're done
  const isAskedFor = missing.length === 1 && missing[0] === "how it went";

  return (
    <Stack sx={{ gap: 2.5 }}>
      <Stack sx={{ gap: 0.75 }}>
        <Typography id="feedback-outcome" sx={{ fontWeight: 600 }}>
          did TypeSlayer get you what you wanted?
        </Typography>
        <ToggleButtonGroup
          exclusive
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
            <ToggleButton key={value} value={value} sx={{ minWidth: 88 }}>
              {label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Stack>

      <Question id="feedback-goal" label="what were you trying to do?">
        {text("goal", 2)}
      </Question>

      <Box
        sx={{
          ml: "-13px",
          pl: "10px",
          borderLeft: 3,
          borderColor: isAskedFor ? "primary.light" : "transparent",
        }}
      >
        <Typography sx={{ fontWeight: 600 }}>how did it go?</Typography>
        <Typography
          variant="body2"
          sx={{
            mb: 1,
            color: isAskedFor ? "primary.light" : "text.secondary",
          }}
        >
          {isAskedFor && "still missing: "}fill in at least one of these three
        </Typography>
        <Box
          sx={{
            display: "grid",
            gap: 1.5,
            gridTemplateColumns: { sm: "repeat(3, minmax(0, 1fr))" },
          }}
        >
          {EXPERIENCES.map(({ key, label }) => (
            <Question key={key} id={`feedback-${key}`} label={label}>
              {text(key, 3)}
            </Question>
          ))}
        </Box>
      </Box>

      <Question
        id="feedback-contact"
        label="your email address or so"
        hint="(optional, if you'd like an answer)"
      >
        {text("contact", 1)}
      </Question>
    </Stack>
  );
};
