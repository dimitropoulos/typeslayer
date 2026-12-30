import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import {
  cold,
  headingFont,
  heat,
  Headline,
  metal,
  textFont,
} from "@typeslayer/common";
import type { EChartsOption } from "echarts";
import ReactECharts from "echarts-for-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { Page } from "../../components/page";
import {
  formatElapsed,
  formatMicroseconds,
  friendlyPath,
} from "../../components/utils";
import { useToast } from "../../contexts/toast-context";
import {
  type TreemapNode,
  useAnalyzeTrace,
  useProjectRoot,
  useRelativePaths,
  useTreemap,
} from "../../hooks/tauri-hooks";
import { countOutliers } from "../findings/use-findings";
import { groupByDirectory } from "./group";

const escape = (text: string) =>
  text.replace(/[&<>"]/g, character => `&#${character.charCodeAt(0)};`);

const percent = (part: number, whole: number) =>
  `${((part / whole) * 100).toFixed(part / whole < 0.1 ? 2 : 1)}%`;

/** What the time means, because the numbers don't add up to how long you wait */
const WhatElse = ({
  checkingTime,
  isOpen,
  onClose,
}: {
  checkingTime: number;
  isOpen: boolean;
  onClose: () => void;
}) => {
  const { data: analyzeTrace } = useAnalyzeTrace();
  const { totalDuration, totalFiles } = analyzeTrace?.fileStatistics ?? {};
  return (
    <Dialog open={isOpen} onClose={onClose}>
      <DialogTitle>what else takes time</DialogTitle>
      <DialogContent>
        <Stack sx={{ gap: 2 }}>
          <Typography>
            just because a certain file takes longer to compile doesn't
            necessarily mean it's the root cause of slow compilation times.
          </Typography>
          <Typography>
            very often, the problematic type is deeper, and this file is just
            the starting point... but at least this gives you <em>some</em>{" "}
            specific place to start.
          </Typography>
          <Typography>
            click on a rectangle of interest to get the path. then take that
            path into Perfetto and see if you can glean more information about
            what's below.
          </Typography>
          {totalDuration ? (
            <Typography>
              {analyzeTrace?.elapsed
                ? `the compiler ran for ${formatMicroseconds(analyzeTrace.elapsed)}. `
                : null}
              checking the files in here adds up to{" "}
              {formatMicroseconds(checkingTime)}, and parsing, binding and
              checking all {totalFiles?.toLocaleString()} files adds up to{" "}
              {formatMicroseconds(totalDuration)}. it works on several files at
              once, so you don't wait that long.
            </Typography>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>close</Button>
      </DialogActions>
    </Dialog>
  );
};

const Loaded = ({ files }: { files: TreemapNode[] }) => {
  const { data: relativePaths } = useRelativePaths();
  const { data: projectRoot } = useProjectRoot();
  const { data: analyzeTrace } = useAnalyzeTrace();
  const { showToast } = useToast();
  const chart = useRef<ReactECharts>(null);
  const [isExplaining, setIsExplaining] = useState(false);

  const allWork = analyzeTrace?.fileStatistics.totalDuration;
  const elapsed = analyzeTrace?.elapsed;
  const totalFiles = analyzeTrace?.fileStatistics.totalFiles;
  const checkingTime = files.reduce((sum, { value }) => sum + value, 0);
  const outliers = countOutliers(files.map(({ value }) => value));

  const formatPath = useCallback(
    (path: string | undefined) =>
      path ? friendlyPath(path, projectRoot, relativePaths) : "",
    [projectRoot, relativePaths],
  );

  const copyPath = async (path: string | undefined) => {
    if (path) {
      await navigator.clipboard.writeText(path);
      showToast({
        message:
          "copied file path to clipboard.\n\npaste it into Perfetto to learn more.",
        severity: "success",
      });
    }
  };

  const option = useMemo<EChartsOption>(() => {
    const hot = new Set(files.slice(0, outliers));
    const names = new Map(files.map((file, index) => [String(index), file]));
    const ids = new Map(files.map((file, index) => [file, String(index)]));
    return {
      backgroundColor: "transparent",
      textStyle: { fontFamily: textFont },
      tooltip: {
        backgroundColor: metal[2],
        borderColor: metal[5],
        textStyle: { color: "#EFE7E1", fontFamily: textFont, fontSize: 14 },
        extraCssText: "border-radius:0;max-width:440px;white-space:normal",
        formatter: params => {
          if (Array.isArray(params)) {
            return "";
          }
          const { data, name, value } = params as {
            data?: { id?: string };
            name: string;
            value: number;
          };
          const file = names.get(data?.id ?? "");
          const rows = [
            ["time", formatMicroseconds(value)],
            ["of the time to check these files", percent(value, checkingTime)],
            ...(allWork
              ? [["of everything the compiler did", percent(value, allWork)]]
              : []),
          ];
          return `<strong>${escape(name)}</strong>${
            file?.path
              ? `<div style="opacity:.75;overflow-wrap:anywhere">${escape(formatPath(file.path))}</div>`
              : ""
          }<table style="margin-top:6px;width:100%">${rows
            .map(
              ([label, value]) =>
                `<tr><td style="opacity:.75;padding-right:18px">${label}</td><td style="text-align:right;font-weight:700">${value}</td></tr>`,
            )
            .join("")}</table>`;
        },
      },
      series: [
        {
          type: "treemap",
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          breadcrumb: { show: false },
          roam: true,
          nodeClick: false,
          label: {
            show: true,
            color: "#fff",
            fontSize: 14,
            lineHeight: 18,
            position: "insideTopLeft",
            formatter: ({ name, value }) =>
              `${name}\n{time|${formatMicroseconds(value as number)}}`,
            rich: { time: { fontSize: 12.5, color: "#EFE7E1C0" } },
          },
          upperLabel: {
            show: true,
            height: 24,
            color: "#EFE7E1",
            fontFamily: headingFont,
            fontSize: 15,
            fontWeight: 600,
            formatter: ({ name, value }) =>
              `${name}   ${formatMicroseconds(value as number)}`,
          },
          emphasis: { itemStyle: { borderColor: heat.top } },
          levels: [
            {
              upperLabel: { show: false },
              itemStyle: {
                gapWidth: 6,
                borderWidth: 0,
                color: metal[0],
                borderColor: metal[0],
              },
            },
            {
              itemStyle: {
                color: metal[1],
                borderColor: metal[1],
                gapWidth: 2,
              },
            },
          ],
          data: groupByDirectory(files).map(({ name, value, files }) => ({
            name,
            value,
            children: files.map(file => ({
              id: ids.get(file) ?? "",
              name: file.name,
              value: file.value,
              itemStyle: {
                color: hot.has(file)
                  ? {
                      type: "linear" as const,
                      x: 0,
                      y: 0,
                      x2: 0,
                      y2: 1,
                      colorStops: [
                        { offset: 0, color: heat.mid },
                        { offset: 1, color: heat.low },
                      ],
                    }
                  : metal[4],
              },
            })),
          })),
        },
      ],
    };
  }, [files, outliers, checkingTime, allWork, formatPath]);

  const highlight = (index: number, isOn: boolean) =>
    chart.current?.getEchartsInstance().dispatchAction({
      type: isOn ? "highlight" : "downplay",
      seriesIndex: 0,
      targetNodeId: String(index),
    });

  const [slowest] = files;
  return (
    <Stack sx={{ height: "100%", gap: 2, px: 3.5, pt: 2.5, pb: 2 }}>
      <Stack
        direction="row"
        sx={{ gap: 4, alignItems: "flex-end", flexWrap: "wrap" }}
      >
        <Box sx={{ flex: "1 1 480px" }}>
          <Headline variant="h2">Treemap</Headline>
          <Typography
            color="textSecondary"
            sx={{
              mt: 0.75,
              maxWidth: 820,
              "& strong": { color: "text.primary" },
            }}
          >
            <strong>
              {outliers === 0
                ? "no file is far slower than the others. "
                : `${slowest.name} takes ${formatMicroseconds(slowest.value)}, that's ${percent(slowest.value, checkingTime)} of the checking. `}
            </strong>
            the larger the rectangle, the longer it took to check that file. the
            slowest one isn't always the cause.{" "}
            <Link component="button" onClick={() => setIsExplaining(true)}>
              what else takes time
            </Link>
          </Typography>
        </Box>
        <Stack
          component="dl"
          direction="row"
          sx={{
            gap: 3,
            m: 0,
            "& dt": { color: "text.secondary", fontSize: "0.9rem" },
            "& dd": { m: 0, fontWeight: 700, fontSize: "1.15rem" },
          }}
        >
          {elapsed !== undefined && (
            <div>
              <dt>from start to end</dt>
              <dd>{formatElapsed(elapsed)}</dd>
            </div>
          )}
          <div>
            <dt>checking these files</dt>
            <dd>{formatElapsed(checkingTime)}</dd>
          </div>
          {totalFiles !== undefined && (
            <div>
              <dt>files in total</dt>
              <dd>{totalFiles.toLocaleString()}</dd>
            </div>
          )}
        </Stack>
      </Stack>

      <Stack direction="row" sx={{ flexGrow: 1, minHeight: 0, gap: 3 }}>
        <Box sx={{ flex: "1 1 0", minWidth: 0 }}>
          <ReactECharts
            ref={chart}
            option={option}
            style={{ height: "100%", width: "100%" }}
            opts={{ renderer: "svg" }}
            onEvents={{
              click: ({ data }: { data?: { id?: string } }) =>
                copyPath(files[Number(data?.id)]?.path),
            }}
          />
        </Box>
        <Stack sx={{ width: 330, flexShrink: 0 }}>
          <Stack
            direction="row"
            sx={{ alignItems: "baseline", gap: 1, pb: 0.75 }}
          >
            <Typography variant="h5" component="h2">
              slowest files
            </Typography>
            <Typography variant="body2" color="textSecondary">
              all {files.length.toLocaleString()} of them
            </Typography>
          </Stack>
          <Box
            component="ol"
            sx={{
              m: 0,
              p: 0,
              listStyle: "none",
              overflowY: "auto",
              borderTop: 1,
              borderColor: "divider",
            }}
          >
            {files.map((file, index) => (
              <Box
                component="li"
                key={file.path ?? file.name}
                sx={{
                  contentVisibility: "auto",
                  containIntrinsicSize: "auto 34px",
                }}
              >
                <Box
                  component="button"
                  type="button"
                  title={`${formatPath(file.path)}\nclick to copy the path`}
                  onClick={() => copyPath(file.path)}
                  onMouseEnter={() => highlight(index, true)}
                  onMouseLeave={() => highlight(index, false)}
                  sx={{
                    all: "unset",
                    boxSizing: "border-box",
                    display: "grid",
                    gridTemplateColumns: "minmax(0, 1fr) auto",
                    columnGap: 1.5,
                    width: "100%",
                    px: 1,
                    pt: 0.6,
                    cursor: "pointer",
                    borderBottom: 1,
                    borderColor: "divider",
                    "&:hover": { backgroundColor: "action.hover" },
                    "&:focus-visible": {
                      outline: 2,
                      outlineColor: "secondary.main",
                      outlineOffset: -2,
                    },
                  }}
                >
                  <Box
                    component="span"
                    sx={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {file.name}
                  </Box>
                  <Box
                    component="span"
                    sx={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatMicroseconds(file.value)}
                  </Box>
                  <Box
                    aria-hidden
                    sx={{
                      gridColumn: "1 / -1",
                      mt: 0.4,
                      height: 3,
                      width: `${(file.value / slowest.value) * 100}%`,
                      backgroundColor: index < outliers ? heat.high : cold,
                    }}
                  />
                </Box>
              </Box>
            ))}
          </Box>
        </Stack>
      </Stack>
      <WhatElse
        checkingTime={checkingTime}
        isOpen={isExplaining}
        onClose={() => setIsExplaining(false)}
      />
    </Stack>
  );
};

export const Treemap = () => {
  const { data: files, isLoading, error } = useTreemap();
  if (isLoading) {
    return <CenterLoader />;
  }
  if (error) {
    return (
      <Page>
        <Headline sx={{ color: "error.main" }}>
          error loading the treemap
        </Headline>
        <Typography>{String(error)}</Typography>
      </Page>
    );
  }
  if (!files || files.length === 0) {
    return (
      <Page>
        <NoData />
      </Page>
    );
  }
  return <Loaded files={files} />;
};
