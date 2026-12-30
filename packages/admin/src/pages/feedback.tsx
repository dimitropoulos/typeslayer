import CheckCircleOutlined from "@mui/icons-material/CheckCircleOutlined";
import Download from "@mui/icons-material/Download";
import ErrorOutlineOutlined from "@mui/icons-material/ErrorOutlineOutlined";
import RemoveCircleOutlined from "@mui/icons-material/RemoveCircleOutlined";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import type { Outcome, StoredFeedback, TEXTS } from "@typeslayer/feedback";
import { type ReactNode, useState } from "react";
import { FEEDBACK_FILTERS, type FeedbackFilter } from "../../shared/api";
import { Page, Panel, QueryView } from "../components/page";
import {
  useChangeFeedback,
  useFeedback,
  useFeedbackCounts,
  useMe,
} from "../hooks";
import { formatAgo, formatBytes, formatTime } from "../utils";

const FILTER_LABELS: Record<FeedbackFilter, string> = {
  open: "To look at",
  done: "Done",
};

const OUTCOMES: Record<Outcome, { label: string; icon: ReactNode }> = {
  solved: {
    label: "Solved",
    icon: <CheckCircleOutlined color="success" fontSize="small" />,
  },
  partly: {
    label: "Partly solved",
    icon: <RemoveCircleOutlined color="warning" fontSize="small" />,
  },
  not_solved: {
    label: "Not solved",
    icon: <ErrorOutlineOutlined color="error" fontSize="small" />,
  },
};

const TEXT_LABELS: Partial<Record<(typeof TEXTS)[number], string>> = {
  didNotWork: "What didn't work",
  missing: "What was missing or confusing",
  suggestion: "Suggestion",
  worked: "What worked",
  contact: "Contact",
};

type Change = ReturnType<typeof useChangeFeedback>;

const FeedbackItem = ({
  feedback,
  canChange,
  change: { mutate, isPending },
}: {
  feedback: StoredFeedback;
  canChange: boolean;
  change: Change;
}) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const { id, outcome, goal, receivedAt, reportSize, reportExpiresAt } =
    feedback;
  const { doneAt, doneBy, benchmark, client, version, platform } = feedback;
  const facts = [
    benchmark,
    client,
    version && `TypeSlayer ${version}`,
    platform,
  ].filter(Boolean);
  const { label, icon } = OUTCOMES[outcome];

  return (
    <Panel
      title={
        <Box component="span" sx={{ overflowWrap: "anywhere" }}>
          {goal}
        </Box>
      }
      note={
        <Stack
          component="span"
          direction="row"
          sx={{ flexWrap: "wrap", alignItems: "center", gap: 0.75 }}
        >
          {icon}
          <span>{label}</span>
          <span title={formatTime(receivedAt)}>· {formatAgo(receivedAt)}</span>
          {doneAt && (
            <span title={formatTime(doneAt)}>
              · done by {doneBy} {formatAgo(doneAt)}
            </span>
          )}
        </Stack>
      }
    >
      <Stack sx={{ gap: 2 }}>
        <Stack component="dl" sx={{ gap: 1.5, m: 0 }}>
          {Object.entries(TEXT_LABELS).map(([key, title]) => {
            const text = feedback[key as keyof typeof TEXT_LABELS];
            return text ? (
              <div key={key}>
                <Typography
                  component="dt"
                  variant="body2"
                  color="textSecondary"
                >
                  {title}
                </Typography>
                <Typography
                  component="dd"
                  sx={{
                    m: 0,
                    maxWidth: "80ch",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                  }}
                >
                  {text}
                </Typography>
              </div>
            ) : null;
          })}
        </Stack>
        <Typography
          variant="body2"
          color="textSecondary"
          sx={{ overflowWrap: "anywhere" }}
        >
          {facts.join(" · ")}
        </Typography>
        <Stack
          direction="row"
          sx={{ flexWrap: "wrap", alignItems: "center", gap: 1 }}
        >
          {reportSize !== null && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<Download />}
              href={`/api/feedback/${id}/report`}
              download
              title={
                reportExpiresAt
                  ? `It's deleted on ${formatTime(reportExpiresAt)}`
                  : undefined
              }
            >
              Bug report ({formatBytes(reportSize)})
            </Button>
          )}
          {canChange && (
            <>
              <Button
                size="small"
                variant="text"
                disabled={isPending}
                onClick={() => mutate({ kind: "done", id, isDone: !doneAt })}
              >
                {doneAt ? "Not done yet" : "Done"}
              </Button>
              <Button
                size="small"
                variant="text"
                color="error"
                disabled={isPending}
                onClick={() => setIsDeleting(true)}
              >
                Delete
              </Button>
            </>
          )}
        </Stack>
      </Stack>
      <Dialog open={isDeleting} onClose={() => setIsDeleting(false)}>
        <DialogTitle>Delete this feedback?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {reportSize === null
              ? "It can't be brought back."
              : "Its bug report is deleted too. They can't be brought back."}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="text" onClick={() => setIsDeleting(false)}>
            Cancel
          </Button>
          <Button
            color="error"
            onClick={() => {
              setIsDeleting(false);
              mutate({ kind: "delete", id });
            }}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Panel>
  );
};

export const FeedbackPage = () => {
  const [filter, setFilter] = useState<FeedbackFilter>("open");
  const { data: me } = useMe();
  const { data: counts } = useFeedbackCounts();
  const query = useFeedback(filter);
  const change = useChangeFeedback();

  return (
    <Page
      title="Feedback"
      actions={
        <ToggleButtonGroup
          exclusive
          size="small"
          value={filter}
          aria-label="Which feedback"
          onChange={(_event, value: FeedbackFilter | null) => {
            if (value) {
              setFilter(value);
            }
          }}
        >
          {FEEDBACK_FILTERS.map(value => (
            <ToggleButton key={value} value={value}>
              {FILTER_LABELS[value]}
              {counts ? ` (${counts[value].toLocaleString("en-US")})` : ""}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      }
    >
      <Typography color="textSecondary" sx={{ maxWidth: "80ch" }}>
        What people sent from the app, and what agents sent with the{" "}
        <code>feedback</code> tool after their user agreed to it. To look into a
        bug report, choose “Upload A Bug Report” behind the bug icon in
        TypeSlayer. That replaces what's in your app.
      </Typography>
      {change.error && <Alert severity="error">{change.error.message}</Alert>}
      <QueryView query={{ ...query, isPlaceholderData: false }}>
        {({ pages }) => {
          const items = pages.flatMap(page => page.items);
          return (
            <>
              {items.length === 0 && (
                <Typography>
                  {filter === "open"
                    ? "There's nothing to look at."
                    : "Nothing is done yet."}
                </Typography>
              )}
              {items.map(feedback => (
                <FeedbackItem
                  key={feedback.id}
                  feedback={feedback}
                  canChange={me?.role === "owner"}
                  change={change}
                />
              ))}
              {query.hasNextPage && (
                <Button
                  variant="outlined"
                  disabled={query.isFetchingNextPage}
                  onClick={() => query.fetchNextPage()}
                  sx={{ alignSelf: "center" }}
                >
                  Show more
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </Page>
  );
};
