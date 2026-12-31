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
import { type RefObject, useEffect, useRef, useState } from "react";
import { Footer, HEADER_HEIGHT, Header, PAGE_WIDTH } from "./layout";

const SIDEBAR_WIDTH = 270;

/** Next to the text, and always there */
const sideStyles = {
  position: "sticky",
  top: HEADER_HEIGHT,
  height: `calc(100vh - ${HEADER_HEIGHT}px)`,
} as const;

export const docPath = ({ id }: Doc) =>
  id === docs[0].id ? "/docs" : `/docs/${id}`;

/** The pages, and who made it */
const Sidebar = ({ current }: { current: Doc }) => {
  const list = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLAnchorElement>(null);

  // every page is a new one, so the list would be at its top again
  useEffect(() => {
    if (list.current && selected.current) {
      const { top, height } = list.current.getBoundingClientRect();
      const { bottom } = selected.current.getBoundingClientRect();
      if (bottom > top + height - 40) {
        list.current.scrollTop = bottom - top - height / 2;
      }
    }
  }, []);

  return (
    <Stack sx={{ height: "100%" }}>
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
          pt: 2,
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

interface PageHeading {
  id: string;
  text: string;
  isPart: boolean;
}

/** All of its headings. They're read from the page, because the text of the docs can be anything. */
const OnThisPage = ({ main }: { main: RefObject<HTMLElement | null> }) => {
  const [headings, setHeadings] = useState<PageHeading[]>([]);
  const [current, setCurrent] = useState("");

  useEffect(() => {
    const elements = [
      ...(main.current?.querySelectorAll<HTMLElement>("h2[id], h3[id]") ?? []),
    ];
    setHeadings(
      elements.map(({ id, textContent, tagName }) => ({
        id,
        text: textContent,
        isPart: tagName === "H3",
      })),
    );
    const update = () => {
      const before = elements.filter(
        element => element.getBoundingClientRect().top < 140,
      );
      setCurrent(before.at(-1)?.id ?? "");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [main]);

  // it's all there to see already
  if (headings.length < 3) {
    return null;
  }
  return (
    <Box component="nav" aria-label="on this page" sx={{ py: 5, pr: 2 }}>
      <Typography variant="h6" component="p" sx={{ mb: 1 }}>
        on this page
      </Typography>
      {headings.map(({ id, text, isPart }) => (
        <Link
          key={id}
          href={`#${id}`}
          aria-current={id === current ? "location" : undefined}
          sx={{
            display: "block",
            py: 0.4,
            pl: isPart ? 3 : 1.5,
            fontSize: "0.92rem",
            fontWeight: 400,
            lineHeight: 1.35,
            color: "text.secondary",
            textDecoration: "none",
            overflowWrap: "anywhere",
            borderLeft: 2,
            borderColor: "divider",
            "&:hover": { color: "text.primary" },
            "&[aria-current]": {
              color: "text.primary",
              borderColor: "primary.light",
            },
          }}
        >
          {text}
        </Link>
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
        "&:hover": { borderColor: "text.disabled" },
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
  const main = useRef<HTMLDivElement>(null);
  const index = docs.indexOf(doc);
  const group = docGroups.find(({ docs }) => docs.includes(doc));

  return (
    <>
      <Header docGroup={group?.title}>
        <IconButton
          onClick={() => setIsOpen(true)}
          aria-label="open the list of pages"
          sx={{ display: { md: "none" }, ml: -1 }}
        >
          <Menu />
        </IconButton>
      </Header>
      <Drawer
        open={isOpen}
        onClose={() => setIsOpen(false)}
        slotProps={{ paper: { sx: { width: "min(88vw, 320px)" } } }}
      >
        <Sidebar current={doc} />
      </Drawer>
      <Stack
        direction="row"
        sx={{
          maxWidth: PAGE_WIDTH.docs,
          mx: "auto",
          alignItems: "flex-start",
          pl: { md: 1 },
        }}
      >
        <Box
          sx={{
            display: { xs: "none", md: "block" },
            width: SIDEBAR_WIDTH,
            flexShrink: 0,
            ...sideStyles,
            borderRight: 1,
            borderColor: "divider",
          }}
        >
          <Sidebar current={doc} />
        </Box>
        <Stack
          component="main"
          ref={main}
          sx={{
            gap: 3,
            flexGrow: 1,
            minWidth: 0,
            maxWidth: 880,
            minHeight: `calc(100svh - ${HEADER_HEIGHT}px)`,
            px: { xs: 2, sm: 4, lg: 6 },
            py: { xs: 4, md: 5 },
          }}
        >
          <Box>
            <Typography color="textSecondary">{group?.title}</Typography>
            <Typography
              variant="h1"
              sx={{ fontSize: { xs: "2.1rem", md: "2.8rem" } }}
            >
              <WithCode>{doc.title}</WithCode>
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
        <Box
          sx={{
            display: { xs: "none", lg: "block" },
            width: 230,
            flexShrink: 0,
            ml: "auto",
            ...sideStyles,
            overflowY: "auto",
            scrollbarWidth: "none",
          }}
        >
          <OnThisPage main={main} />
        </Box>
      </Stack>
      <Footer />
    </>
  );
};
