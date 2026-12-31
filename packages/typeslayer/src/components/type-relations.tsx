import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from "@mui/material";
import { InlineCode } from "@typeslayer/common";
import {
  type ResolvedType,
  type TypeId,
  typeRelationInfo,
} from "@typeslayer/validate";
import { useMemo } from "react";
import {
  useGetLinksToTypeId,
  useGetResolvedTypeById,
  useGetTracesRelatedToTypeId,
} from "../hooks/tauri-hooks";
import { type LinkKind, relationWords } from "../types/type-graph";
import { CenterLoader } from "./center-loader";
import { Code } from "./code";
import { PageLink } from "./page";
import { TypeList, type TypeListEntry } from "./type-list";
import { getHumanReadableName, TypeSummary } from "./type-summary";

/** Longer ones scroll on their own, so that you can still get to the next one */
const MAX_LIST_HEIGHT = 460;

const LastDitchEffort = ({ typeId }: { typeId: number }) => {
  const { data: events, isLoading } = useGetTracesRelatedToTypeId({ typeId });

  if (isLoading) {
    return <CenterLoader />;
  }

  if (!events || events.length === 0) {
    return (
      <Stack sx={{ gap: 1 }}>
        <Typography color="textSecondary">
          no other types reference <InlineCode>{typeId}</InlineCode>
        </Typography>
        <Typography color="textSecondary" variant="body2">
          that means that there are no other types that have relations pointing
          to this type. this type may still have types it points to. TypeSlayer
          also went ahead and searched all trace events for references to this
          type and didn't find anything. it's pretty common - basically this is
          a type that was either a top level export or was never used by
          anything else in your program (or both).
        </Typography>
      </Stack>
    );
  }

  return (
    <Stack sx={{ gap: 1 }}>
      <Typography color="textSecondary">
        no types found with relations to <InlineCode>{typeId}</InlineCode>.
      </Typography>
      <Typography color="textSecondary">
        so what do you do next? it's tough. the last thing we can do is perform
        a search of all traces that contain this type id:
      </Typography>
      <Code sx={{ my: 1 }} value={JSON.stringify(events, null, 2)} />
      <Typography color="textSecondary">
        what you should do next is take the timestamp (the{" "}
        <InlineCode>ts</InlineCode> field) of any of the events returned above,
        and look at that time in{" "}
        <PageLink
          to="/perfetto"
          search={{ start: events[0].ts - 500, end: events[0].ts + 500 }}
        >
          Perfetto
        </PageLink>
        .
      </Typography>
      <Typography color="textSecondary">
        there, you'll see what other sorts of things TypeScript was doing at
        that time (and what file it was checking).
      </Typography>
    </Stack>
  );
};

const RelationGroup = ({
  title,
  hint,
  entries,
}: {
  title: string;
  hint?: string;
  entries: TypeListEntry[];
}) => (
  <Stack sx={{ gap: 0.5 }}>
    <Stack
      direction="row"
      title={hint}
      sx={{ gap: 1, alignItems: "baseline", px: 1 }}
    >
      <Typography sx={{ fontWeight: 600 }}>{title}</Typography>
      <Typography color="textSecondary">
        {entries.length.toLocaleString()}
      </Typography>
    </Stack>
    <TypeList entries={entries} maxHeight={MAX_LIST_HEIGHT} />
  </Stack>
);

/** Every type that this one is a part of, by the kind of relation */
export const UsedBy = ({ typeId }: { typeId: TypeId }) => {
  const { data: links, isLoading } = useGetLinksToTypeId(typeId);
  const groups = useMemo(
    () =>
      links?.map(([kind, types]) => ({
        kind,
        entries: types.map(([id]) => ({ id })),
      })),
    [links],
  );

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!groups) {
    return null;
  }
  if (groups.length === 0) {
    return <LastDitchEffort typeId={typeId} />;
  }
  return (
    <Stack sx={{ gap: 2.5 }}>
      {groups.map(({ kind, entries }) => (
        <RelationGroup
          key={kind}
          title={relationWords[kind].usedBy.replaceAll("`", "")}
          hint={`${typeRelationInfo[kind].target.title} (${kind})`}
          entries={entries}
        />
      ))}
    </Stack>
  );
};

export const madeOf = (type: ResolvedType) =>
  (Object.keys(relationWords) as LinkKind[]).flatMap(kind => {
    const value = type[kind as keyof ResolvedType];
    const ids = (Array.isArray(value) ? value : [value]).filter(
      (id): id is TypeId => typeof id === "number" && id !== type.id && id > 0,
    );
    return ids.length > 0 ? [{ kind, ids }] : [];
  });

/** Every type that this one points to. The same one is listed as often as it's in there. */
export const MadeOf = ({ typeId }: { typeId: TypeId }) => {
  const { data: type } = useGetResolvedTypeById(typeId);
  const groups = useMemo(() => (type ? madeOf(type) : []), [type]);

  if (!type) {
    return null;
  }
  if (groups.length === 0) {
    return (
      <Typography color="textSecondary">it doesn't point to others</Typography>
    );
  }
  return (
    <Stack sx={{ gap: 2.5 }}>
      {groups.map(({ kind, ids }) => (
        <RelationGroup
          key={kind}
          title={relationWords[kind].madeOf}
          hint={`${typeRelationInfo[kind].source.title} (${kind})`}
          entries={ids.map(id => ({ id }))}
        />
      ))}
    </Stack>
  );
};

export const TypeRelationsDialog = ({
  typeId,
  onClose,
}: {
  typeId: number;
  onClose: () => void;
}) => {
  const { data: resolvedType } = useGetResolvedTypeById(typeId);

  if (!resolvedType) {
    return null;
  }

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
        type relations to{" "}
        <TypeSummary
          typeId={resolvedType.id}
          name={getHumanReadableName(resolvedType)}
          flags={resolvedType.flags}
          showFlags={false}
          suppressActions
        />
      </DialogTitle>
      <DialogContent>
        <Stack sx={{ gap: 3 }}>
          <Typography variant="h5">used by</Typography>
          <UsedBy typeId={resolvedType.id} />
          <Typography variant="h5">made of</Typography>
          <MadeOf typeId={resolvedType.id} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>close</Button>
      </DialogActions>
    </Dialog>
  );
};
