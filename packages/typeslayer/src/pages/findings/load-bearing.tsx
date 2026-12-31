import ChevronRight from "@mui/icons-material/ChevronRight";
import { Box, Button, IconButton, Stack, Typography } from "@mui/material";
import { Bar, codeStyles } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import { useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { PageLink } from "../../components/page";
import {
  type Branch,
  useLoadBearingTypes,
  useTypeDescriptions,
  useWhatHangsOn,
} from "../../hooks/tauri-hooks";
import { Ranking } from "./ranking";

/** How many to show at first, and how many more each time */
const STEP = 50;

const sizeOf = ({ own, hanging }: Branch) => own + hanging;

const BranchRow = ({
  branch,
  name,
  max,
  depth,
}: {
  branch: Branch;
  name: string | undefined;
  max: number;
  depth: number;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const canOpen = branch.branches.length > 0;
  const size = sizeOf(branch);
  const versions =
    branch.own > 1 ? `${branch.own.toLocaleString()} versions` : undefined;
  return (
    <Box
      component="li"
      role="treeitem"
      aria-expanded={canOpen ? isOpen : undefined}
    >
      <Stack
        direction="row"
        sx={{
          height: 30,
          pl: depth * 1.75,
          pr: 1,
          gap: 1,
          alignItems: "center",
          borderBottom: 1,
          borderColor: "divider",
          "&:hover": { backgroundColor: "action.hover" },
        }}
      >
        <IconButton
          size="small"
          onClick={() => setIsOpen(!isOpen)}
          disabled={!canOpen}
          aria-label={isOpen ? "close" : "open"}
          sx={{ p: 0.25, visibility: canOpen ? "visible" : "hidden" }}
        >
          <ChevronRight
            sx={{
              fontSize: 18,
              transform: isOpen ? "rotate(90deg)" : undefined,
            }}
          />
        </IconButton>
        <PageLink
          to="/search/$typeId"
          params={{ typeId: String(branch.id) }}
          title={[name, versions, branch.path].filter(Boolean).join("\n")}
          underline="hover"
          sx={{
            flexGrow: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            ...codeStyles,
            fontSize: "0.82rem",
            color: "secondary.main",
          }}
        >
          {name ?? "…"}
        </PageLink>
        <Box
          sx={{
            minWidth: 48,
            textAlign: "right",
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {size.toLocaleString()}
        </Box>
        <Box sx={{ width: 48, flexShrink: 0 }}>
          <Bar share={size / max} />
        </Box>
      </Stack>
      {isOpen && <Branches parent={branch} max={max} depth={depth + 1} />}
    </Box>
  );
};

const Branches = ({
  parent: { branches, others },
  max,
  depth,
}: {
  parent: Branch;
  max: number;
  depth: number;
}) => {
  const [limit, setLimit] = useState(STEP);
  const shown = branches.slice(0, limit);
  const { data: names } = useTypeDescriptions(shown.map(({ id }) => id));
  const left = branches.length - shown.length;
  return (
    <Box
      component="ul"
      role={depth === 0 ? "tree" : "group"}
      aria-label={depth === 0 ? "what hangs on it" : undefined}
      sx={{ m: 0, p: 0, listStyle: "none" }}
    >
      {shown.map(branch => (
        <BranchRow
          key={branch.id}
          branch={branch}
          name={names?.[branch.id]}
          max={max}
          depth={depth}
        />
      ))}
      {left > 0 && (
        <li role="none">
          <Button size="small" onClick={() => setLimit(limit + STEP)}>
            show {Math.min(left, STEP).toLocaleString()} more of{" "}
            {left.toLocaleString()}
          </Button>
        </li>
      )}
      {left === 0 && others.branches > 0 && (
        <Typography
          component="li"
          role="none"
          variant="body2"
          color="textSecondary"
          sx={{ py: 0.75, pl: depth * 1.75 + 4 }}
        >
          and {others.types.toLocaleString()} more{" "}
          {others.types === 1 ? "type" : "types"}
        </Typography>
      )}
    </Box>
  );
};

/** Everything that's built with a type. Every one is in there once, so the numbers add up. */
export const WhatHangsOn = ({ typeId }: { typeId: TypeId }) => {
  const { data: tree, isLoading } = useWhatHangsOn(typeId);
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!tree || tree.hanging === 0) {
    return (
      <Typography color="textSecondary">
        no other type is built with it.
      </Typography>
    );
  }
  return (
    <Stack sx={{ gap: 1 }}>
      <Typography variant="body2" color="textSecondary">
        every type is in here once: below the one that it needs to get here.
        {tree.own > 1 &&
          ` the ${tree.own.toLocaleString()} versions of this type count as one.`}
      </Typography>
      <Branches
        parent={tree}
        max={Math.max(1, ...tree.branches.map(sizeOf))}
        depth={0}
      />
    </Stack>
  );
};

/** The types that everything else is built with */
export const LoadBearing = () => {
  const { data, isLoading } = useLoadBearingTypes();
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!data || data.types.length === 0) {
    return <NoData />;
  }
  return (
    <Ranking
      title="Load-Bearing Types"
      description="the types that the most others are built with, directly or through other types. a small type can be the reason for thousands of others that way, and a change to it is a change to all of them."
      unit="others that hang on it"
      total={data.count}
      items={data.types.map(({ id, hanging, path, owner }) => ({
        id,
        owner: owner ?? undefined,
        value: hanging,
        path: path ?? undefined,
      }))}
      getList={({ id }) => ({
        title: "what hangs on it",
        content: <WhatHangsOn typeId={id} />,
      })}
    />
  );
};
