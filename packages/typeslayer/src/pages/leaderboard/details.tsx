import { Alert, Box, Stack, Typography } from "@mui/material";
import type { LeaderboardNumber } from "@typeslayer/analytics";
import { CellText, Headline, headingStyles } from "@typeslayer/common";
import type { ReactNode } from "react";
import { PageLink } from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import { formatNumber } from "./format";
import { StripPlot } from "./strip-plot";
import { isHighest } from "./use-leaderboard";

const compare = (number: LeaderboardNumber, own: number) => {
  const { top10, bottom10, median, samples } = number;
  const projects = `the ${samples.toLocaleString()} projects that shared their numbers`;
  if (isHighest(number, own)) {
    return `none of ${projects} has more.`;
  }
  if (own >= (top10.at(-1) ?? Number.POSITIVE_INFINITY) && samples > 20) {
    return `that would be one of the 10 highest of ${projects}.`;
  }
  if (own <= (bottom10.at(-1) ?? -1) && samples > 20) {
    return `that's as low as the 10 lowest of ${projects}.`;
  }
  if (own === median) {
    return `that's right in the middle of ${projects}.`;
  }
  return `that's ${own > median ? "more" : "less"} than half of ${projects}.`;
};

/** A high number isn't always a problem, so say when it is and where to look */
const Advice = ({ id }: { id: string }): ReactNode => {
  if (id === "recursiveTypeRelatedTo_DepthLimit") {
    return "no. every project with recursive types has some of these, and the compiler deals with them.";
  }
  if (id.endsWith("_DepthLimit")) {
    return (
      <>
        yes, if it's more than 0. the compiler gave up on a type, and that makes
        it slow and sometimes wrong.{" "}
        <PageLink to="/findings">Findings</PageLink> shows where that happened.
      </>
    );
  }
  switch (id) {
    case "time-to-typecheck":
      return (
        <>
          only if you're waiting for it. it's the time of all files added up,
          and the compiler works on several at once. the{" "}
          <PageLink to="/treemap">Treemap</PageLink> shows which files take the
          most of it.
        </>
      );
    case "max-single-file-duration":
      return (
        <>
          if it's far more than for your other files, yes. the{" "}
          <PageLink to="/treemap">Treemap</PageLink> shows which file it is.
        </>
      );
    case "hotSpots":
      return (
        <>
          those are the best places to start.{" "}
          <PageLink
            to="/findings/$categoryId"
            params={{ categoryId: "hot-spots" }}
          >
            the hot spots
          </PageLink>{" "}
          show which types are slow in there.
        </>
      );
    case "duplicatePackages":
    case "duplicatePackageInstances":
      return (
        <>
          mostly, yes. the types of a package are checked once for every version
          of it. see{" "}
          <PageLink
            to="/findings/$categoryId"
            params={{ categoryId: "duplicate-packages" }}
          >
            which ones you have
          </PageLink>
          .
        </>
      );
    case "types-json-size":
    case "trace-json-size":
    case "trace-count":
      return "no, it only means that there's a lot in it. it makes TypeSlayer slower, but not your compiler.";
    case "total-files":
      return "not by itself. files without complicated types are quick to check.";
    default:
      return (
        <>
          not by itself. more types mean more work, but some types take a lot
          more of it than others. <PageLink to="/findings">Findings</PageLink>{" "}
          shows which ones in your project stand out.
        </>
      );
  }
};

const Ten = ({
  title,
  number,
  values,
}: {
  title: string;
  number: LeaderboardNumber;
  values: number[];
}) => (
  <Box sx={{ flex: "1 1 160px" }}>
    <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
      {title}
    </Typography>
    <Box component="table" sx={tableStyles}>
      <tbody>
        {values.length === 0 ? (
          <tr>
            <td>no data</td>
          </tr>
        ) : (
          values.map((value, index) => (
            <tr key={value}>
              <Box component="td" className="index" sx={{ width: 40 }}>
                {index + 1}
              </Box>
              <td className="number">
                <CellText>{formatNumber(number.format, value)}</CellText>
              </td>
            </tr>
          ))
        )}
      </tbody>
    </Box>
  </Box>
);

export const Details = ({
  number,
  own,
}: {
  number: LeaderboardNumber;
  own: number | undefined;
}) => {
  const isProblem = isHighest(number, own);
  const show = (value: number) => formatNumber(number.format, value);
  const stats = [
    { label: "you", value: own === undefined ? "?" : show(own), isProblem },
    { label: "median", value: show(number.median) },
    { label: "mean", value: show(number.mean) },
    { label: "standard deviation", value: show(number.standardDeviation) },
    { label: "projects", value: number.samples.toLocaleString() },
  ];
  return (
    <Stack sx={{ gap: 3.5, maxWidth: 1020, px: 5, py: 4 }}>
      <Box>
        <Headline variant="h2">{number.label}</Headline>
        {number.subtitle && (
          <Typography color="textSecondary">{number.subtitle}</Typography>
        )}
        <Typography sx={{ mt: 1.5 }}>
          {own === undefined ? (
            <>
              <PageLink to="/start">run it</PageLink> to see how your project
              compares.
            </>
          ) : (
            <>
              you have <strong>{show(own)}</strong>. {compare(number, own)}
            </>
          )}
        </Typography>
      </Box>

      <Stack
        component="dl"
        direction="row"
        sx={{ m: 0, gap: 5, rowGap: 2, flexWrap: "wrap" }}
      >
        {stats.map(({ label, value, isProblem }) => (
          <div key={label}>
            <Typography component="dt" color="textSecondary">
              {label}
            </Typography>
            <Box
              component="dd"
              sx={{
                ...headingStyles,
                m: 0,
                fontSize: "1.9rem",
                fontWeight: 700,
                lineHeight: 1.2,
                color: isProblem ? "primary.light" : "text.primary",
              }}
            >
              {value}
            </Box>
          </div>
        ))}
      </Stack>

      <Box>
        <Typography variant="h5" component="h2">
          you, and the others
        </Typography>
        <Typography color="textSecondary" sx={{ mb: 3 }}>
          the dots are the 10 lowest and the 10 highest. every step to the right
          is {number.format === "bytes" ? "1,024" : "10"} times as much.
        </Typography>
        <StripPlot number={number} own={own} isProblem={isProblem} />
      </Box>

      <Stack direction="row" sx={{ gap: 5, flexWrap: "wrap" }}>
        <Ten title="top 10" number={number} values={number.top10} />
        <Ten title="bottom 10" number={number} values={number.bottom10} />
        <Box sx={{ flex: "2 1 280px" }}>
          <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
            is a high number bad?
          </Typography>
          <Typography color="textSecondary">
            <Advice id={number.id} />
          </Typography>
        </Box>
      </Stack>
    </Stack>
  );
};

export const LoadingFailed = ({ error }: { error: Error | null }) => (
  <Box sx={{ p: 5 }}>
    <Alert severity="error">
      the numbers of the others couldn't be loaded. are you online?
      {error && <div>{error.message}</div>}
    </Alert>
  </Box>
);
