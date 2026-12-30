import { Box, type SxProps } from "@mui/material";
import { type ReactNode, useEffect, useRef } from "react";
import { Melt, STEP } from "./melt";
import { MovingPicture, type Video } from "./moving-picture";

export interface Picture {
  src: string;
  alt: string;
  /** The part of it that matters, large enough to read it on a phone */
  phone: string;
  /** What's shown instead of it, for everybody who doesn't mind if things move */
  video?: Video;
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
  /** Loads all of them now, and not when they're needed */
  isEager?: boolean;
  sx?: SxProps;
}) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const images = useRef(new Map<number, HTMLImageElement | HTMLVideoElement>());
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
    const isLoaded =
      image instanceof HTMLVideoElement
        ? image.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
        : image?.complete && image.naturalWidth > 0;
    if (image && isLoaded) {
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
        aspectRatio: { xs: "4 / 5", sm: "16 / 10" },
        backgroundColor: "black",
        border: 1,
        borderColor: "divider",
        overflow: "hidden",
        ...sx,
      }}
    >
      {pictures.map(({ src, phone, alt, video }, index) => {
        const isShown = index === current;
        const remember = (
          element: HTMLImageElement | HTMLVideoElement | null,
        ) => {
          if (element) {
            images.current.set(index, element);
          }
        };
        const image = (
          <picture key={src}>
            <source media="(max-width: 599px)" srcSet={phone} />
            <Box
              component="img"
              ref={video ? undefined : remember}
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
                visibility: isShown ? "visible" : "hidden",
              }}
            />
          </picture>
        );
        return video ? (
          <MovingPicture
            key={src}
            video={video}
            label={alt}
            isShown={isShown}
            isEager={isEager}
            onVideo={remember}
          >
            {image}
          </MovingPicture>
        ) : (
          image
        );
      })}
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
