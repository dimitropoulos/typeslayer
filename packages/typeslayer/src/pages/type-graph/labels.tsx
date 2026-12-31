import { Box } from "@mui/material";
import { codeStyles, metal } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import { type RefObject, useCallback, useEffect, useRef } from "react";
import type { GraphView } from "./graph-view";

export interface GraphLabel {
  id: TypeId;
  name: string;
  /** What it has to do with the type that's selected */
  detail?: string;
  isSelected?: boolean;
}

const GAP = 6;

/**
 * Names next to the types that matter the most now. The first ones are the most
 * important: others make room for them.
 */
export const Labels = ({
  view,
  labels,
  onMoveRef,
}: {
  view: GraphView | null;
  labels: GraphLabel[];
  /** The graph calls this whenever something moves */
  onMoveRef: RefObject<() => void>;
}) => {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  const place = useCallback(() => {
    if (!view || !container.current) {
      return;
    }
    const positions = view.positions();
    const { clientWidth, clientHeight } = container.current;
    const taken: { x: number; y: number; width: number; height: number }[] = [];
    labels.forEach(({ id }, index) => {
      const element = container.current?.children[index];
      if (!(element instanceof HTMLElement)) {
        return;
      }
      const position = positions.get(id);
      const { offsetWidth: width, offsetHeight: height } = element;
      const candidates = position
        ? [
            position.x + position.radius + GAP,
            position.x - position.radius - GAP - width,
          ].map(x => ({ x, y: position.y - height / 2, width, height }))
        : [];
      const box = candidates.find(
        ({ x, y }) =>
          x >= 0 &&
          y >= 0 &&
          x + width <= clientWidth &&
          y + height <= clientHeight &&
          taken.every(
            other =>
              x >= other.x + other.width ||
              other.x >= x + width ||
              y >= other.y + other.height ||
              other.y >= y + height,
          ),
      );
      element.style.visibility = box ? "visible" : "hidden";
      if (box) {
        taken.push(box);
        element.style.transform = `translate(${box.x}px, ${box.y}px)`;
      }
    });
  }, [view, labels]);

  useEffect(() => {
    onMoveRef.current = () => {
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(place);
    };
    view?.track(labels.map(({ id }) => id));
    onMoveRef.current();
    // what can be read is a bit behind, and that shows once nothing moves anymore
    const interval = setInterval(() => onMoveRef.current(), 250);
    return () => {
      clearInterval(interval);
      cancelAnimationFrame(frame.current);
    };
  }, [view, labels, place, onMoveRef]);

  return (
    <Box
      ref={container}
      sx={{
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        pointerEvents: "none",
        "& > div": {
          position: "absolute",
          top: 0,
          left: 0,
          maxWidth: 260,
          px: 0.5,
          lineHeight: 1.25,
          visibility: "hidden",
          backgroundColor: `${metal[0]}C0`,
        },
      }}
    >
      {labels.map(({ id, name, detail, isSelected }) => (
        <div key={id}>
          <Box
            sx={{
              ...codeStyles,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontWeight: 700,
              fontSize: isSelected ? "1rem" : "0.82rem",
              color: isSelected ? "primary.light" : "text.primary",
            }}
          >
            {name}
          </Box>
          {detail && (
            <Box
              sx={{
                fontSize: "0.8rem",
                color: "text.secondary",
                whiteSpace: "nowrap",
              }}
            >
              {detail}
            </Box>
          )}
        </div>
      ))}
    </Box>
  );
};
