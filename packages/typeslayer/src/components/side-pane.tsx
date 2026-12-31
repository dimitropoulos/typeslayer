import { Box } from "@mui/material";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
} from "react";

const MIN_WIDTH = 280;
const STEP = 24;

/** What the sizes are kept as, so that they're still the same after a restart */
const storageKey = (id: string) => `pane-width-${id}`;

const savedWidth = (id: string) => {
  const width = Number(localStorage.getItem(storageKey(id)));
  return width >= MIN_WIDTH ? width : undefined;
};

/** What's on the right of a page. Its left edge can be dragged, or moved with the arrow keys. */
export const SidePane = ({
  id,
  label,
  defaultWidth,
  minRest,
  backgroundColor,
  children,
}: {
  id: string;
  label: string;
  defaultWidth: number;
  /** How much space is always left for what's next to it */
  minRest: number;
  backgroundColor?: string;
  children: ReactNode;
}) => {
  const pane = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(() => savedWidth(id) ?? defaultWidth);

  const resize = (next: number) => {
    const available = pane.current?.parentElement?.clientWidth ?? Infinity;
    const rounded = Math.round(
      Math.max(MIN_WIDTH, Math.min(available - minRest, next)),
    );
    setWidth(rounded);
    localStorage.setItem(storageKey(id), String(rounded));
  };

  const drag = (event: PointerEvent<HTMLElement>) => {
    if (
      pane.current &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      resize(pane.current.getBoundingClientRect().right - event.clientX);
    }
  };

  const move = (event: KeyboardEvent) => {
    const direction = { ArrowLeft: 1, ArrowRight: -1 }[event.key];
    if (pane.current && direction) {
      event.preventDefault();
      resize(pane.current.offsetWidth + direction * STEP);
    }
  };

  return (
    <Box
      component="aside"
      ref={pane}
      aria-label={label}
      sx={{
        position: "relative",
        flexShrink: 0,
        width,
        minWidth: MIN_WIDTH,
        maxWidth: `calc(100% - ${minRest}px)`,
        height: "100%",
        borderLeft: 1,
        borderColor: "divider",
        backgroundColor,
      }}
    >
      <Box
        role="separator"
        aria-orientation="vertical"
        aria-label="resize"
        aria-valuenow={width}
        tabIndex={0}
        title="drag to resize"
        onPointerDown={event =>
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        onMouseDown={event => {
          // WebKit would select the text on both sides
          event.preventDefault();
          // but that's also what gives it the focus, and the arrow keys need that
          event.currentTarget.focus();
        }}
        onPointerMove={drag}
        onKeyDown={move}
        sx={{
          position: "absolute",
          inset: "0 auto 0 -5px",
          width: 9,
          zIndex: 1,
          cursor: "ew-resize",
          touchAction: "none",
          outline: "none",
          "&::before, &::after": {
            content: '""',
            position: "absolute",
            left: 3,
          },
          "&::before": { insetBlock: 0, width: 2 },
          // something to grab, because an edge alone doesn't look like it can be moved
          "&::after": {
            top: "calc(50% - 20px)",
            width: 3,
            height: 40,
            backgroundColor: "text.disabled",
          },
          "&:hover, &:active, &:focus-visible": {
            "&::before, &::after": { backgroundColor: "primary.main" },
          },
        }}
      />
      {children}
    </Box>
  );
};
