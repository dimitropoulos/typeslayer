import { Box, ButtonBase, Stack, Typography } from "@mui/material";
import { codeStyles, CopyButton, metal } from "@typeslayer/common";
import { useEffect, useRef, useState } from "react";
import {
  lastStep,
  type Moment,
  nextMoment,
  type Session,
  shownAt,
} from "./timeline";

const cursor = {
  position: "relative",
  "&::after": {
    content: '""',
    position: "absolute",
    top: "0.1em",
    left: 0,
    width: "1ch",
    height: "1.2em",
    backgroundColor: "text.primary",
    animation: "terminal-cursor 1s steps(1) infinite",
  },
  "@keyframes terminal-cursor": { "50%": { opacity: 0 } },
  "@media (prefers-reduced-motion: reduce)": {
    "&::after": { animation: "none" },
  },
} as const;

/** Everything is there from the start and only hidden, so that nothing moves while it types */
const Screen = ({ session, step }: { session: Session; step: number }) => {
  const { command, progress, output } = session;
  const { typed, isRunning, lines, isDone } = shownAt(session, step);
  const hidden = { visibility: "hidden" } as const;
  return (
    <>
      <Box component="span" sx={{ color: "success.main" }}>
        ~/shop ${" "}
      </Box>
      <Box component="span" sx={{ fontWeight: 700 }}>
        {/* a word with its space, because "--measure" would break after the first dash */}
        {[...command.matchAll(/\S+ ?/g)].map(({ 0: word, index }) => {
          const until = Math.min(Math.max(typed - index, 0), word.length);
          const isHere =
            !isRunning &&
            typed >= index &&
            (until < word.length || typed === command.length);
          return (
            <Box component="span" key={index} sx={{ display: "inline-block" }}>
              {word.slice(0, until)}
              {isHere && <Box component="span" sx={cursor} />}
              <span style={hidden}>{word.slice(until)}</span>
            </Box>
          );
        })}
      </Box>
      {"\n"}
      {progress && (
        <Box
          component="span"
          sx={{ color: "text.secondary" }}
          style={isRunning ? undefined : hidden}
        >
          {progress}
          {"\n"}
        </Box>
      )}
      {isRunning && !isDone && lines === 0 && (
        <Box component="span" sx={cursor} />
      )}
      {output.split("\n").map((line, index) => (
        <Box
          component="span"
          key={index}
          sx={line.startsWith("#") ? { color: "warning.main" } : undefined}
          style={index < lines ? undefined : hidden}
        >
          {line}
          {"\n"}
        </Box>
      ))}
    </>
  );
};

/** Types the commands one after the other once somebody can see it, or the one that they pick */
export const Terminal = ({
  sessions,
}: {
  sessions: readonly (Session & { text: string })[];
}) => {
  // without JavaScript and without motion, it's all there already
  const [moment, setMoment] = useState<Moment>({
    session: 0,
    step: lastStep(sessions[0]),
  });
  const [isStill, setIsStill] = useState(true);
  const [isVisible, setIsVisible] = useState(false);
  const [goesOn, setGoesOn] = useState(true);
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (
      !screen.current ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    setIsStill(false);
    setMoment({ session: 0, step: 0 });
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { threshold: 0.4 },
    );
    observer.observe(screen.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const next = isVisible && !isStill && nextMoment(sessions, moment, goesOn);
    if (!next) {
      return;
    }
    const timer = setTimeout(setMoment, next.delay, next.moment);
    return () => clearTimeout(timer);
  }, [sessions, moment, goesOn, isVisible, isStill]);

  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "minmax(0, 1fr)",
          md: "minmax(0, 2fr) minmax(0, 3fr)",
        },
        border: 1,
        borderColor: "divider",
        backgroundColor: metal[0],
      }}
    >
      <Stack
        component="ul"
        sx={{
          m: 0,
          p: 1,
          gap: 0.5,
          listStyle: "none",
          backgroundColor: metal[1],
          borderRight: { md: 1 },
          borderTop: { xs: 1, md: 0 },
          borderColor: { xs: "divider", md: "divider" },
        }}
      >
        {sessions.map(({ command, text }, index) => (
          <li key={command}>
            <ButtonBase
              aria-pressed={moment.session === index}
              onClick={() => {
                setGoesOn(false);
                setMoment({
                  session: index,
                  step: isStill ? lastStep(sessions[index]) : 0,
                });
              }}
              sx={{
                display: "block",
                width: "100%",
                px: 2,
                py: 1,
                textAlign: "left",
                "&:hover, &:focus-visible": { backgroundColor: metal[2] },
                '&[aria-pressed="true"]': {
                  backgroundColor: metal[4],
                  boxShadow: ({ palette }) =>
                    `inset 3px 0 ${palette.primary.light}`,
                },
              }}
            >
              <Typography
                component="span"
                sx={{ display: "block", fontWeight: 700 }}
              >
                {text}
              </Typography>
              <Typography
                component="code"
                variant="body2"
                color="textSecondary"
                sx={{ ...codeStyles }}
              >
                {command.replace("npx @typeslayer/cli ", "")}
              </Typography>
            </ButtonBase>
          </li>
        ))}
      </Stack>
      <Box
        ref={screen}
        // whoever does something here is reading it
        onPointerDown={() => setGoesOn(false)}
        sx={{
          // on a phone, there's no space for both, and this is the one to see
          order: { xs: -1, md: 0 },
          minWidth: 0,
        }}
      >
        <Stack
          direction="row"
          sx={{
            pl: 2,
            pr: 1,
            py: 0.5,
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: 1,
            borderColor: "divider",
            ...codeStyles,
            fontWeight: "bold",
          }}
        >
          terminal
          <CopyButton
            value={sessions[moment.session].command}
            label="copy command"
          />
        </Stack>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
          }}
        >
          {sessions.map((session, index) => (
            <Box
              component="pre"
              key={session.command}
              // all of them are in the same place, so that it's always as high as the longest one
              style={{
                visibility: index === moment.session ? "visible" : "hidden",
              }}
              sx={{
                gridArea: "1 / 1",
                m: 0,
                p: 2,
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: { xs: "0.72rem", sm: "0.85rem" },
                lineHeight: 1.6,
              }}
            >
              {index === moment.session ? (
                <Screen session={session} step={moment.step} />
              ) : (
                // only for its size
                <Screen session={session} step={0} />
              )}
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
};
