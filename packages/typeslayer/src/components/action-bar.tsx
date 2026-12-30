import CameraAlt from "@mui/icons-material/CameraAlt";
import Help from "@mui/icons-material/Help";
import {
  Button,
  Dialog,
  DialogActions,
  DialogTitle,
  IconButton,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { invoke } from "@tauri-apps/api/core";
import { InlineCode } from "@typeslayer/common";
import { type FC, useCallback, useState } from "react";
import { useToast } from "../contexts/toast-context";
import { BugReport } from "./bug-report";
import { MITS_DISCORD } from "./constants";
import { createOpenHandler } from "./utils";

const HelpDialog = () => {
  const [open, setOpen] = useState(false);

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  return (
    <>
      <Dialog open={open} onClose={handleClose} maxWidth="md" fullWidth>
        <DialogTitle>TypeSlayer Help</DialogTitle>
        <Stack sx={{ p: 2, gap: 2 }}>
          <Typography>this is a pretty new thing.</Typography>
          <Typography>
            {" "}
            if you have questions or need help, check out the{" "}
            <InlineCode>#typeslayer</InlineCode> channel on the{" "}
            <Link href={MITS_DISCORD} onClick={createOpenHandler(MITS_DISCORD)}>
              Michigan TypeScript Discord
            </Link>{" "}
            or send a bug report: <BugReport onClose={handleClose} />
          </Typography>
        </Stack>
        <DialogActions>
          <Button onClick={handleClose} color="primary">
            close
          </Button>
        </DialogActions>
      </Dialog>
      <IconButton title="help" onClick={() => setOpen(true)}>
        <Help />
      </IconButton>
    </>
  );
};

export const ActionBar: FC<{ collapsed: boolean }> = ({ collapsed }) => {
  const { showToast } = useToast();

  const handleScreenshot = useCallback(async () => {
    try {
      const savedPath = await invoke<string>("take_screenshot");
      showToast({
        message: savedPath
          ? `screenshot saved to ${savedPath} and copied to clipboard`
          : "screenshot captured",
        severity: "success",
      });
    } catch (error) {
      console.error("Failed to take screenshot", error);
      showToast({
        message: `unable to capture screenshot: ${String(error)}`,
        severity: "error",
      });
    }
  }, [showToast]);

  return (
    <Stack
      sx={{
        width: "100%",
        justifyContent: "center",
        flexDirection: collapsed ? "column" : "row",
        gap: 0.5,
        "& .MuiIconButton-root": {
          color: t => t.palette.text.secondary,
          "&:hover": {
            color: t => t.palette.text.primary,
          },
        },
      }}
    >
      <IconButton onClick={handleScreenshot} title="take a screenshot">
        <CameraAlt />
      </IconButton>
      <BugReport />
      <BugReport isFeedback />
      <HelpDialog />
    </Stack>
  );
};
