import { Box, Typography } from "@mui/material";
import { headingStyles, plateStyles } from "@typeslayer/common";
import { lowercaseSentences, WithCode } from "@typeslayer/docs";
import { OpenablePath } from "../../components/openable-path";
import { PageLink } from "../../components/page";
import { formatMicroseconds } from "../../components/utils";
import type { Cause, CauseKind } from "../../hooks/tauri-hooks";
import { times, useLimitSummary } from "../findings/use-findings";

/** Where there's more about it. One piece of code has no page, but its place opens the editor. */
const pages: Partial<Record<CauseKind, { to: string; link: string }>> = {
  magnet: { to: "/findings/type-origins", link: "see which lines ask for it" },
  remade: { to: "/findings/type-origins", link: "see what's spread" },
  data: { to: "/findings/hot-spots", link: "see what to do" },
  file: { to: "/findings/hot-spots", link: "see its slowest code" },
  calls: { to: "/findings/hot-spots", link: "see what to do" },
  declarations: {
    to: "/findings/target-instantiated-type",
    link: "look at the most used",
  },
  union: { to: "/findings/source-union-types", link: "look at the unions" },
  intersection: {
    to: "/findings/source-intersection-types",
    link: "look at the intersections",
  },
  dependencies: { to: "/treemap", link: "open the treemap" },
  mapped: { to: "/findings/type-origins", link: "see what to do" },
  twice: {
    to: "/findings/duplicate-packages",
    link: "see what imports it",
  },
};

const describeCost = (cost: Cause["cost"]) => {
  switch (cost.of) {
    case "time":
      return {
        value: `${(cost.share * 100).toFixed(0)}%`,
        meaning: `of the time, ${formatMicroseconds(cost.ms * 1000)}`,
      };
    case "types":
      return {
        value: `${(cost.share * 100).toFixed(0)}%`,
        meaning: `of all types, ${cost.types.toLocaleString()}`,
      };
    case "properties":
      return {
        value: `${(cost.share * 100).toFixed(0)}%`,
        meaning: `of all properties, about ${cost.properties.toLocaleString()}`,
      };
    case "unknown":
      return {
        value: times(cost.times),
        meaning: `the compiler gave up on a type${cost.atMost === null ? "" : `, at most ${(cost.atMost * 100).toFixed(0)}% of the time`}`,
      };
  }
};

const Row = ({ cause: { kind, cost, what, place } }: { cause: Cause }) => {
  const limits = useLimitSummary();
  const { value, meaning } = describeCost(cost);
  const page =
    kind === "limit" && limits
      ? { to: limits.to, link: "see where" }
      : // the page only has those that are declared in the project
        kind === "calls" && !place
        ? undefined
        : pages[kind];
  return (
    <Box
      component="li"
      sx={{
        ...plateStyles,
        display: "grid",
        gridTemplateColumns: {
          xs: "minmax(0, 1fr)",
          md: "210px minmax(0, 1fr) auto",
        },
        columnGap: 3,
        rowGap: 1,
        alignItems: "center",
        px: 2.5,
        py: 1.75,
      }}
    >
      <Box>
        <Box
          sx={{
            ...headingStyles,
            fontSize: "2rem",
            fontWeight: 700,
            color: "primary.light",
          }}
        >
          {value}
        </Box>
        <Typography color="textSecondary">{meaning}</Typography>
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography>
          <WithCode>{lowercaseSentences(what)}</WithCode>
        </Typography>
        {place && (
          <OpenablePath
            absolutePath={place.path}
            {...(place.line > 0 && { line: place.line, character: 1 })}
          />
        )}
      </Box>
      {page && <PageLink to={page.to}>{page.link}</PageLink>}
    </Box>
  );
};

/** Most likely it's from a dependency */
const isHard = ({ kind, place }: Cause) => kind === "calls" && !place;

/** What to do first: always what costs the most, also if that isn't much */
export const Largest = ({
  causes,
  areSmall,
  isQuick,
}: {
  causes: Cause[];
  areSmall: boolean;
  isQuick: boolean;
}) => (
  <Box component="section" aria-labelledby="largest">
    <Typography id="largest" variant="h4" component="h2">
      what costs the most
    </Typography>
    <Typography color="textSecondary" sx={{ mt: 0.5, mb: 1.5, maxWidth: 900 }}>
      {areSmall
        ? `none of these takes 2% or more${
            causes.some(isHard)
              ? ", apart from calls that are rarely easy to change"
              : ""
          }, so the types are most likely in good shape. that's no proof, because a type that's used everywhere costs a little in a lot of places.`
        : isQuick
          ? "the whole check takes less than two seconds, so there isn't much to gain, also if something has a large share. if this is a library, then that doesn't say how quick it is for those who use it. its own tests rarely do what an app does, so measure it in a real app too."
          : "they can overlap, so don't add them up. it's measured with one checker. by default the compiler has four at the same time, and the slowest one decides how long you wait. so what you save here saves CPU time for sure, but not always as much of the waiting."}
      {causes.some(({ cost }) => cost.of === "types") &&
        " the compiler doesn't say how long it takes to make types. most often that's less of the time than their share of all types."}
    </Typography>
    <Box
      component="ol"
      sx={{
        listStyle: "none",
        m: 0,
        p: 0,
        display: "flex",
        flexDirection: "column",
        gap: 0.75,
      }}
    >
      {causes.map(cause => (
        <Row
          key={`${cause.kind} ${cause.what} ${cause.place?.path}:${cause.place?.line}`}
          cause={cause}
        />
      ))}
    </Box>
  </Box>
);
