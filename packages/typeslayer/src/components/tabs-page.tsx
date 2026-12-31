import { Box, Tab, Tabs } from "@mui/material";
import { Headline } from "@typeslayer/common";
import type { ReactNode } from "react";
import { CountBadge } from "./count-badge";
import { Page } from "./page";

/** A page with several parts, and every part has its own address */
export const TabsPage = <Key extends string>({
  title,
  lead,
  tabs,
  selected,
  onSelect,
  children,
}: {
  title: string;
  lead: ReactNode;
  tabs: { key: Key; label: string; count?: number | undefined }[];
  selected: Key;
  onSelect: (key: Key) => void;
  children: ReactNode;
}) => (
  <Page width={1000}>
    <Box>
      <Headline variant="h2">{title}</Headline>
      <Box sx={{ mt: 1, maxWidth: 800, color: "text.secondary" }}>{lead}</Box>
    </Box>
    <Tabs
      value={selected}
      onChange={(_, key) => onSelect(key)}
      aria-label={title}
      sx={{ borderBottom: 1, borderColor: "divider" }}
    >
      {tabs.map(({ key, label, count }) => (
        <Tab
          key={key}
          value={key}
          iconPosition="end"
          icon={
            count === undefined ? undefined : (
              <CountBadge>{count.toLocaleString()}</CountBadge>
            )
          }
          label={label}
        />
      ))}
    </Tabs>
    <div>{children}</div>
  </Page>
);
