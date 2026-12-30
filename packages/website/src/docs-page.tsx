import Menu from "@mui/icons-material/Menu";
import {
  Box,
  Drawer,
  IconButton,
  Link,
  List,
  ListItemButton,
  ListSubheader,
  Stack,
  Typography,
} from "@mui/material";
import {
  DimitropoulosAvatar,
  type Doc,
  docGroups,
  docs,
  WithCode,
} from "@typeslayer/docs";
import { useEffect, useRef, useState } from "react";
import { Footer, HEADER_HEIGHT, Header, Logo } from "./layout";

const SIDEBAR_WIDTH = 308;

export const docPath = ({ id }: Doc) =>
  id === docs[0].id ? "/docs" : `/docs/${id}`;

/** Like the one of the app: the logo, the pages, and who made it */
const Sidebar = ({ current }: { current: Doc }) => {
  const list = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLAnchorElement>(null);

  // every page is a new one, so the list would be at its top again
  useEffect(() => {
    if (list.current && selected.current) {
      const { offsetTop, offsetHeight } = selected.current;
      const { clientHeight } = list.current;
      if (offsetTop + offsetHeight > clientHeight - 40) {
        list.current.scrollTop = offsetTop - clientHeight / 2;
      }
    }
  }, []);

  return (
    <Stack sx={{ height: "100%", backgroundColor: "black" }}>
      <Box
        sx={{
          height: HEADER_HEIGHT,
          flexShrink: 0,
          px: 2,
          display: "flex",
          alignItems: "center",
          borderBottom: 1,
          borderColor: "divider",
        }}
      >
        <Logo />
      </Box>
      <Box
        component="nav"
        aria-label="docs"
        ref={list}
        sx={{
          position: "relative",
          flexGrow: 1,
          minHeight: 0,
          overflowY: "auto",
          // one scrollbar on a page is enough. That there's more shows at the bottom, where the list fades.
          scrollbarWidth: "none",
          maskImage: "linear-gradient(black calc(100% - 40px), transparent)",
          pb: 4,
        }}
      >
        {docGroups.map(group => (
          <List
            key={group.title}
            dense
            subheader={
              <ListSubheader disableSticky sx={{ lineHeight: "32px" }}>
                {group.title}
              </ListSubheader>
            }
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
                    sx={{ py: 0.4 }}
                  >
                    <Box component="span" sx={{ fontSize: "0.95rem" }}>
                      <WithCode>{doc.name}</WithCode>
                    </Box>
                  </ListItemButton>
                </li>
              );
            })}
          </List>
        ))}
      </Box>
      <Link
        href="/#why-i-made-it"
        sx={{
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
          gap: 1.5,
          px: 2,
          py: 1.5,
          borderTop: 1,
          borderColor: "divider",
          color: "text.primary",
          textDecoration: "none",
          "&:hover": { backgroundColor: "action.hover" },
        }}
      >
        <DimitropoulosAvatar size={24} />
        by dimitropoulos
      </Link>
    </Stack>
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
      <WithCode>{doc.name}</WithCode>
    </Box>
  ) : null;

export const DocsPage = ({ doc }: { doc: Doc }) => {
  const [isOpen, setIsOpen] = useState(false);
  const index = docs.indexOf(doc);
  const group = docGroups.find(({ docs }) => docs.includes(doc));

  return (
    <Stack direction="row" sx={{ alignItems: "flex-start" }}>
      <Drawer
        open={isOpen}
        onClose={() => setIsOpen(false)}
        slotProps={{ paper: { sx: { width: "min(88vw, 320px)" } } }}
      >
        <Sidebar current={doc} />
      </Drawer>
      <Box
        sx={{
          display: { xs: "none", md: "block" },
          width: SIDEBAR_WIDTH,
          flexShrink: 0,
          position: "sticky",
          top: 0,
          height: "100vh",
          borderRight: 1,
          borderColor: "divider",
        }}
      >
        <Sidebar current={doc} />
      </Box>
      <Stack sx={{ flexGrow: 1, minWidth: 0, minHeight: "100vh" }}>
        <Header>
          <IconButton
            onClick={() => setIsOpen(true)}
            aria-label="open the list of pages"
            sx={{ display: { md: "none" }, ml: -1 }}
          >
            <Menu />
          </IconButton>
          <Box sx={{ display: { md: "none" } }}>
            <Logo />
          </Box>
        </Header>
        <Stack
          component="main"
          sx={{
            gap: 3,
            flexGrow: 1,
            width: "100%",
            maxWidth: 860,
            px: { xs: 2, sm: 4, lg: 7 },
            py: { xs: 4, md: 6 },
          }}
        >
          <Box>
            <Typography color="secondary" sx={{ mb: 0.5 }}>
              {group?.title}
            </Typography>
            <Typography
              variant="h1"
              sx={{ fontSize: { xs: "1.7rem", md: "2.2rem" } }}
            >
              <WithCode>{doc.name}</WithCode>
            </Typography>
          </Box>
          <Box>{doc.body}</Box>
          <Stack
            component="nav"
            aria-label="next to this page"
            direction="row"
            sx={{ gap: 2, flexWrap: "wrap", mt: "auto", pt: 4 }}
          >
            <Neighbor doc={docs[index - 1]} label="before this" />
            <Neighbor doc={docs[index + 1]} label="after this" />
          </Stack>
        </Stack>
        <Footer />
      </Stack>
    </Stack>
  );
};
