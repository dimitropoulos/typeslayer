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
  const config = tsconfig.data ? fileName(tsconfig.data) : "no tsconfig";
  // almost every project has only that one, and then its name says nothing
  const isUsual =
    config === "tsconfig.json" || (!tsconfig.data && !tsconfigPaths.length);
  const name = directory && fileName(directory);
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
        title={directory ? `${directory}\n${tsconfig.data || config}` : ""}
        onClick={event => setAnchor(event.currentTarget)}
        sx={{
          gap: 1,
          px: 1.25,
          height: 32,
          flexShrink: 0,
          maxWidth: { xs: 240, lg: 420 },
          border: 1,
          borderColor: metal[4],
          backgroundColor: metal[0],
          "&:hover, &[aria-expanded=true]": {
            borderColor: metal[5],
            backgroundColor: metal[2],
          },
        }}
      >
        <Folder fontSize="small" />
        <Typography noWrap sx={{ fontWeight: 600 }}>
          {!name ? "pick a project" : isUsual ? name : `${name}, ${config}`}
        </Typography>
        <ExpandMore fontSize="small" />
      </ButtonBase>
      <Menu
        open={anchor !== null}
        anchorEl={anchor}
        onClose={close}
        slotProps={{ paper: { sx: { width: 460, maxWidth: "90vw" } } }}
      >
        {directory && [
          <Box
            component="li"
            key="path"
            sx={{ px: 2, pt: 1.5, overflowWrap: "anywhere" }}
          >
            <Typography variant="h6" component="p">
              {name}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {directory}
            </Typography>
          </Box>,
          <ListSubheader key="title">check it with</ListSubheader>,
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
      </Menu>
    </>
  );
};
