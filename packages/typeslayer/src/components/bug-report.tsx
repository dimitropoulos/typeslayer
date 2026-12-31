import BugReportIcon from "@mui/icons-material/BugReport";
import ContentCopy from "@mui/icons-material/ContentCopy";
import FeedbackIcon from "@mui/icons-material/Feedback";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Upload from "@mui/icons-material/Upload";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  IconButton,
  Link,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import { useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { InlineCode } from "@typeslayer/common";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useToast } from "../contexts/toast-context";
import {
  type BugReportFile,
  useBugReportFiles,
  useCreateBugReport,
} from "../hooks/tauri-hooks";
import { BugReportFiles, ReadThemHere } from "./bug-report-files";
import { CenterLoader } from "./center-loader";
import { FeedbackForm } from "./feedback-form";
import { detectPlatformSlash } from "./utils";

const supportEmail = "typeslayer@dimitrimitropoulos.com";
const buttonText = "zip and download locally";

type TabName = "feedback" | "create" | "upload";

const describeOutput = (name: string, description: string): BugReportFile => ({
  name,
  filePath: "terminal",
  description,
});

export const BugReport = ({
  stdout,
  stderr,
  fullButton,
  isFeedback = false,
  onClose: onCloseCallback,
}: {
  stdout?: string;
  stderr?: string;
  fullButton?: boolean;
  /** starts with the feedback instead of the bug report */
  isFeedback?: boolean;
  onClose?: () => void;
} = {}) => {
  const [isOpen, setIsOpen] = useState(false);
  // what somebody wrote is still there after a look at one of the files
  const [isKept, setIsKept] = useState(false);

  const [selectedTab, setSelectedTab] = useState<TabName>(
    isFeedback ? "feedback" : "create",
  );
  const [attachBugReport, setAttachBugReport] = useState(false);
  const { data: files } = useBugReportFiles();
  const filesToInclude = useMemo(
    () => [
      ...(files ?? []),
      ...(stdout
        ? [describeOutput("stdout", "what the compiler printed")]
        : []),
      ...(stderr
        ? [describeOutput("stderr", "the errors that the compiler printed")]
        : []),
    ],
    [files, stdout, stderr],
  );

  const changeTabs = useCallback(
    (_event: React.SyntheticEvent, newValue: TabName) => {
      setSelectedTab(newValue);
    },
    [],
  );

  const onOpenFile = useCallback(() => {
    setIsKept(true);
    setIsOpen(false);
    onCloseCallback?.();
  }, [onCloseCallback]);

  const onClose = useCallback(() => {
    setIsKept(false);
    setIsOpen(false);
    onCloseCallback?.();
  }, [onCloseCallback]);

  return (
    <>
      {fullButton ? (
        <Button
          onClick={() => setIsOpen(true)}
          startIcon={<BugReportIcon />}
          variant="outlined"
        >
          create a bug report
        </Button>
      ) : (
        <Button
          variant="text"
          startIcon={isFeedback ? <FeedbackIcon /> : <BugReportIcon />}
          onClick={() => setIsOpen(true)}
        >
          {isFeedback ? "send feedback" : "report a bug"}
        </Button>
      )}

      <Dialog
        open={isOpen}
        keepMounted={isKept}
        onClose={() => setIsOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <Tabs onChange={changeTabs} value={selectedTab}>
          <Tab value="feedback" label="send feedback" />
          <Tab value="create" label="create a bug report" />
          <Tab value="upload" label="upload a bug report" />
        </Tabs>

        {selectedTab === "upload" && <UploadABugReport onClose={onClose} />}
        {selectedTab === "create" && (
          <CreateABugReport
            files={filesToInclude}
            stdout={stdout}
            stderr={stderr}
            onClose={onClose}
            onOpenFile={onOpenFile}
            onSendInstead={() => {
              setAttachBugReport(true);
              setSelectedTab("feedback");
            }}
          />
        )}
        {selectedTab === "feedback" && (
          <FeedbackForm
            files={filesToInclude}
            stdout={stdout}
            stderr={stderr}
            attachByDefault={attachBugReport}
            onClose={onClose}
            onOpenFile={onOpenFile}
          />
        )}
      </Dialog>
    </>
  );
};

const CreateABugReport = ({
  files,
  stdout,
  stderr,
  onClose,
  onOpenFile,
  onSendInstead,
}: {
  files: BugReportFile[];
  stdout?: string;
  stderr?: string;
  onClose: () => void;
  onOpenFile: () => void;
  onSendInstead: () => void;
}) => {
  const { submit, isSubmitting, error } = useCreateBugReport();
  const [description, setDescription] = useState("");
  const { showToast } = useToast();

  const handleSubmit = async () => {
    if (!description.trim()) {
      return;
    }

    try {
      const zipPath = await submit({ description, stdout, stderr });
      setDescription("");
      onClose();

      // Show success toast with open folder action
      const handleOpenContainingDirectory = async () => {
        try {
          // Get the directory path from the file path
          const dirPath = zipPath.substring(
            0,
            Math.max(zipPath.lastIndexOf("/"), zipPath.lastIndexOf("\\")),
          );
          await invoke<void>("open_file", { path: dirPath });
        } catch (err) {
          console.error("Failed to open directory:", err);
        }
      };

      showToast({
        message: `bug report downloaded to: ${zipPath.split(detectPlatformSlash()).pop()}`,
        severity: "success",
        duration: 10_000,
        action: {
          label: "open folder",
          icon: <FolderOpen />,
          onClick: handleOpenContainingDirectory,
        },
      });
    } catch (err) {
      console.error("Failed to create bug report:", err);
    }
  };

  return (
    <>
      <DialogContent dividers>
        <Stack
          sx={{
            gap: 2,
          }}
        >
          <TextField
            fullWidth
            multiline
            rows={2}
            label={`describe the bug${description ? "" : " (required)"}`}
            autoFocus
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder="please describe what you were doing when the bug occurred, what you expected to happen, and what actually happened..."
            disabled={isSubmitting}
          />

          <Typography variant="body2">
            clicking "{buttonText}" will create a zip file containing these
            files:
          </Typography>

          <BugReportFiles files={files} onOpen={onOpenFile} />

          <ReadThemHere />

          <Alert severity="info">
            <Typography variant="body2" gutterBottom>
              (to protect your privacy) this only saves the zip on your
              computer. it does <strong>not</strong> get uploaded anywhere.
            </Typography>

            <Typography variant="body2">
              if you want me to have it, you can{" "}
              <Link component="button" onClick={onSendInstead}>
                send it from here
              </Link>{" "}
              or email it to <InlineCode>{supportEmail}</InlineCode>
              <IconButton
                size="small"
                onClick={async () => {
                  await navigator.clipboard.writeText(supportEmail);
                }}
                sx={{ ml: 1 }}
                title="copy email to clipboard"
              >
                <ContentCopy fontSize="small" />
              </IconButton>
            </Typography>
          </Alert>

          {error && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {error.toString()}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        {!description.trim() && (
          <Typography variant="body2" color="textSecondary" sx={{ mr: "auto" }}>
            still missing: a description of the bug
          </Typography>
        )}
        <Button onClick={onClose} disabled={isSubmitting}>
          cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={isSubmitting || !description.trim()}
          loading={isSubmitting}
        >
          {buttonText}
        </Button>
      </DialogActions>
    </>
  );
};

const UploadABugReport = ({ onClose }: { onClose: () => void }) => {
  const queryClient = useQueryClient();
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const { showToast } = useToast();

  const handleUploadBugReport = useCallback(
    async (filePath: string) => {
      setIsUploading(true);
      try {
        await invoke<void>("upload_bug_report", { zipPath: filePath });
        showToast({
          message: "bug report uploaded and restored successfully",
          severity: "success",
        });
        onClose();
        // invalidate all queries
        queryClient.invalidateQueries();
      } catch (err) {
        console.error("Failed to upload bug report:", err);
        setUploadError(err?.toString() || "Unknown error");
      } finally {
        setIsUploading(false);
      }
    },
    [showToast, onClose, queryClient],
  );

  const handleFileSelect = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [
          {
            name: "Bug Report",
            extensions: ["zip"],
          },
        ],
      });

      if (selected) {
        console.log("Selected file:", selected);
        await handleUploadBugReport(selected);
      }
    } catch (err) {
      console.error("Failed to select file:", err);
      setUploadError(err?.toString() || "Failed to select file");
    }
  }, [handleUploadBugReport]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    getCurrentWindow()
      .onDragDropEvent(event => {
        const { type } = event.payload;
        switch (type) {
          case "enter":
          case "over":
            setIsDragging(true);
            break;

          case "drop": {
            setIsDragging(false);
            const zipFile = event.payload.paths.find(path =>
              path.endsWith(".zip"),
            );

            if (zipFile) {
              // In Tauri, we need to get the file path from the dropped file
              // This requires the file to be saved somewhere accessible
              console.log(zipFile);
              const filePath = zipFile;
              if (filePath) {
                handleUploadBugReport(filePath);
              } else {
                setUploadError(`Failed to get file path ${zipFile}`);
              }
            } else {
              showToast({
                message: "please drop a .zip bug report file",
                severity: "warning",
              });
            }
            break;
          }

          case "leave":
            setIsDragging(false);
            break;

          default:
            event.payload satisfies never;
            break;
        }
      })
      .then(fn => {
        unlisten = fn;
      });

    return () => {
      unlisten?.();
    };
  }, [handleUploadBugReport, showToast]);

  return (
    <>
      <DialogContent dividers>
        <Box
          sx={{
            border: "2px dashed",
            borderColor: isDragging ? "primary.main" : "divider",
            borderRadius: 1,
            height: 365,
            alignItems: "center",
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            px: 3,
            textAlign: "center",
            backgroundColor: isDragging ? "action.hover" : "transparent",
            transition: "all 0.2s",
            cursor: "pointer",
          }}
          onClick={handleFileSelect}
        >
          {isUploading ? (
            <CenterLoader />
          ) : (
            <>
              <Upload
                sx={{
                  opacity: 0.25,
                  height: "80px",
                  width: "80px",
                  color: "text.secondary",
                  mb: 2,
                }}
              />
              <Typography gutterBottom>
                drop a bug report <InlineCode>.zip</InlineCode> file here to
                restore
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  color: "text.secondary",
                }}
              >
                (or click to select a file)
              </Typography>
            </>
          )}
        </Box>
        {uploadError ? (
          <Alert severity="error" sx={{ mt: 2 }}>
            {uploadError}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>cancel</Button>
      </DialogActions>
    </>
  );
};
