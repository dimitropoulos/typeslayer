import Pause from "@mui/icons-material/Pause";
import PlayArrow from "@mui/icons-material/PlayArrow";
import Replay from "@mui/icons-material/Replay";
import { Box, IconButton } from "@mui/material";
import { type ReactNode, useEffect, useRef, useState } from "react";

export interface Video {
  webm: string;
  mp4: string;
}

const fill = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
  // the ball is right of the middle, and a phone only shows that
  objectPosition: { xs: "68% 50%", sm: "top left" },
} as const;

/**
 * A video that begins when somebody can see it, and stays at its end. `children` is the picture for everybody who
 * doesn't want things to move, or can't play it.
 */
export const MovingPicture = ({
  video: { webm, mp4 },
  label,
  isShown,
  isEager,
  onVideo,
  children,
}: {
  video: Video;
  label: string;
  isShown: boolean;
  isEager: boolean;
  onVideo: (video: HTMLVideoElement | null) => void;
  children: ReactNode;
}) => {
  const element = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<"still" | "playing" | "paused" | "ended">(
    "paused",
  );
  // whoever pressed pause doesn't want it to go on because of scrolling
  const isWanted = useRef(true);

  useEffect(() => {
    const video = element.current;
    if (!video || !isShown) {
      return;
    }
    if (
      isWanted.current &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      isWanted.current = false;
      setState("still");
      return;
    }
    // React doesn't put this in the HTML, and browsers only let silent videos begin by themselves
    video.muted = true;
    const observer = new IntersectionObserver(
      ([{ isIntersecting }]) => {
        if (isIntersecting && isWanted.current && !video.ended) {
          video.play().catch(() => {
            // it was hidden again before it could begin, or this browser doesn't want to
            if (video.currentTime === 0 && !video.paused) {
              setState("still");
            }
          });
        } else {
          video.pause();
        }
      },
      { threshold: 0.25 },
    );
    observer.observe(video);
    return () => {
      observer.disconnect();
      video.pause();
    };
  }, [isShown]);

  const isPlaying = state === "playing";

  const toggle = () => {
    const video = element.current;
    if (!video) {
      return;
    }
    isWanted.current = !isPlaying;
    if (isPlaying) {
      video.pause();
    } else {
      setState("playing");
      video.play().catch(() => setState("still"));
    }
  };

  const [Icon, name] = isPlaying
    ? [Pause, "pause"]
    : state === "ended"
      ? [Replay, "play it again"]
      : [PlayArrow, "play"];

  return (
    <Box
      sx={{
        position: "absolute",
        inset: 0,
        visibility: isShown ? "visible" : "hidden",
      }}
    >
      {state === "still" && children}
      <Box
        component="video"
        ref={(video: HTMLVideoElement | null) => {
          element.current = video;
          onVideo(video);
        }}
        muted
        playsInline
        preload={isEager ? "auto" : "none"}
        aria-label={label}
        onPlay={() => setState("playing")}
        onPause={() =>
          setState(before => (before === "still" ? before : "paused"))
        }
        onEnded={() => setState("ended")}
        sx={{ ...fill, opacity: state === "still" ? 0 : 1 }}
      >
        <source src={webm} type="video/webm" />
        <source src={mp4} type="video/mp4" onError={() => setState("still")} />
      </Box>
      <IconButton
        onClick={toggle}
        aria-label={name}
        size="small"
        sx={{
          position: "absolute",
          right: 8,
          bottom: 8,
          zIndex: 1,
          backgroundColor: "#000000b0",
          border: 1,
          borderColor: "divider",
        }}
      >
        <Icon />
      </IconButton>
    </Box>
  );
};
