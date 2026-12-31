import {
  Box,
  FormControlLabel,
  Checkbox,
  InputBase,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { metal } from "@typeslayer/common";
import {
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { CenterLoader } from "../../../components/center-loader";
import { NoData } from "../../../components/no-data";
import { CopyTextButton, Page } from "../../../components/page";
import { SidePane } from "../../../components/side-pane";
import {
  type SourceFilesStats,
  useSourceFiles,
} from "../../../hooks/tauri-hooks";
import { CategoryHeader } from "../category-header";
import { FileDetails, GroupDetails } from "./details";
import { FileTable, ROW_HEIGHT } from "./file-table";
import { formatShare } from "./format";
import {
  filterGroups,
  groupFiles,
  type Measure,
  measures,
  type Row,
  rowsOf,
  type SortBy,
  totalsOf,
} from "./groups";
import { ShareBar } from "./share-bar";

/** With few of them there's no need to open what they're in first */
const FEW = 60;

const directoryOf = (path: string) =>
  path.slice(0, path.lastIndexOf("/")) || "/";

/** What the numbers leave out */
const Note = ({
  measure,
  stats: { files, typesWithoutFile },
}: {
  measure: Measure;
  stats: SourceFilesStats;
}) => {
  const count = files.length.toLocaleString();
  switch (measure) {
    case "types": {
      const placed = files.reduce((sum, { types }) => sum + types, 0);
      return `these are the ${placed.toLocaleString()} types that are declared in a file. the other ${typesWithoutFile.toLocaleString()} aren't, for example most unions.`;
    }
    case "lines": {
      const unknown = files.filter(({ lines }) => lines === null).length;
      return unknown === 0
        ? "with comments and empty lines."
        : `with comments and empty lines. ${unknown.toLocaleString()} of the ${count} files aren't on this computer, so they aren't counted.`;
    }
    case "checkTime": {
      const checked = files.filter(({ checkTime }) => checkTime !== null);
      return `the compiler only checked ${checked.length.toLocaleString()} of the ${count} files. it only reads the others, for example because of skipLibCheck.`;
    }
    default:
      return "everything that the compiler had to read, with everything that gets imported.";
  }
};

const Loaded = ({ stats }: { stats: SourceFilesStats }) => {
  const { files, graph } = stats;
  const [measure, setMeasure] = useState<Measure>("types");
  const [sortBy, setSortBy] = useState<SortBy>("types");
  const [isGrouped, setIsGrouped] = useState(true);
  const [query, setQuery] = useState("");
  // what somebody did to a group, because all of them open if there are only a few files
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(
    new Map(),
  );
  /** the path of a file, or the id of a group */
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const deferredQuery = useDeferredValue(query);
  const groups = useMemo(() => groupFiles(files, graph), [files, graph]);
  const shown = useMemo(
    () => filterGroups(groups, deferredQuery),
    [groups, deferredQuery],
  );
  const shownFiles = useMemo(
    () => shown.flatMap(({ files }) => files),
    [shown],
  );
  const totals = useMemo(() => totalsOf(shownFiles), [shownFiles]);
  const hasFew =
    deferredQuery.trim() !== "" &&
    (shown.length === 1 || shownFiles.length <= FEW);
  const isOpen = useCallback(
    (id: string) => toggled.get(id) ?? hasFew,
    [hasFew, toggled],
  );
  const rows = useMemo(
    () => rowsOf({ groups: shown, isGrouped, sortBy, isOpen }),
    [shown, isGrouped, sortBy, isOpen],
  );
  const fromOfPath = useMemo(() => {
    const from = new Map<string, string>();
    for (const { name, files } of groups) {
      for (const { path } of files) {
        from.set(path, name);
      }
    }
    return from;
  }, [groups]);
  const fromOf = useCallback(
    ({ id }: { id: string }) => fromOfPath.get(id) ?? directoryOf(id),
    [fromOfPath],
  );
  const selectedGroup = groups.find(({ id }) => id === selectedId);
  const selectedFile = groups
    .flatMap(({ files }) => files)
    .find(({ path }) => path === selectedId);

  const measureBy = (next: Measure) => {
    setMeasure(next);
    setSortBy(next);
  };
  const sort = (next: SortBy) =>
    next === "name" || next === "position" || next === "bringsAlong"
      ? setSortBy(next)
      : measureBy(next);
  const pick = useCallback((row: Pick<Row, "id" | "file" | "isOpen">) => {
    if (row.file) {
      setSelectedId(row.id);
      return;
    }
    setToggled(toggled => new Map(toggled).set(row.id, !row.isOpen));
    if (!row.isOpen) {
      setSelectedId(row.id);
    }
  }, []);

  // what was picked in the bar can be far down in the table
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const [scrollTo, setScrollTo] = useState<{ id: string } | null>(null);
  useLayoutEffect(() => {
    const index = rows.findIndex(({ id }) => id === scrollTo?.id);
    if (index === -1 || !scroller.current || !table.current) {
      return;
    }
    const top =
      table.current.getBoundingClientRect().top -
      scroller.current.getBoundingClientRect().top;
    scroller.current.scrollBy({ top: top + (index + 1) * ROW_HEIGHT });
    setScrollTo(null);
  }, [rows, scrollTo]);

  const all = totalsOf(groups.flatMap(({ files }) => files));
  const [first, second] = groups
    .map(({ name, files }) => ({
      name,
      share: totalsOf(files)[measure] / Math.max(1, all[measure]),
    }))
    .sort((a, b) => b.share - a.share);

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <Stack
        ref={scroller}
        sx={{
          containerType: "inline-size",
          flex: "1 1 0",
          minWidth: 0,
          height: "100%",
          overflowY: "auto",
          gap: 2,
          // no padding above and below, because the head of the table sticks to the top
          px: { xs: 2, lg: 3.5 },
        }}
      >
        <Box sx={{ pt: 3 }}>
          <CategoryHeader title="Source Files">
            {first.share > 0 && (
              <strong>
                {formatShare(first.share)} of the {measures[measure]}{" "}
                {measure === "checkTime" ? "is" : "are"} from {first.name}
                {second && second.share > 0
                  ? `, and ${formatShare(second.share)} from ${second.name}`
                  : ""}
                .{" "}
              </strong>
            )}
            <Note measure={measure} stats={stats} />
          </CategoryHeader>
        </Box>
        <Stack
          direction="row"
          sx={{ gap: 2, alignItems: "center", flexWrap: "wrap" }}
        >
          <ToggleButtonGroup
            exclusive
            size="small"
            value={measure}
            onChange={(_, next: Measure | null) => next && measureBy(next)}
            aria-label="what to compare"
          >
            {(Object.keys(measures) as Measure[]).map(measure => (
              <ToggleButton
                key={measure}
                value={measure}
                sx={{ px: 1.75, height: 34, textTransform: "none" }}
              >
                {measures[measure]}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <InputBase
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="filter by path or package"
            inputProps={{ "aria-label": "filter by path or package" }}
            sx={{
              flex: "1 1 200px",
              maxWidth: 360,
              px: 1.25,
              height: 34,
              border: 1,
              borderColor: metal[5],
              backgroundColor: metal[0],
              "&.Mui-focused": { borderColor: "secondary.main" },
            }}
          />
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={isGrouped}
                onChange={event => {
                  setIsGrouped(event.target.checked);
                  if (event.target.checked && sortBy === "position") {
                    setSortBy(measure);
                  }
                }}
              />
            }
            label="in groups"
          />
          <Box sx={{ ml: "auto" }}>
            <CopyTextButton
              size="small"
              title="in the order in which TypeScript parsed them"
              text={[...shownFiles]
                .sort((a, b) => a.position - b.position)
                .map(({ path }) => path)
                .join("\n")}
            >
              copy paths
            </CopyTextButton>
          </Box>
        </Stack>
        {shownFiles.length === 0 ? (
          <Typography color="textSecondary">
            no file has that in its path.
          </Typography>
        ) : (
          <>
            <ShareBar
              groups={shown}
              measure={measure}
              onPick={id => {
                setIsGrouped(true);
                setToggled(toggled => new Map(toggled).set(id, true));
                setSelectedId(id);
                setScrollTo({ id });
              }}
            />
            <Box ref={table} sx={{ pb: 3 }}>
              <FileTable
                rows={rows}
                totals={totals}
                totalLabel={
                  shownFiles.length === files.length
                    ? `all ${files.length.toLocaleString()} files`
                    : `${shownFiles.length.toLocaleString()} of ${files.length.toLocaleString()} files`
                }
                isGrouped={isGrouped}
                measure={measure}
                sortBy={sortBy}
                selectedId={selectedId}
                hasGraph={graph !== null}
                fromOf={fromOf}
                onSort={sort}
                onPick={pick}
              />
            </Box>
          </>
        )}
      </Stack>
      {(selectedFile || selectedGroup) && (
        <SidePane
          id="findings"
          label={selectedFile ? "the selected file" : "the selected group"}
          defaultWidth={window.innerWidth < 1200 ? 300 : 400}
          minRest={420}
        >
          <Box sx={{ height: "100%", overflowY: "auto", px: 3, py: 3 }}>
            {selectedFile ? (
              <FileDetails
                key={selectedFile.path}
                file={selectedFile}
                name={selectedFile.path.slice(
                  selectedFile.path.lastIndexOf("/") + 1,
                )}
                from={fromOf({ id: selectedFile.path })}
                onPick={setSelectedId}
                onClose={() => setSelectedId(null)}
              />
            ) : (
              selectedGroup && (
                <GroupDetails
                  key={selectedGroup.id}
                  group={selectedGroup}
                  onPick={setSelectedId}
                  onClose={() => setSelectedId(null)}
                />
              )
            )}
          </Box>
        </SidePane>
      )}
    </Stack>
  );
};

export const SourceFiles = () => {
  const { data: stats, isLoading } = useSourceFiles();
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!stats || stats.files.length === 0) {
    return (
      <Page>
        <NoData />
      </Page>
    );
  }
  return <Loaded stats={stats} />;
};
