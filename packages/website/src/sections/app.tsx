import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { codeStyles, InlineCode, muiTheme } from "@typeslayer/common";
import { useEffect, useRef, useState } from "react";
import graphMp4 from "../assets/graph.mp4";
import graphWebm from "../assets/graph.webm";
import startPhone from "../assets/start-phone.webp";
import start from "../assets/start.webp";
import hotSpotsPhone from "../assets/hot-spots-phone.webp";
import hotSpots from "../assets/hot-spots.webp";
import limitsPhone from "../assets/limits-phone.webp";
import limits from "../assets/limits.webp";
import graphPhone from "../assets/graph-phone.webp";
import graph from "../assets/graph.webp";
import treemapPhone from "../assets/treemap-phone.webp";
import treemap from "../assets/treemap.webp";
import searchPhone from "../assets/search-phone.webp";
import search from "../assets/search.webp";
import perfettoPhone from "../assets/perfetto-phone.webp";
import perfetto from "../assets/perfetto.webp";
import {
  COMMAND,
  MeltingPictures,
  type Picture,
} from "../canvas/melting-pictures";
import { Section } from "../layout";

const views: (Picture & { label: string; text: string })[] = [
  {
    label: "Start",
    src: start,
    phone: startPhone,
    alt: "the Start page after a run: three things are worth a look, with a table of what it found",
    text: "it knows which package you're in and finds the tsconfig. your own compiler gets to work, and then this says what's worth a look.",
  },
  {
    label: "Hot Spots",
    src: hotSpots,
    phone: hotSpotsPhone,
    alt: "the hot spots: two files with how long each of them took, and the likely cause",
    text: "the files that take the longest, what the compiler does in them, and why.",
  },
  {
    label: "Limits",
    src: limits,
    phone: limitsPhone,
    alt: "a limit of the compiler: it gave up 9 times, with the line of the code and how to fix it",
    text: "every time that the compiler gave up on a type without telling you, with the line that did it and how to fix it.",
  },
  {
    label: "Type Graph",
    src: graph,
    phone: graphPhone,
    video: { webm: graphWebm, mp4: graphMp4 },
    alt: "the type graph of a project, as a ball of red, green, blue and yellow lines",
    text: "all of your types, and what they have to do with each other. this is TypeSlayer's own app: 112,464 types with 493,396 relations. anything that everything hangs on is easy to spot.",
  },
  {
    label: "Treemap",
    src: treemap,
    phone: treemapPhone,
    alt: "the treemap, with a rectangle for each file, and one of them is red",
    text: "how long every file took. if one rectangle is much larger than the others, you know where to go first.",
  },
  {
    label: "Search Types",
    src: search,
    phone: searchPhone,
    alt: "everything about one type: its definition, what uses it, and what it's made of",
    text: "everything about any type: what it's made of, all the way down, and what uses it.",
  },
  {
    label: "Perfetto",
    src: perfetto,
    phone: perfettoPhone,
    alt: "the timeline of a type check in Perfetto",
    text: "everything the compiler did, on a timeline. the deep ones are where a comparison went on and on.",
  },
];

/** What you see first after a run */
const FIRST = 0;

export const App = () => {
  const [current, setCurrent] = useState<number | null>(null);
  const [typed, setTyped] = useState(COMMAND.length);
  const [isSeen, setIsSeen] = useState(false);
  const screen = useRef<HTMLDivElement>(null);
  const hasStarted = useRef(false);

  // types the command once somebody can see it
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => setCurrent(before => before ?? FIRST);
    const type = (length: number) => {
      setTyped(length);
      timer =
        length < COMMAND.length
          ? setTimeout(type, 70, length + 1)
          : setTimeout(open, 700);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !hasStarted.current) {
          hasStarted.current = true;
          setIsSeen(true);
          if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            open();
          } else {
            type(0);
          }
        }
      },
      { threshold: 0.4 },
    );
    if (screen.current) {
      observer.observe(screen.current);
    }
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      // in development, effects run twice
      hasStarted.current = false;
    };
  }, []);

  const shown = current ?? FIRST;

  return (
    <Section
      id="app"
      title="one command, and you're in"
      lead={
        <>
          run <InlineCode>npx typeslayer</InlineCode> next to your{" "}
          <InlineCode>package.json</InlineCode>. there's nothing to configure
          and nothing to add to your project, and a few seconds later you see
          which types are slow, and why.
        </>
      }
    >
      <Stack sx={{ gap: 2 }}>
        <Tabs
          value={shown}
          onChange={(_event, value: number) => setCurrent(value)}
          aria-label="Pages of the app"
        >
          {views.map(({ label }, index) => (
            <Tab
              key={label}
              label={label}
              id={`app-tab-${index}`}
              aria-controls="app-screen"
            />
          ))}
        </Tabs>
        <Box
          ref={screen}
          id="app-screen"
          role="tabpanel"
          aria-labelledby={`app-tab-${shown}`}
        >
          {/* all of them are there, so that the picture never moves */}
          <Box sx={{ display: "grid", mb: 2, maxWidth: 780 }}>
            {views.map(({ label, text }, index) => (
              <Typography
                key={label}
                sx={{
                  gridArea: "1 / 1",
                  visibility: index === shown ? "visible" : "hidden",
                }}
              >
                {text}
              </Typography>
            ))}
          </Box>
          <MeltingPictures
            pictures={views}
            current={current}
            isEager={isSeen}
            cover={
              <Box
                sx={{
                  p: "3%",
                  ...codeStyles,
                  fontSize: { xs: "1rem", md: "1.6rem" },
                }}
              >
                <span style={{ color: muiTheme.palette.success.light }}>$</span>{" "}
                {COMMAND.slice(0, typed)}
                <span style={{ color: muiTheme.palette.primary.light }}>█</span>
              </Box>
            }
          />
        </Box>
      </Stack>
    </Section>
  );
};
