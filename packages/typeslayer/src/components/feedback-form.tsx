import {
  Alert,
  Box,
  Button,
  Checkbox,
  DialogActions,
  DialogContent,
  FormControlLabel,
  Stack,
  Typography,
} from "@mui/material";
import {
  FeedbackFields,
  MissingFeedback,
  useFeedbackFields,
} from "@typeslayer/docs";
import { useState } from "react";
import { useToast } from "../contexts/toast-context";
import { type BugReportFile, useSendFeedback } from "../hooks/tauri-hooks";
import { BugReportFiles, ReadThemHere } from "./bug-report-files";

export const FeedbackForm = ({
  files,
  stdout,
  stderr,
  attachByDefault,
  onClose,
  onOpenFile,
}: {
  /** what would be in the bug report */
  files: BugReportFile[];
  stdout?: string;
  stderr?: string;
  attachByDefault: boolean;
  onClose: () => void;
  onOpenFile: () => void;
}) => {
  const { showToast } = useToast();
  const { submit, isSubmitting, error } = useSendFeedback();
  const fields = useFeedbackFields();
  const { feedback, missing } = fields;
  const [attachBugReport, setAttachBugReport] = useState(attachByDefault);

  const send = async () => {
    if (!feedback) {
      return;
    }
    try {
      const { hasReport } = await submit({
        feedback,
        attachBugReport,
        stdout,
        stderr,
      });
      showToast({
        message:
          attachBugReport && !hasReport
            ? "sent, thank you! there was no space for the bug report though."
            : "sent, thank you!",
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
          <Typography color="textSecondary">
            tell me how it went! I read all of these, and they decide what I
            work on next.
          </Typography>

          <FeedbackFields fields={fields} disabled={isSubmitting} />

          <FormControlLabel
            control={
              <Checkbox
                checked={attachBugReport}
                disabled={isSubmitting}
                onChange={event => setAttachBugReport(event.target.checked)}
              />
            }
            label="send a bug report too, so I can see what you're seeing"
          />
          {attachBugReport && (
            <>
              <Typography variant="body2">
                that's a zip file with these in it:
              </Typography>
              <BugReportFiles files={files} onOpen={onOpenFile} />
              <ReadThemHere />
              <Alert severity="warning">
                <Typography variant="body2">
                  your source files aren't in there, but it does show file
                  paths, the names of your types, and texts that are in types.
                  if that's a secret at your work, please ask first.
                </Typography>
              </Alert>
            </>
          )}

          <Typography variant="body2" color="textSecondary">
            this gets sent to me when you click "send", along with your version
            of TypeSlayer and your operating system. nothing else.
          </Typography>

          {error && <Alert severity="error">{error.toString()}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Box sx={{ mr: "auto" }}>
          <MissingFeedback missing={missing} />
        </Box>
        <Button onClick={onClose} disabled={isSubmitting}>
          cancel
        </Button>
        <Button
          variant="contained"
          onClick={send}
          disabled={!feedback || isSubmitting}
          loading={isSubmitting}
        >
          send
        </Button>
      </DialogActions>
    </>
  );
};
