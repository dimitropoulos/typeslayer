import { Box, Typography } from "@mui/material";
import { useParams } from "@tanstack/react-router";
import { docGroups, docs, WithCode } from "@typeslayer/docs";
import { useState } from "react";
import { Page } from "../components/page";
import {
  SideNav,
  SideNavGroup,
  SideNavLink,
  sideNavRowStyles,
} from "../components/side-nav";

/** What typeslayer.dev has too. It's in `packages/docs`. */
export const DocsPage = () => {
  const params = useParams({ strict: false });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const current = docs.find(({ id }) => id === params.docId) ?? docs[0];
  const shown = docs.find(({ id }) => id === hoveredId) ?? current;

  return (
    <Box sx={{ display: "flex", height: "100%" }}>
      <SideNav label="Docs" width={400}>
        {docGroups.map(group => (
          <SideNavGroup key={group.title} title={group.title}>
            {group.docs.map(({ id, title }) => (
              <SideNavLink
                key={id}
                to="/docs/$docId"
                params={{ docId: id }}
                aria-current={current.id === id ? "page" : undefined}
                onMouseEnter={() => setHoveredId(id)}
                onMouseLeave={() => setHoveredId(null)}
                sx={{ ...sideNavRowStyles, textAlign: "left" }}
              >
                <span>
                  <WithCode>{title}</WithCode>
                </span>
              </SideNavLink>
            ))}
          </SideNavGroup>
        ))}
      </SideNav>
      <Box
        // so that every page starts at its top
        key={shown.id}
        sx={{ flex: "1 1 0", minWidth: 0 }}
      >
        <Page width={880}>
          <Typography variant="h3" component="h1">
            <WithCode>{shown.title}</WithCode>
          </Typography>
          <div>{shown.body}</div>
        </Page>
      </Box>
    </Box>
  );
};
