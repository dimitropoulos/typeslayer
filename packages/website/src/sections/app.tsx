import { Box, Stack, Tab, Tabs, Typography } from "@mui/material";
import { InlineCode, muiTheme } from "@typeslayer/common";
import { useEffect, useRef, useState } from "react";
import awards from "../assets/awards.webp";
import graphMp4 from "../assets/graph.mp4";
import graphWebm from "../assets/graph.webm";
import graph from "../assets/graph.webp";
import perfetto from "../assets/perfetto.webp";
import start from "../assets/start.webp";
import treemap from "../assets/treemap.webp";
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
    alt: "the Start page of TypeSlayer, while it runs the compiler",
    text: "it knows which package you're in and finds the tsconfig. press the button, and your own compiler gets to work.",
  },
  {
    label: "Type Graph",
    src: graph,
    video: { webm: graphWebm, mp4: graphMp4 },
    alt: "the type graph of a project, as a ball of red, green, blue and yellow lines",
    text: "all of your types, and what they have to do with each other. this is TypeSlayer's own app: 112,464 types with 493,031 relations. anything that everything hangs on is easy to spot.",
  },
  {
    label: "Treemap",
    src: treemap,
    alt: "the treemap, with a rectangle for each file",
    text: "how long every file took. if one rectangle is much larger than the others, you know where to go first.",
  },
  {
    label: "Award Winners",
    src: awards,
    alt: "the award winners, with a list of the largest unions",
    text: "the largest union, the most instantiated type, the slowest code, and every limit that the compiler hit without telling you.",
  },
  {
    label: "Perfetto",
    src: perfetto,
    alt: "the timeline of a type check in Perfetto",
    text: "everything the compiler did, on a timeline. the deep ones are where a comparison went on and on.",
  },
];

/** The type graph is the one to see first */
const FIRST = 1;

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
      title="one command"
      lead={
        <>
          run <InlineCode>npx typeslayer</InlineCode> next to your{" "}
          <InlineCode>package.json</InlineCode>. there's nothing to configure
          and nothing to add to your project, and a few seconds later you can
          walk around in your types.
        </>
      }
    >
      <Stack sx={{ gap: 2 }}>
        <Tabs
          value={shown}
          onChange={(_event, value: number) => setCurrent(value)}
          aria-label="Pages of the app"
          allowScrollButtonsMobile
          sx={{ borderBottom: 1, borderColor: "divider" }}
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
          <MeltingPictures
            pictures={views}
            current={current}
            isEager={isSeen}
            cover={
              <Box
                sx={{
                  p: "3%",
                  fontFamily: "monospace",
                  fontSize: { xs: "1rem", md: "1.6rem" },
                }}
              >
                <span style={{ color: muiTheme.palette.success.light }}>$</span>{" "}
                {COMMAND.slice(0, typed)}
                <span style={{ color: muiTheme.palette.primary.light }}>█</span>
              </Box>
            }
          />
          <Typography
            sx={{ mt: 2, minHeight: { xs: 100, md: 56 } }}
            color="textSecondary"
          >
            {views[shown].text}
          </Typography>
        </Box>
      </Stack>
    </Section>
  );
};
