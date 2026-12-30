import { lowercaseSentences } from "@typeslayer/docs";
import Description from "@mui/icons-material/Description";
import { List, ListItem, ListItemIcon, ListItemText } from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import type { BugReportFile } from "../hooks/tauri-hooks";

/** What's in a bug report, and what all of that is */
export const BugReportFiles = ({ files }: { files: BugReportFile[] }) => (
  <List dense sx={{ backgroundColor: "transparent" }}>
    {files.map(file => (
      <ListItem
        key={file.name}
        sx={{ gap: 1, "&:hover": { backgroundColor: "black" } }}
      >
        <ListItemIcon>
          <Description />
        </ListItemIcon>
        <ListItemText
          primary={<InlineCode>{file.name}</InlineCode>}
          secondary={lowercaseSentences(file.description)}
          sx={{ m: 0 }}
        />
      </ListItem>
    ))}
  </List>
);
