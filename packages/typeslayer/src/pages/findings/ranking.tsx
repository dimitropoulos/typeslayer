import OpenInNew from "@mui/icons-material/OpenInNew";
import { Box, InputBase, Stack, Tab, Tabs, Typography } from "@mui/material";
import { CellText, codeStyles, Bar, metal } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import { type KeyboardEvent, type ReactNode, useMemo, useState } from "react";
import { DisplayRecursiveType } from "../../components/display-recursive-type";
import {
  CopyPromptButton,
  CopyTextButton,
  PageButton,
  PageLink,
} from "../../components/page";
import { tableStyles } from "../../components/table-styles";
import {
  TypeFacts,
  useTypeName,
  TypeTitle,
} from "../../components/type-header";
import { SidePane } from "../../components/side-pane";
import { TypeList } from "../../components/type-list";
import {
  useFriendlyPackageName,
  useTypeDescriptions,
} from "../../hooks/tauri-hooks";
import { countOutliers } from "./use-findings";
import { CategoryHeader } from "./category-header";

export interface RankedType {
  id: TypeId;
  value: number;
  path: string | undefined;
  /** Where it's from, for names like `T` that say nothing by themselves */
  owner?: string | undefined;
}

/** What's behind the number: a list of types, or something else to look at */
export type RankedList =
  | { title: string; ids: TypeId[] }
  | { title: string; content: ReactNode };

const words = ["", "one", "two", "three", "four", "five", "six", "seven"];

const DetailTabs = ({
  typeId,
  list,
}: {
  typeId: TypeId;
  list?: RankedList | undefined;
}) => {
  const [tab, setTab] = useState<"list" | "definition">("list");
  const entries = useMemo(
    () => (list && "ids" in list ? list.ids.map(id => ({ id })) : []),
    [list],
  );
  const active = list ? tab : "definition";
  return (
    <Stack sx={{ gap: 1.5 }}>
      <Tabs value={active} onChange={(_, value) => setTab(value)}>
        {list && (
          <Tab
            value="list"
            label={
              "ids" in list
                ? `${list.ids.length.toLocaleString()} ${list.title}`
                : list.title
            }
          />
        )}
        <Tab value="definition" label="full definition" />
      </Tabs>
      {active === "list" ? (
        list && "content" in list ? (
          list.content
        ) : (
          <TypeList entries={entries} />
        )
      ) : (
        <DisplayRecursiveType id={typeId} />
      )}
    </Stack>
  );
};

const Detail = ({
  item,
  unit,
  list,
}: {
  item: RankedType;
  unit: string;
  list?: RankedList | undefined;
}) => {
  const { type, name } = useTypeName(item.id);
  if (!type) {
    return null;
  }
  const prompt = `The type "${name}" (id ${item.id} in the types.json of TypeScript's --generateTrace${item.path ? `, declared in ${item.path}` : ""}) has ${item.value.toLocaleString()} ${unit}. Find out where it comes from, and whether that makes type checking slow. If it does, make it smaller without changing what the code accepts, and check with the \`benchmark\` tool of TypeSlayer that it's faster than before.`;
  return (
    <Stack sx={{ gap: 2 }}>
      <TypeTitle name={name} />
      <TypeFacts type={type} />
      <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
        <PageButton
          variant="outlined"
          size="small"
          startIcon={<OpenInNew />}
          to="/search/$typeId"
          params={{ typeId: String(item.id) }}
        >
          open this type
        </PageButton>
        <PageButton
          variant="outlined"
          size="small"
          to="/type-graph/$typeId"
          params={{ typeId: String(item.id) }}
        >
          in the graph
        </PageButton>
        <CopyTextButton size="small" text={JSON.stringify(type, null, 2)}>
          copy it
        </CopyTextButton>
        <CopyPromptButton size="small" prompt={prompt} />
      </Stack>
      <DetailTabs key={item.id} typeId={item.id} list={list} />
    </Stack>
  );
};

/** Next to a wide pane there's no space for all of the columns */
const WIDE = "@container (min-width: 680px)";

