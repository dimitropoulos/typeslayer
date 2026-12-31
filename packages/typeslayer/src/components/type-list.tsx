import Hub from "@mui/icons-material/Hub";
import Share from "@mui/icons-material/Share";
import { Box, IconButton, Stack } from "@mui/material";
import { codeStyles } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import {
  createContext,
  memo,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useTypeDescriptions } from "../hooks/tauri-hooks";
import { PageLink } from "./page";
import { TypeRelationsDialog } from "./type-relations";

const ROW_HEIGHT = 30;
const CHUNK = 60;

/** What to do with a type. They're only there for the row that you're at. */
export const TypeActions = ({ typeId }: { typeId: TypeId }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <PageLink
        to="/type-graph/$typeId"
        params={{ typeId: String(typeId) }}
        title="view in Type Graph"
        aria-label="view in Type Graph"
        className="typeAction"
        sx={{ display: "inline-flex", p: 0.5, color: "text.secondary" }}
      >
        <Hub sx={{ fontSize: 16 }} />
      </PageLink>
      <IconButton
        className="typeAction"
        size="small"
        title="types related to this type"
        aria-label="types related to this type"
        onClick={() => setIsOpen(true)}
        sx={{ p: 0.5, color: "text.secondary" }}
      >
        <Share sx={{ fontSize: 16, transform: "rotate(180deg)" }} />
      </IconButton>
      {isOpen && (
        <TypeRelationsDialog typeId={typeId} onClose={() => setIsOpen(false)} />
      )}
    </>
  );
};

export const hiddenActions = {
  "& .typeAction": { opacity: 0 },
  "&:hover .typeAction, &:focus-within .typeAction": { opacity: 1 },
} as const;

/** Where a type in a list goes to: the graph stays the graph */
export const TypeTarget = createContext<
  "/search/$typeId" | "/type-graph/$typeId"
>("/search/$typeId");

const Row = ({
  id,
  label,
  name,
}: {
  id: TypeId;
  label?: string | undefined;
  name: string | undefined;
}) => {
  const target = useContext(TypeTarget);
  return (
    <Stack
      component="li"
      direction="row"
      sx={{
        height: ROW_HEIGHT,
        gap: 1.5,
        px: 1,
        alignItems: "center",
        borderBottom: 1,
        borderColor: "divider",
        "&:hover": { backgroundColor: "action.hover" },
        ...hiddenActions,
      }}
    >
      {label && (
        <Box
          sx={{
            width: "var(--label-width)",
            flexShrink: 0,
            color: "text.secondary",
            fontSize: "0.9rem",
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
          title={label}
        >
          {label}
        </Box>
      )}
      <PageLink
        to={target}
        params={{ typeId: String(id) }}
        title={name}
        underline="hover"
        sx={{
          flexGrow: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          ...codeStyles,
          fontSize: "0.82rem",
          color: "secondary.main",
        }}
      >
        {name ?? "…"}
      </PageLink>
      <TypeActions typeId={id} />
      <Box
        sx={{
          minWidth: 56,
          textAlign: "right",
          fontSize: "0.9rem",
          color: "text.secondary",
        }}
      >
        {id}
      </Box>
    </Stack>
  );
};

export interface TypeListEntry {
  id: TypeId;
  label?: string;
}

/** Only asks for the names once it can be seen */
const Rows = ({ entries }: { entries: TypeListEntry[] }) => {
  const { data: names } = useTypeDescriptions(entries.map(({ id }) => id));
  return entries.map(({ id, label }, index) => (
    <Row
      // the same type can be in there several times
      key={index}
      id={id}
      label={label}
      name={names?.[id]}
    />
  ));
};

const Chunk = ({ entries }: { entries: TypeListEntry[] }) => {
  const element = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (!element.current) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { rootMargin: "600px" },
    );
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);

  return (
    <Box ref={element} sx={{ height: entries.length * ROW_HEIGHT }}>
      {isVisible && <Rows entries={entries} />}
    </Box>
  );
};

/**
 * All of them, however many there are: the ones that can't be seen are just
 * empty space. Every one is a link to its own page.
 */
export const TypeList = memo(
  ({
    entries,
    maxHeight,
    labelWidth = 190,
  }: {
    entries: TypeListEntry[];
    /** It scrolls on its own if it's longer than this */
    maxHeight?: number;
    labelWidth?: number;
  }) => (
    <Box
      component="ul"
      sx={{
        m: 0,
        p: 0,
        listStyle: "none",
        "--label-width": `${labelWidth}px`,
        borderTop: 1,
        borderColor: "divider",
        ...(maxHeight !== undefined && { maxHeight, overflowY: "auto" }),
      }}
    >
      {Array.from({ length: Math.ceil(entries.length / CHUNK) }, (_, index) => (
        <Chunk
          key={index}
          entries={entries.slice(index * CHUNK, (index + 1) * CHUNK)}
        />
      ))}
    </Box>
  ),
);
