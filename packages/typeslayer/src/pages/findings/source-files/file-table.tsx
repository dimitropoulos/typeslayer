import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowUpward from "@mui/icons-material/ArrowUpward";
import ChevronRight from "@mui/icons-material/ChevronRight";
import { Box } from "@mui/material";
import { Bar, CellText, codeStyles } from "@typeslayer/common";
import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { tableStyles } from "../../../components/table-styles";
import { formatShare, formatValue } from "./format";
import {
  type Measure,
  measures,
  type Row,
  type SortBy,
  type Totals,
} from "./groups";

export const ROW_HEIGHT = 34;
const CHUNK = 60;

/** Next to a wide pane there's no space for all of the columns */
const WIDE = "@container (min-width: 680px)";
const WIDEST = "@container (min-width: 900px)";

const widths: Record<Measure, number> = {
  files: 68,
  lines: 84,
  types: 84,
  checkTime: 112,
};

/** It's always there if that's what it's sorted by */
const bringsAlongStyles = (sortBy: SortBy) =>
  sortBy === "bringsAlong"
    ? { fontWeight: 600 }
    : {
        color: "text.secondary",
        display: "none",
        [WIDEST]: { display: "table-cell" },
      };

const SortButton = ({
  isActive,
  isAscending = false,
  onClick,
  children,
}: {
  isActive: boolean;
  isAscending?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => {
  const Arrow = isAscending ? ArrowUpward : ArrowDownward;
  return (
    <Box
      component="button"
      type="button"
      onClick={onClick}
      sx={{
        all: "unset",
        cursor: "pointer",
        display: "inline-flex",
        verticalAlign: "bottom",
        alignItems: "center",
        gap: 0.5,
        color: isActive ? "text.primary" : "inherit",
        fontWeight: isActive ? 600 : 400,
        "&:hover": { color: "text.primary" },
        "&:focus-visible": { outline: 2, outlineColor: "secondary.main" },
      }}
    >
      {isActive && <Arrow sx={{ fontSize: 14 }} />}
      {children}
    </Box>
  );
};

const Value = ({
  totals,
  row,
  column,
}: {
  totals: Totals;
  row?: Row;
  column: Measure;
}) => {
  const isUnknown =
    row?.file &&
    (column === "lines" || column === "checkTime") &&
    row.file[column] === null;
  return (
    <CellText>
      {isUnknown || (column === "checkTime" && totals.checkTime === 0)
        ? "–"
        : formatValue(totals[column], column)}
    </CellText>
  );
};

const FileRow = memo(
  ({
    row,
    columns,
    measure,
    total,
    max,
    isSelected,
    bringsAlong,
    from,
    onPick,
  }: {
    row: Row;
    columns: Measure[];
    measure: Measure;
    total: number;
    max: number;
    isSelected: boolean;
    /** What it's sorted by, if there's a column for what it brings along */
    bringsAlong: SortBy | undefined;
    from: string | undefined;
    onPick: (row: Row) => void;
  }) => {
    const { file, name, depth, totals, isOpen, position } = row;
    const value = totals[measure];
    const move = (event: KeyboardEvent<HTMLTableRowElement>) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onPick(row);
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
        return;
      }
      const all = [
        ...(event.currentTarget
          .closest("table")
          ?.querySelectorAll<HTMLElement>("tr[tabindex]") ?? []),
      ];
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = all[all.indexOf(event.currentTarget) + step];
      if (next) {
        event.preventDefault();
        next.focus();
      }
    };
    return (
      <Box
        component="tr"
        tabIndex={0}
        aria-selected={isSelected}
        aria-expanded={isOpen}
        onClick={() => onPick(row)}
        onKeyDown={move}
        sx={{ height: ROW_HEIGHT, cursor: "pointer" }}
      >
        {from !== undefined && <td className="number index">{position}</td>}
        <Box
          component="td"
          title={file?.path ?? name}
          sx={{ "&&": { pl: 1.25 + depth * 2.5 } }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 0.5,
              minWidth: 0,
              ...(file
                ? { ...codeStyles, fontSize: "0.85rem" }
                : { fontWeight: 600 }),
            }}
          >
            {isOpen !== undefined && (
              <ChevronRight
                sx={{
                  fontSize: 18,
                  ml: -0.5,
                  color: "text.secondary",
                  transform: isOpen ? "rotate(90deg)" : undefined,
                }}
              />
            )}
            <Box
              component="span"
              sx={{ overflow: "hidden", textOverflow: "ellipsis" }}
            >
              {name}
            </Box>
          </Box>
        </Box>
        {from !== undefined && (
          <Box
            component="td"
            sx={{
              color: "text.secondary",
              display: "none",
              [WIDEST]: { display: "table-cell" },
            }}
          >
            <CellText>{from}</CellText>
          </Box>
        )}
        {columns.map(column => (
          <Box
            component="td"
            key={column}
            className="number"
            sx={
              column === measure
                ? { fontWeight: 600 }
                : {
                    color: "text.secondary",
                    display: "none",
                    [WIDE]: { display: "table-cell" },
                  }
            }
          >
            <Value totals={totals} row={row} column={column} />
          </Box>
        ))}
        {bringsAlong && (
          <Box
            component="td"
            className="number"
            sx={bringsAlongStyles(bringsAlong)}
          >
            <CellText>{row.bringsAlong?.toLocaleString() ?? "–"}</CellText>
          </Box>
        )}
        <td className="number">
          <CellText>{value > 0 ? formatShare(value / total) : "–"}</CellText>
        </td>
        <td>{value > 0 && <Bar share={value / max} />}</td>
      </Box>
    );
  },
);

