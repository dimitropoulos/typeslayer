import {
  Alert,
  AlertTitle,
  Box,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import {
  depthLimitInfo,
  type EventChecktypes__CheckCrossProductUnion_DepthLimit,
  type EventChecktypes__CheckTypeRelatedTo_DepthLimit,
  type EventChecktypes__GetTypeAtFlowNode_DepthLimit,
  type EventChecktypes__InstantiateType_DepthLimit,
  type EventChecktypes__RecursiveTypeRelatedTo_DepthLimit,
  type EventChecktypes__RemoveSubtypes_DepthLimit,
  type EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit,
  type EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit,
  type TypeId,
} from "@typeslayer/validate";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { Code } from "../../components/code";
import { DisplayRecursiveType } from "../../components/display-recursive-type";
import { NoData } from "../../components/no-data";
import { OpenablePath } from "../../components/openable-path";
import { TabLabel } from "../../components/tab-label";
import {
  getHumanReadableName,
  TypeSummary,
} from "../../components/type-summary";
import { extractPath } from "../../components/utils";
import {
  useAnalyzeTrace,
  useGetResolvedTypeById,
  useProjectRoot,
  useRelativePaths,
} from "../../hooks/tauri-hooks";
import type { Located } from "../../types/analyze-trace";
import {
  AWARD_SELECTOR_COLUMN_WIDTH,
  awards,
  MaybePathCaption,
} from "./awards";
import { TitleSubtitle } from "./title-subtitle";
import type { TypeLevelLimitAwardId } from "./type-level-limits";

type LimitType =
  | EventChecktypes__InstantiateType_DepthLimit
  | EventChecktypes__RecursiveTypeRelatedTo_DepthLimit
  | EventChecktypes__TypeRelatedToDiscriminatedType_DepthLimit
  | EventChecktypes__CheckCrossProductUnion_DepthLimit
  | EventChecktypes__CheckTypeRelatedTo_DepthLimit
  | EventChecktypes__GetTypeAtFlowNode_DepthLimit
  | EventChecktypes__RemoveSubtypes_DepthLimit
  | EventChecktypes__TraceUnionsOrIntersectionsTooLarge_DepthLimit;

export const ShowTypeLimit = <L extends LimitType>({
  getKey,
  getListItemTypeId,
  inlineBarGraph,
  awardId,
  tabs,
}: {
  getKey: (current: L) => string;
  /** leave this out if TypeScript doesn't say which types were involved */
  getListItemTypeId?: (current: L) => TypeId;
  inlineBarGraph: (current: L, first: L) => ReactNode;
  awardId: TypeLevelLimitAwardId;
  tabs?: (current: L) => { tabName: string; content: TypeId }[];
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const relativePaths = useRelativePaths();
  const projectRoot = useProjectRoot();
  const [selectedTabName, setSelectedTabName] = useState<string>("json");

  const { icon: Icon } = awards[awardId];

  const { title, notFound } = depthLimitInfo[awardId];

  const { data: analyzeTrace } = useAnalyzeTrace();

  const handleTypeClick = useCallback((index: number) => {
    setSelectedIndex(index);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, []);

  const isLoading = relativePaths.isLoading || projectRoot.isLoading;

  const data = (analyzeTrace?.depthLimits[awardId] || []) as Located<L>[];
  const first: Located<L> | undefined = data[0];

  const hasItems = data.length > 0;

  const hasData =
    relativePaths.data !== undefined &&
    projectRoot.data !== undefined &&
    analyzeTrace;

  const nonePresent = (
    <Alert severity="success" sx={{ mx: 1 }}>
      <AlertTitle>{notFound}</AlertTitle>
      that's a good thing!
    </Alert>
  );

  const items = (
    <List>
      {data.map((current, index) => {
        const props = {
          inlineBarGraph: inlineBarGraph(current, first),
          onClick: () => handleTypeClick(index),
          selected: index === selectedIndex,
        };
        const key = getKey(current);
        return getListItemTypeId ? (
          <LimitListItem
            key={key}
            typeId={getListItemTypeId(current)}
            {...props}
          />
        ) : (
          <TypelessLimitListItem key={key} location={current} {...props} />
        );
      })}
    </List>
  );

  const currentItem = data[selectedIndex];

  const currentTabs = currentItem && tabs ? tabs(currentItem) : [];
  const currentTab = currentTabs.find(tab => tab.tabName === selectedTabName);

  return (
    <Stack
      sx={{
        flexDirection: "row",
        alignItems: "flex-start",
        height: "100%",
      }}
    >
      <Stack
        sx={{
          width: AWARD_SELECTOR_COLUMN_WIDTH,
          background: hasItems ? "#000000" : "transparent",
          flexShrink: 0,
          gap: 2,
          p: 1,
          pb: 2,
          overflowY: "auto",
          maxHeight: "100%",
          minHeight: "100%",
          borderRight: 1,
          borderColor: hasItems ? "divider" : "transparent",
        }}
      >
        <TitleSubtitle
          title={title}
          subtitle={awards[awardId].description}
          icon={<Icon fontSize="large" />}
        />

        {isLoading ? (
          <CenterLoader />
        ) : hasData ? (
          hasItems ? (
            items
          ) : (
            nonePresent
          )
        ) : (
          <NoData />
        )}
      </Stack>

      {hasItems ? (
        <Box
          sx={{
            px: 2,
            pb: 2,
            overflowY: "auto",
            maxHeight: "100%",
            width: "100%",
            height: "100%",
          }}
          ref={scrollContainerRef}
        >
          {currentItem?.path ? (
            <Stack sx={{ pt: 2 }}>
              <Typography variant="h6">where it happened</Typography>
              <OpenablePath
                absolutePath={currentItem.path}
                {...positionOf(currentItem)}
              />
            </Stack>
          ) : null}
          <Tabs
            value={currentTab?.tabName ?? "json"}
            onChange={(_, value) => setSelectedTabName(value)}
            sx={{ mb: 2 }}
          >
            <Tab
              label={<TabLabel label="trace event" count={null} />}
              value="json"
            />
            {currentTabs.map(({ tabName }) => (
              <Tab
                key={tabName}
                label={<TabLabel label={tabName} count={null} />}
                value={tabName}
              />
            ))}
          </Tabs>

          {currentTab ? (
            <DisplayRecursiveType
              key={currentTab.content}
              id={currentTab.content}
            />
          ) : (
            <Code lang="json" value={JSON.stringify(currentItem, null, 2)} />
          )}
        </Box>
      ) : null}
    </Stack>
  );
};

/** the position is missing for code that's too quick to be in the trace */
const positionOf = ({ startLine, startChar }: Located<unknown>) =>
  startLine !== undefined && startChar !== undefined
    ? { line: startLine, character: startChar }
    : {};

type LimitListItemProps = {
  inlineBarGraph: ReactNode;
  onClick: () => void;
  selected: boolean;
};

const TypelessLimitListItem = ({
  location: { path, startLine },
  inlineBarGraph,
  onClick,
  selected,
}: LimitListItemProps & { location: Located<unknown> }) => (
  <ListItemButton onClick={onClick} selected={selected}>
    <ListItemText>
      {path ? (
        <Typography sx={{ wordBreak: "break-all" }}>
          {path.split(/[\\/]/).at(-1)}
          {startLine === undefined ? "" : `, line ${startLine}`}
        </Typography>
      ) : (
        <Typography color="textSecondary">
          TypeScript doesn't say where this happened
        </Typography>
      )}
      {inlineBarGraph}
    </ListItemText>
  </ListItemButton>
);

const LimitListItem = ({
  typeId,
  inlineBarGraph,
  onClick,
  selected,
}: LimitListItemProps & {
  typeId: TypeId;
}) => {
  const { data: resolvedType, isLoading } = useGetResolvedTypeById(typeId);

  if (isLoading) {
    return (
      <ListItemText>
        <CenterLoader />
      </ListItemText>
    );
  }

  if (!resolvedType) {
    return (
      <ListItemText>
        <Typography color="error">
          type {typeId} not found in type registry
        </Typography>
      </ListItemText>
    );
  }

  return (
    <ListItemButton onClick={onClick} selected={selected}>
      <ListItemText>
        <TypeSummary
          typeId={resolvedType.id}
          flags={resolvedType.flags}
          name={getHumanReadableName(resolvedType)}
          showFlags
          suppressActions
        />
        <Stack
          sx={{
            gap: 0.5,
          }}
        >
          <MaybePathCaption maybePath={extractPath(resolvedType)} />
          {inlineBarGraph}
        </Stack>
      </ListItemText>
    </ListItemButton>
  );
};
