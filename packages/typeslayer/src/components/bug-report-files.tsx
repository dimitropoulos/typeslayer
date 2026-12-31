import { lowercaseSentences } from "@typeslayer/docs";
import Description from "@mui/icons-material/Description";
import {
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Typography,
} from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import type { BugReportFile } from "../hooks/tauri-hooks";
import { routeOf } from "../pages/raw-data/routes";
import { PageLink } from "./page";

/** What's in a bug report, and what all of that is */
export const BugReportFiles = ({
  files,
  onOpen,
}: {
  files: BugReportFile[];
  /** when somebody goes to the page of one of them */
  onOpen: () => void;
}) => (
  <List dense sx={{ backgroundColor: "transparent" }}>
    {files.map(file => {
      const route = routeOf(file);
      const name = <InlineCode>{file.name}</InlineCode>;
      return (
        <ListItem key={file.name} sx={{ gap: 1, py: 0.25 }}>
          <ListItemIcon sx={{ minWidth: 28 }}>
            <Description />
          </ListItemIcon>
          <ListItemText
            primary={
              route ? (
                <PageLink
                  to="/raw-data/$fileId"
                  params={{ fileId: route }}
                  onClick={onOpen}
                  title={`see what's in ${file.name}`}
                >
                  {name}
                </PageLink>
              ) : (
                name
              )
            }
            secondary={lowercaseSentences(file.description)}
            sx={{ m: 0 }}
          />
        </ListItem>
      );
    })}
  </List>
);

export const ReadThemHere = () => (
  <Typography variant="body2">
    you don't have to take my word for it: click on any of them to see what's in
    it, right here in the app.
  </Typography>
);