/** The rows that can't be seen are just empty space, because there can be many thousands */
const Chunk = ({
  height,
  children,
}: {
  height: number;
  children: () => ReactNode;
}) => {
  const body = useRef<HTMLTableSectionElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  useEffect(() => {
    if (!body.current) {
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsVisible(entry.isIntersecting),
      { rootMargin: "800px" },
    );
    observer.observe(body.current);
    return () => observer.disconnect();
  }, []);
  return (
    <tbody ref={body}>
      {isVisible ? (
        children()
      ) : (
        <tr aria-hidden>
          <Box component="td" sx={{ "&&": { p: 0, height } }} />
        </tr>
      )}
    </tbody>
  );
};

export const FileTable = ({
  rows,
  totals,
  totalLabel,
  isGrouped,
  measure,
  sortBy,
  selectedId,
  hasGraph,
  fromOf,
  onSort,
  onPick,
}: {
  rows: Row[];
  totals: Totals;
  totalLabel: string;
  isGrouped: boolean;
  measure: Measure;
  sortBy: SortBy;
  selectedId: string | null;
  /** Without it, it's not known why any of them are there */
  hasGraph: boolean;
  /** The folder or the package of a file, for when they aren't in groups */
  fromOf: (row: Row) => string;
  onSort: (sortBy: SortBy) => void;
  onPick: (row: Row) => void;
}) => {
  const columns = (Object.keys(measures) as Measure[]).filter(
    column => isGrouped || column !== "files",
  );
  const total = totals[measure];
  const max = rows.reduce((max, row) => Math.max(max, row.totals[measure]), 0);
  const sorted = (column: SortBy) =>
    sortBy !== column
      ? undefined
      : column === "name" || column === "position"
        ? "ascending"
        : "descending";

  return (
    <Box
      component="table"
      sx={{
        ...tableStyles,
        tableLayout: "fixed",
        "& td": {
          ...tableStyles["& th, & td"],
          py: 0,
          whiteSpace: "nowrap",
          overflow: "hidden",
        },
      }}
    >
      <thead>
        <tr>
          {!isGrouped && (
            <Box
              component="th"
              className="number"
              sx={{ width: 66 }}
              aria-sort={sorted("position")}
              title="the order in which TypeScript parsed them"
            >
              <SortButton
                isActive={sortBy === "position"}
                isAscending
                onClick={() => onSort("position")}
              >
                #
              </SortButton>
            </Box>
          )}
          <th aria-sort={sorted("name")}>
            <SortButton
              isActive={sortBy === "name"}
              isAscending
              onClick={() => onSort("name")}
            >
              {isGrouped ? "from" : "file"}
            </SortButton>
          </th>
          {!isGrouped && (
            <Box
              component="th"
              sx={{
                width: "24%",
                display: "none",
                [WIDEST]: { display: "table-cell" },
              }}
            >
              from
            </Box>
          )}
          {columns.map(column => (
            <Box
              component="th"
              key={column}
              className="number"
              aria-sort={sorted(column)}
              sx={{
                width: widths[column],
                ...(column !== measure && {
                  display: "none",
                  [WIDE]: { display: "table-cell" },
                }),
              }}
            >
              <SortButton
                isActive={sortBy === column}
                onClick={() => onSort(column)}
              >
                {measures[column]}
              </SortButton>
            </Box>
          ))}
          {hasGraph && (
            <Box
              component="th"
              className="number"
              aria-sort={sorted("bringsAlong")}
              title="other files that are only there because of it"
              sx={{ width: 116, ...bringsAlongStyles(sortBy) }}
            >
              <SortButton
                isActive={sortBy === "bringsAlong"}
                onClick={() => onSort("bringsAlong")}
              >
                brings along
              </SortButton>
            </Box>
          )}
          <Box
            component="th"
            className="number"
            sx={{ width: 80 }}
            title={`of the ${measures[measure]} of all files that are shown`}
          >
            share
          </Box>
          <Box
            component="th"
            sx={{ width: "12%" }}
            aria-label="compared with the largest"
          />
        </tr>
      </thead>
      <tbody>
        <Box component="tr" sx={{ height: ROW_HEIGHT }}>
          {!isGrouped && <td />}
          <td>
            <CellText>{totalLabel}</CellText>
          </td>
          {!isGrouped && (
            <Box
              component="td"
              sx={{ display: "none", [WIDEST]: { display: "table-cell" } }}
            />
          )}
          {columns.map(column => (
            <Box
              component="td"
              key={column}
              className="number"
              sx={{
                fontWeight: column === measure ? 600 : 400,
                ...(column !== measure && {
                  display: "none",
                  [WIDE]: { display: "table-cell" },
                }),
              }}
            >
              <Value totals={totals} column={column} />
            </Box>
          ))}
          {hasGraph && (
            <Box component="td" sx={bringsAlongStyles(sortBy)} aria-hidden />
          )}
          <td />
          <td />
        </Box>
      </tbody>
      {Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, index) => {
        const part = rows.slice(index * CHUNK, (index + 1) * CHUNK);
        return (
          <Chunk key={index} height={part.length * ROW_HEIGHT}>
            {() =>
              part.map(row => (
                <FileRow
                  key={row.id}
                  row={row}
                  columns={columns}
                  measure={measure}
                  total={total}
                  max={max}
                  isSelected={row.id === selectedId}
                  bringsAlong={hasGraph ? sortBy : undefined}
                  from={isGrouped ? undefined : fromOf(row)}
                  onPick={onPick}
                />
              ))
            }
          </Chunk>
        );
      })}
    </Box>
  );
};
