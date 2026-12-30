import CameraAlt from "@mui/icons-material/CameraAlt";
import Help from "@mui/icons-material/Help";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import { invoke } from "@tauri-apps/api/core";
import { headingStyles, InlineCode, metal } from "@typeslayer/common";
import { DimitropoulosAvatar } from "@typeslayer/docs";
import { useState } from "react";
import { useToast } from "../contexts/toast-context";
import {
  useProjectRoot,
  useSelectedTsconfig,
  useVersion,
} from "../hooks/tauri-hooks";
import { BugReport } from "./bug-report";
import { MITS_DISCORD } from "./constants";
import { LinkButton } from "./header";
import { createOpenHandler, stripPackageJson } from "./utils";

export const HelpDialog = ({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
    <DialogTitle>TypeSlayer help</DialogTitle>
    <DialogContent>
      <Stack sx={{ gap: 2, alignItems: "flex-start" }}>
        <Typography>this is a pretty new thing.</Typography>
        <Typography>
          if you have questions or need help, check out the{" "}
          <InlineCode>#typeslayer</InlineCode> channel on the{" "}
          <Link href={MITS_DISCORD} onClick={createOpenHandler(MITS_DISCORD)}>
            Michigan TypeScript Discord
          </Link>
          , or send a bug report:
        </Typography>
        <BugReport fullButton onClose={onClose} />
      </Stack>
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>close</Button>
    </DialogActions>
  </Dialog>
);

const Screenshot = () => {
  const { showToast } = useToast();

  const takeScreenshot = async () => {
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
  };

  return (
    <Button
      variant="text"
      startIcon={<CameraAlt />}
      title="take a screenshot"
      onClick={takeScreenshot}
    >
      screenshot
    </Button>
  );
};

/** The project that's open, and everything that you can do on every page */
export const StatusBar = () => {
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const { data: projectRoot } = useProjectRoot();
  const { data: tsconfig } = useSelectedTsconfig();
  const { data: version } = useVersion();
  const path = tsconfig ?? (projectRoot && stripPackageJson(projectRoot));

  return (
    <Stack
      component="footer"
      direction="row"
      sx={{
        flexShrink: 0,
        height: 32,
        alignItems: "center",
        gap: 0.5,
        px: 1,
        backgroundColor: metal[1],
        borderTop: `1px solid ${metal[4]}`,
        "& .MuiButtonBase-root": {
          ...headingStyles,
          height: 30,
          minWidth: 0,
          flexShrink: 0,
          px: 1,
          py: 0,
          fontSize: "0.98rem",
          fontWeight: 600,
          color: "text.secondary",
          "&:hover": { color: "text.primary", backgroundColor: metal[3] },
        },
      }}
    >
      <LinkButton to="/about" title="about TypeSlayer" sx={{ gap: 1 }}>
        <DimitropoulosAvatar size={20} />
        by dimitropoulos
      </LinkButton>
      <Typography
        noWrap
        variant="body2"
        title={path}
        sx={{ color: "text.secondary", mr: "auto", px: 1, minWidth: 0 }}
      >
        {path || "no project yet"}
      </Typography>
      <Screenshot />
      <BugReport />
      <BugReport isFeedback />
      <Button
        variant="text"
        startIcon={<Help />}
        onClick={() => setIsHelpOpen(true)}
      >
        help
      </Button>
      <HelpDialog open={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      <LinkButton to="/settings" title="the version of TypeSlayer">
        {version && `v${version}`}
      </LinkButton>
    </Stack>
  );
};
