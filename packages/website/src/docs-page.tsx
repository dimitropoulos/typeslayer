import Menu from "@mui/icons-material/Menu";
import {
  Box,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListSubheader,
  Stack,
  Typography,
} from "@mui/material";
import { type Doc, docGroups, docs, WithCode } from "@typeslayer/docs";
import { useEffect, useRef, useState } from "react";
import { Footer, HEADER_HEIGHT, Header } from "./layout";

const NAVIGATION_WIDTH = 340;

export const docPath = ({ id }: Doc) =>
  id === docs[0].id ? "/docs" : `/docs/${id}`;

const Navigation = ({ current }: { current: Doc }) => {
  const selected = useRef<HTMLAnchorElement>(null);

  // every page is a new one, so the list would be at its top again
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }, []);

  return (
    <Box component="nav" aria-label="Docs">
      {docGroups.map(group => (
        <List
          key={group.title}
          subheader={<ListSubheader disableSticky>{group.title}</ListSubheader>}
        >
          {group.docs.map(doc => {
            const isCurrent = doc.id === current.id;
            return (
              <li key={doc.id}>
                <ListItemButton
                  component="a"
                  href={docPath(doc)}
                  ref={isCurrent ? selected : undefined}
                  selected={isCurrent}
                  aria-current={isCurrent ? "page" : undefined}
                >
                  <Typography sx={{ fontWeight: isCurrent ? 700 : 400 }}>
                    <WithCode>{doc.title}</WithCode>
                  </Typography>
                </ListItemButton>
              </li>
            );
          })}
        </List>
      ))}
    </Box>
  );
};

const Neighbor = ({ doc, label }: { doc: Doc | undefined; label: string }) =>
  doc ? (
    <Box
      component="a"
      href={docPath(doc)}
      sx={{
        flex: 1,
        minWidth: 220,
        p: 2,
        border: 1,
        borderColor: "divider",
        color: "text.primary",
        textDecoration: "none",
        "&:hover": { borderColor: "primary.main" },
      }}
    >
      <Typography variant="body2" color="textSecondary">
        {label}
      </Typography>
      <WithCode>{doc.title}</WithCode>
    </Box>
  ) : null;

export const DocsPage = ({ doc }: { doc: Doc }) => {
  const [isOpen, setIsOpen] = useState(false);
  const index = docs.indexOf(doc);

  return (
    <>
      <Header>
        <IconButton
          onClick={() => setIsOpen(true)}
          aria-label="Open the list of pages"
          sx={{ display: { md: "none" }, ml: -1 }}
        >
          <Menu />
        </IconButton>
      </Header>
      <Drawer
        open={isOpen}
        onClose={() => setIsOpen(false)}
        slotProps={{ paper: { sx: { width: "min(88vw, 340px)" } } }}
      >
        <Navigation current={doc} />
      </Drawer>
      <Stack direction="row" sx={{ alignItems: "flex-start" }}>
        <Box
          sx={{
            display: { xs: "none", md: "block" },
            width: NAVIGATION_WIDTH,
            flexShrink: 0,
            position: "sticky",
            top: HEADER_HEIGHT,
            height: `calc(100vh - ${HEADER_HEIGHT}px)`,
            overflowY: "auto",
            backgroundColor: "black",
            borderRight: 1,
            borderColor: "divider",
          }}
        >
          <Navigation current={doc} />
        </Box>
        <Stack
          component="main"
          sx={{
            gap: 3,
            flexGrow: 1,
            minWidth: 0,
            maxWidth: 860,
            px: { xs: 2, sm: 4, lg: 7 },
            py: { xs: 4, md: 6 },
            minHeight: `calc(100vh - ${HEADER_HEIGHT}px)`,
          }}
        >
          <Typography
            variant="h1"
            sx={{ fontSize: { xs: "1.7rem", md: "2.2rem" } }}
          >
            <WithCode>{doc.title}</WithCode>
          </Typography>
          <Box>{doc.body}</Box>
          <Stack
            component="nav"
            aria-label="Next to this page"
            direction="row"
            sx={{ gap: 2, flexWrap: "wrap", mt: "auto", pt: 4 }}
          >
            <Neighbor doc={docs[index - 1]} label="Before this" />
            <Neighbor doc={docs[index + 1]} label="After this" />
          </Stack>
        </Stack>
      </Stack>
      <Footer />
    </>
  );
};