/** A list of types, from the one with the most of something to the one with the least */
export const Ranking = ({
  title,
  description,
  unit,
  total,
  items,
  format = value => value.toLocaleString(),
  getList,
}: {
  title: string;
  description: ReactNode;
  unit: string;
  /** How many there are, if not all of them are here */
  total?: number | undefined;
  items: RankedType[];
  format?: (value: number) => string;
  getList?: (item: RankedType) => RankedList | undefined;
}) => {
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<TypeId | null>(null);
  const friendlyPackageName = useFriendlyPackageName();
  const { data: names } = useTypeDescriptions(items.map(({ id }) => id));

  const max = items[0]?.value ?? 0;
  const outliers = countOutliers(items.map(({ value }) => value));
  const query = filter.trim().toLowerCase();
  const shown = items
    .map((item, index) => ({ ...item, index }))
    .filter(
      ({ id, path, owner }) =>
        query === "" ||
        String(id).includes(query) ||
        names?.[id]?.toLowerCase().includes(query) ||
        owner?.toLowerCase().includes(query) ||
        path?.toLowerCase().includes(query),
    );
  const selected = shown.find(({ id }) => id === selectedId) ?? shown[0];
  const list = selected && getList?.(selected);

  const move = (event: KeyboardEvent<HTMLTableRowElement>) => {
    const row = event.currentTarget;
    const next =
      event.key === "ArrowDown"
        ? row.nextElementSibling
        : event.key === "ArrowUp"
          ? row.previousElementSibling
          : null;
    if (next instanceof HTMLElement) {
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <Stack
        sx={{
          containerType: "inline-size",
          flex: "1 1 0",
          minWidth: 0,
          height: "100%",
          overflowY: "auto",
          gap: 2,
          px: { xs: 2, lg: 3.5 },
          py: 3,
        }}
      >
        <CategoryHeader title={title}>
          {outliers > 0 ? (
            <strong>
              {words[outliers] ?? outliers} {outliers === 1 ? "is" : "are"} far
              ahead, with {format(items[outliers - 1].value)} {unit}
              {outliers === 1 ? "" : " or more"}. the next one has{" "}
              {format(items[outliers].value)}.{" "}
            </strong>
          ) : (
            max > 0 && (
              <strong>
                the largest has {format(max)} {unit}, and the others aren't far
                behind.{" "}
              </strong>
            )
          )}
          {description}
        </CategoryHeader>
        <Stack
          direction="row"
          sx={{ gap: 2.5, alignItems: "center", flexWrap: "wrap" }}
        >
          <InputBase
            value={filter}
            onChange={event => setFilter(event.target.value)}
            placeholder="filter by name, file or id"
            inputProps={{ "aria-label": "filter by name, file or id" }}
            sx={{
              width: 260,
              px: 1.25,
              height: 34,
              border: 1,
              borderColor: metal[5],
              backgroundColor: metal[0],
              "&.Mui-focused": { borderColor: "secondary.main" },
            }}
          />
          <Typography variant="body2" color="textSecondary" sx={{ ml: "auto" }}>
            {total !== undefined && total > items.length ? (
              <>
                the {items.length.toLocaleString()} largest of{" "}
                {total.toLocaleString()} (
                <PageLink to="/settings">show more</PageLink>)
              </>
            ) : (
              `all ${items.length.toLocaleString()} of them`
            )}
          </Typography>
        </Stack>
        <Box component="table" sx={{ ...tableStyles, tableLayout: "fixed" }}>
          <thead>
            <tr>
              <Box component="th" className="number" sx={{ width: 40 }}>
                #
              </Box>
              <th>type</th>
              <Box
                component="th"
                sx={{
                  width: "17%",
                  display: "none",
                  [WIDE]: { display: "table-cell" },
                }}
              >
                from
              </Box>
              <Box component="th" className="number" sx={{ width: 72 }}>
                id
              </Box>
              <Box
                component="th"
                className="number"
                sx={{ width: 88 }}
                title={unit}
              >
                how many
              </Box>
              <Box
                component="th"
                sx={{ width: "15%" }}
                aria-label="compared with the largest"
              />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ id, value, path, owner, index }) => (
              <Box
                component="tr"
                key={id}
                tabIndex={0}
                aria-selected={id === selected?.id}
                onClick={() => setSelectedId(id)}
                onFocus={() => setSelectedId(id)}
                onKeyDown={move}
                sx={{
                  "& td": {
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  },
                }}
              >
                <Box component="td" className="number index">
                  {index + 1}
                </Box>
                <Box
                  component="td"
                  sx={{ ...codeStyles, fontSize: "0.82rem" }}
                  title={names?.[id]}
                >
                  <CellText>
                    {names?.[id] ?? "…"}
                    {owner && (
                      <Box component="span" sx={{ color: "text.secondary" }}>
                        {" "}
                        of {owner}
                      </Box>
                    )}
                  </CellText>
                  {path && (
                    // in a small window there's no space for a column
                    <Typography
                      noWrap
                      variant="body2"
                      color="textSecondary"
                      sx={{ [WIDE]: { display: "none" } }}
                    >
                      {friendlyPackageName(path)}
                    </Typography>
                  )}
                </Box>
                <Box
                  component="td"
                  sx={{
                    color: "text.secondary",
                    fontSize: "0.9rem",
                    display: "none",
                    [WIDE]: { display: "table-cell" },
                  }}
                  title={path}
                >
                  <CellText>{path && friendlyPackageName(path)}</CellText>
                </Box>
                <Box
                  component="td"
                  className="number"
                  sx={{ color: "text.secondary" }}
                >
                  <CellText>{id}</CellText>
                </Box>
                <Box component="td" className="number" sx={{ fontWeight: 600 }}>
                  <CellText>{format(value)}</CellText>
                </Box>
                <td>
                  <Bar
                    share={max > 0 ? value / max : 0}
                    isHot={index < outliers}
                  />
                </td>
              </Box>
            ))}
          </tbody>
        </Box>
        {shown.length === 0 && (
          <Typography color="textSecondary">
            none of the {items.length.toLocaleString()} largest are like that.
          </Typography>
        )}
      </Stack>
      <SidePane
        id="findings"
        label="the selected type"
        defaultWidth={window.innerWidth < 1200 ? 300 : 400}
        minRest={420}
      >
        <Box sx={{ height: "100%", overflowY: "auto", px: 3, py: 3 }}>
          {selected && <Detail item={selected} unit={unit} list={list} />}
        </Box>
      </SidePane>
    </Stack>
  );
};
