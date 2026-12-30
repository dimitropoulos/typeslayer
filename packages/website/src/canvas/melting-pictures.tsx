import { Box, type SxProps } from "@mui/material";
import { type ReactNode, useEffect, useRef } from "react";
import { Melt, STEP } from "./melt";

export interface Picture {
  src: string;
  alt: string;
}

/** What's on the cover */
export const COMMAND = "npx typeslayer";

const WIDTH = 960;
const HEIGHT = 600;

/** Shows one of the pictures, and melts from one to the next. `cover` is what's there before the first one. */
export const MeltingPictures = ({
  pictures,
  current,
  cover,
  isEager = false,
  sx,
}: {
  pictures: Picture[];
  /** null for the cover */
  current: number | null;
  cover?: ReactNode;
  isEager?: boolean;
  sx?: SxProps;
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<number, HTMLImageElement>());
  const previous = useRef(current);

  useEffect(() => {
    const from = previous.current;
    previous.current = current;
    const context = canvas.current?.getContext("2d");
    if (
      from === current ||
      !context ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const old = document.createElement("canvas");
    old.width = WIDTH;
    old.height = HEIGHT;
    const oldContext = old.getContext("2d");
    if (!oldContext) {
      return;
    }
    // the cover is a black screen
    oldContext.fillRect(0, 0, WIDTH, HEIGHT);
    if (from === null) {
      oldContext.fillStyle = "white";
      oldContext.font = "24px monospace";
      oldContext.fillText(`$ ${COMMAND}`, WIDTH * 0.03, HEIGHT * 0.09);
    }
    const image = from === null ? undefined : images.current.get(from);
    if (image?.complete && image.naturalWidth > 0) {
      oldContext.drawImage(image, 0, 0, WIDTH, HEIGHT);
    }

    const melt = new Melt();
    let request = 0;
    let last = performance.now();
    melt.paint(context, old);
    const loop = (now: number) => {
      while (now - last >= STEP) {
        last += STEP;
        melt.step();
      }
      melt.paint(context, old);
      if (!melt.isDone) {
        request = requestAnimationFrame(loop);
      }
    };
    request = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(request);
      context.clearRect(0, 0, WIDTH, HEIGHT);
    };
  }, [current]);

  return (
    <Box
      sx={{
        position: "relative",
        aspectRatio: "16 / 10",
        backgroundColor: "black",
        border: 1,
        borderColor: "divider",
        overflow: "hidden",
        ...sx,
      }}
    >
      {pictures.map(({ src, alt }, index) => (
        <Box
          key={src}
          component="img"
          ref={(image: HTMLImageElement | null) => {
            if (image) {
              images.current.set(index, image);
            }
          }}
          src={src}
          alt={alt}
          width={1920}
          height={1200}
          loading={isEager ? "eager" : "lazy"}
          // so that the next one is there in time
          decoding="async"
          sx={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            objectPosition: "top left",
            visibility: index === current ? "visible" : "hidden",
          }}
        />
      ))}
      {current === null && (
        <Box sx={{ position: "absolute", inset: 0 }}>{cover}</Box>
      )}
      <Box
        component="canvas"
        ref={canvas}
        width={WIDTH}
        height={HEIGHT}
        aria-hidden
        sx={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
        }}
      />
    </Box>
  );
};
