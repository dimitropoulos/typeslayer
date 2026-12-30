import Check from "@mui/icons-material/Check";
import ExpandMore from "@mui/icons-material/ExpandMore";
import Folder from "@mui/icons-material/Folder";
import FolderOpen from "@mui/icons-material/FolderOpen";
import Tune from "@mui/icons-material/Tune";
import {
  Box,
  ButtonBase,
  Divider,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Menu,
  MenuItem,
  Typography,
} from "@mui/material";
import { useNavigate } from "@tanstack/react-router";
import { open } from "@tauri-apps/plugin-dialog";
import { metal } from "@typeslayer/common";
import { useState } from "react";
import { useToast } from "../contexts/toast-context";
import {
  useProjectRoot,
  useSelectedTsconfig,
  useTsconfigPaths,
} from "../hooks/tauri-hooks";
import { PACKAGE_JSON } from "./constants";
import { fileName, stripPackageJson } from "./utils";

/** The folder of a project, or null if nothing was picked */
export const pickProject = async (isDirectory = true) => {
  const picked = await open(
    isDirectory
      ? { directory: true, multiple: false }
      : {
          multiple: false,
          filters: [{ name: PACKAGE_JSON, extensions: ["json"] }],
        },
  );
  if (typeof picked !== "string") {
    return null;
  }
  return picked.endsWith(PACKAGE_JSON)
    ? picked.slice(0, -PACKAGE_JSON.length)
    : picked;
};

/** Which project this is about, and every other one that it could be */
export const ProjectPicker = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const projectRoot = useProjectRoot();
  const tsconfig = useSelectedTsconfig();
  const { data: tsconfigPaths = [] } = useTsconfigPaths();

  if (projectRoot.data === undefined) {
    return null;
  }

  const directory = stripPackageJson(projectRoot.data);
  const close = () => setAnchor(null);
  const attempt = async (action: () => Promise<unknown>) => {
    close();
    try {
      await action();
    } catch (error) {
      showToast({ message: String(error), severity: "error" });
    }
  };
  const setUp = () => navigate({ to: "/start/select-code" });

  return (
    <>
      <ButtonBase
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        title={
          directory ? `${directory}\n${tsconfig.data || "no tsconfig"}` : ""
        }
        onClick={event => setAnchor(event.currentTarget)}
        sx={{
          gap: 1,
          px: 1.25,
          height: 34,
          minWidth: 0,
          color: "text.secondary",
          "&:hover, &[aria-expanded=true]": {
            color: "text.primary",
            backgroundColor: metal[3],
          },
        }}
      >
        <Folder fontSize="small" />
        <Typography noWrap sx={{ color: "text.primary", fontWeight: 600 }}>
          {directory ? fileName(directory) : "pick a project"}
        </Typography>
        {directory && (
          <Typography noWrap variant="body2">
            {tsconfig.data ? fileName(tsconfig.data) : "no tsconfig"}
          </Typography>
        )}
        <ExpandMore fontSize="small" />
      </ButtonBase>
      <Menu
        open={anchor !== null}
        anchorEl={anchor}
        onClose={close}
        slotProps={{ paper: { sx: { width: 460, maxWidth: "90vw" } } }}
      >
        {directory && [
          <ListSubheader key="title">tsconfig</ListSubheader>,
          ...["", ...tsconfigPaths].map(path => {
            const isSelected = path === (tsconfig.data ?? "");
            return (
              <MenuItem
                key={path}
                selected={isSelected}
                onClick={() => attempt(() => tsconfig.set(path))}
              >
                <ListItemIcon>
                  {isSelected && <Check fontSize="small" />}
                </ListItemIcon>
                <ListItemText
                  primary={path ? fileName(path) : "no tsconfig"}
                  secondary={path || "run tsc without --project"}
                  slotProps={{ secondary: { noWrap: true, title: path } }}
                />
              </MenuItem>
            );
          }),
          <Divider key="end" />,
        ]}
        <MenuItem
          onClick={() =>
            attempt(async () => {
              const picked = await pickProject();
              if (picked) {
                await projectRoot.set(picked);
                await setUp();
              }
            })
          }
        >
          <ListItemIcon>
            <FolderOpen fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="open another project" />
        </MenuItem>
        <MenuItem onClick={() => attempt(setUp)}>
          <ListItemIcon>
            <Tune fontSize="small" />
          </ListItemIcon>
          <ListItemText primary="type a path, or set compiler flags" />
        </MenuItem>
        {directory && (
          <Box
            component="li"
            sx={{
              px: 2,
              pt: 1,
              pb: 1.25,
              color: "text.secondary",
              fontSize: "0.85rem",
              overflowWrap: "anywhere",
            }}
          >
            {directory}
          </Box>
        )}
      </Menu>
    </>
  );
};
