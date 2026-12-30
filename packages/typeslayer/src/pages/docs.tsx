import {
  Box,
  List,
  ListItemButton,
  ListItemText,
  ListSubheader,
  Stack,
  Typography,
} from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { docGroups, docs, WithCode } from "@typeslayer/docs";
import { Fragment, useState } from "react";

/** What typeslayer.dev has too. It's in `packages/docs`. */
export const DocsPage = () => {
  const params = useParams({ strict: false });
  const navigate = useNavigate();

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const current = docs.find(({ id }) => id === params.docId) ?? docs[0];
  const shown = docs.find(({ id }) => id === hoveredId) ?? current;

  return (
    <Stack
      sx={{
        minWidth: 500,
        minHeight: 500,
        alignItems: "flex-start",
        flexGrow: 1,
        flexDirection: "row",
        height: "100%",
        display: "flex",
      }}
    >
      <List
        sx={{
          minWidth: 425,
          maxWidth: 425,
          whiteSpace: "nowrap",
          overflow: "auto",
          height: "100%",
          borderRight: 1,
          borderColor: "divider",
        }}
      >
        {docGroups.map(group => (
          <Fragment key={group.title}>
            <ListSubheader>{group.title}</ListSubheader>
            {group.docs.map(({ id, title }) => (
              <ListItemButton
                key={id}
                onClick={() => navigate({ to: `/docs/${id}` })}
                onMouseEnter={() => setHoveredId(id)}
                onMouseLeave={() => setHoveredId(null)}
                selected={current.id === id}
              >
                <ListItemText>
                  <Typography
                    variant="h6"
                    sx={
                      shown.id === id
                        ? { fontWeight: "bold", letterSpacing: "-0.033em" }
                        : { fontWeight: "normal" }
                    }
                  >
                    <WithCode>{title}</WithCode>
                  </Typography>
                </ListItemText>
              </ListItemButton>
            ))}
          </Fragment>
        ))}
      </List>

      <Box
        // so that every page starts at its top
        key={shown.id}
        sx={{
          flexGrow: 1,
          height: "100%",
          overflow: "auto",
          px: 4,
          py: 4,
          width: "100%",
        }}
      >
        <Typography
          variant="h6"
          sx={{
            fontSize: "1.5rem",
            color: "text.primary",
            mb: 2,
          }}
        >
          <WithCode>{shown.title}</WithCode>
        </Typography>
        <Box sx={{ maxWidth: 700 }}>{shown.body}</Box>
      </Box>
    </Stack>
  );
};
