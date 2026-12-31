import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Skeleton,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import type { UseQueryResult } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { panelBackground } from "@typeslayer/common";
import { type ReactNode, useEffect } from "react";
import { isRange, isSource, RANGES, APP_SOURCES } from "../../shared/api";
import { useRange, useSource } from "../hooks";
import { RANGE_LABELS, SOURCE_LABELS } from "../utils";

export const useTitle = (title: string) => {
  useEffect(() => {
    document.title = `${title} · TypeSlayer Admin`;
  }, [title]);
};

export const Page = ({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) => {
  useTitle(title);
  return (
    <Stack sx={{ gap: 2, p: { xs: 2, md: 3 }, maxWidth: 1280 }}>
      <Stack
        direction="row"
        sx={{
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 1.5,
        }}
      >
        <Typography variant="h3" component="h1">
          {title}
        </Typography>
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1.5 }}>
          {actions}
        </Stack>
      </Stack>
      {children}
    </Stack>
  );
};

export const Panel = ({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) => (
  <Box
    component="section"
    sx={{
      border: 1,
      borderColor: "divider",
      backgroundColor: panelBackground,
      p: 2,
      minWidth: 0,
    }}
  >
    <Typography variant="h6" component="h2">
      {title}
    </Typography>
    {note && (
      <Typography variant="body2" color="textSecondary">
        {note}
      </Typography>
    )}
    <Box sx={{ mt: 2 }}>{children}</Box>
  </Box>
);

/** As many columns as fit */
export const Grid = ({
  min = 340,
  children,
}: {
  min?: number;
  children: ReactNode;
}) => (
  <Box
    sx={{
      display: "grid",
      gap: 2,
      gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${min}px), 1fr))`,
      alignItems: "start",
    }}
  >
    {children}
  </Box>
);

export const RangePicker = () => {
  const range = useRange();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      aria-label="time range"
      value={range}
      onChange={(_event, value: unknown) => {
        if (isRange(value)) {
          navigate({
            to: ".",
            search: { ...search, range: value },
            replace: true,
          });
        }
      }}
    >
      {RANGES.map(value => (
        <ToggleButton
          key={value}
          value={value}
          sx={{ textTransform: "none", px: 1.25, borderRadius: 0 }}
        >
          {RANGE_LABELS[value]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
};

/** For what happens both in the app and through MCP */
export const SourcePicker = () => {
  const source = useSource();
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      aria-label="where it was used"
      value={source ?? "all"}
      onChange={(_event, value: unknown) => {
        if (value !== null) {
          navigate({
            to: ".",
            search: {
              ...search,
              source: isSource(value) ? value : undefined,
            },
            replace: true,
          });
        }
      }}
    >
      {(["all", ...APP_SOURCES] as const).map(value => (
        <ToggleButton
          key={value}
          value={value}
          sx={{ textTransform: "none", px: 1.25, borderRadius: 0 }}
        >
          {value === "all" ? "both" : SOURCE_LABELS[value]}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
};

/**
 * Shows what we have, even if getting something newer didn't work. There's only an error instead
 * of the page if there's nothing else to show.
 */
export const QueryView = <T,>({
  query,
  children,
}: {
  query: Pick<
    UseQueryResult<T>,
    "data" | "error" | "refetch" | "isPlaceholderData"
  >;
  children: (data: T) => ReactNode;
}) => {
  const { data, error, refetch, isPlaceholderData } = query;
  const alert = error ? (
    <Alert
      severity={data === undefined ? "error" : "warning"}
      action={
        <Button size="small" variant="text" onClick={() => refetch()}>
          try again
        </Button>
      }
    >
      {data === undefined
        ? "this couldn't be loaded"
        : "this might be out of date, because loading it again didn't work"}
      : {error.message}
    </Alert>
  ) : null;

  if (data === undefined) {
    return (
      alert ?? (
        <Stack sx={{ gap: 2 }} aria-busy="true" aria-label="loading">
          <Skeleton variant="rectangular" height={96} />
          <Skeleton variant="rectangular" height={280} />
        </Stack>
      )
    );
  }
  return (
    <>
      {alert}
      {isPlaceholderData && !error && (
        <LinearProgress aria-label="loading" sx={{ height: 2, mb: "-2px" }} />
      )}
      {children(data)}
    </>
  );
};
