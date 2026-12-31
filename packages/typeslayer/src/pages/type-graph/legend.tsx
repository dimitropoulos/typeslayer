import Search from "@mui/icons-material/Search";
import {
  Alert,
  Box,
  Checkbox,
  FormControlLabel,
  InputBase,
  Link,
  Stack,
  Switch,
  Typography,
} from "@mui/material";
import { useNavigate } from "@tanstack/react-router";
import { codeStyles, headingStyles, metal } from "@typeslayer/common";
import {
  type TypeId,
  typeRelationInfo,
  typeRelationOrder,
} from "@typeslayer/validate";
import { type ReactNode, useMemo } from "react";
import { PageLink } from "../../components/page";
import { useTypeDescriptions } from "../../hooks/tauri-hooks";
import { type LinkKind, relationWords } from "../../types/type-graph";
import { type GraphData, kindColors } from "./graph-view";

export const allKinds: ReadonlySet<LinkKind> = new Set(typeRelationOrder);
const noKinds: ReadonlySet<LinkKind> = new Set();

const Kind = ({
  kind,
  count,
  isShown,
  onToggle,
  onHighlight,
}: {
  kind: LinkKind;
  count: number;
  isShown: boolean;
  onToggle: () => void;
  onHighlight: (kind: LinkKind | null) => void;
}) => (
  <Box
    component="label"
    title={typeRelationInfo[kind].source.title}
    onMouseEnter={() => onHighlight(isShown && count > 0 ? kind : null)}
    onMouseLeave={() => onHighlight(null)}
    sx={{
      display: "flex",
      alignItems: "center",
      gap: 1,
      px: 2,
      height: 27,
      cursor: "pointer",
      color: count === 0 ? "text.disabled" : "text.secondary",
      "&:hover": { color: "text.primary", backgroundColor: metal[3] },
    }}
  >
    <Checkbox
      size="small"
      checked={isShown}
      onChange={onToggle}
      sx={{ p: 0, "& svg": { fontSize: 17 } }}
    />
    <Box
      aria-hidden
      sx={{
        flexShrink: 0,
        width: 14,
        height: 4,
        backgroundColor: kindColors[kind],
        opacity: isShown && count > 0 ? 1 : 0.25,
      }}
    />
    <Box
      component="span"
      sx={{
        flexGrow: 1,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {relationWords[kind].madeOf}
    </Box>
    <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
      {count.toLocaleString()}
    </Box>
  </Box>
);

const Section = ({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <Box>
    <Stack
      direction="row"
      sx={{ px: 2, pb: 0.5, gap: 1.5, alignItems: "baseline" }}
    >
      <Typography variant="h6" component="h2" sx={{ mr: "auto" }}>
        {title}
      </Typography>
      {action}
    </Stack>
    {children}
  </Box>
);

const Count = ({ value, label }: { value: number; label: string }) => (
  <Box>
    <Box sx={{ ...headingStyles, fontSize: "1.5rem", fontWeight: 700 }}>
      {value.toLocaleString()}
    </Box>
    <Typography variant="body2" color="textSecondary">
      {label}
    </Typography>
  </Box>
);

/** What the colors are, what's shown, and where to start */
export const Legend = ({
  count,
  linksByType,
  isLimited,
  kinds,
  setKinds,
  onHighlight,
  showsFreeTypes,
  setShowsFreeTypes,
  hubs,
  onPointAt,
  selectedTypeId,
}: {
  count: { types: number; relations: number };
  linksByType: GraphData["linksByType"];
  isLimited: boolean;
  kinds: ReadonlySet<LinkKind>;
  setKinds: (kinds: ReadonlySet<LinkKind>) => void;
  onHighlight: (kind: LinkKind | null) => void;
  showsFreeTypes: boolean;
  setShowsFreeTypes: (showsFreeTypes: boolean) => void;
  hubs: { id: TypeId; count: number }[];
  onPointAt: (typeId: TypeId | null) => void;
  selectedTypeId: string | undefined;
}) => {
  const navigate = useNavigate();
  const { data: names } = useTypeDescriptions(hubs.map(({ id }) => id));
  const counts = useMemo(
    () =>
      typeRelationOrder
        .map(kind => ({ kind, count: linksByType[kind]?.length ?? 0 }))
        .sort((a, b) => b.count - a.count),
    [linksByType],
  );

  const toggle = (kind: LinkKind) => {
    const next = new Set(kinds);
    if (!next.delete(kind)) {
      next.add(kind);
    }
    setKinds(next);
  };

  return (
    <Stack
      sx={{
        width: 290,
        flexShrink: 0,
        height: "100%",
        overflowY: "auto",
        gap: 2.25,
        py: 2,
        borderRight: 1,
        borderColor: "divider",
        backgroundColor: `${metal[1]}B0`,
      }}
    >
      <Box sx={{ px: 2 }}>
        <Typography variant="h4" component="h1">
          Type Graph
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
          a dot is a type, and a line goes to what it's made of. click on a dot
          to see what it is.
        </Typography>
        <Stack direction="row" sx={{ gap: 3, mt: 1.5 }}>
          <Count value={count.types} label="types" />
          <Count value={count.relations} label="relations" />
        </Stack>
        {isLimited && (
          <Alert severity="warning" sx={{ mt: 1.5 }}>
            the number of nodes in the graph is being limited because apparently
            you couldn't help yourself. rewrite it in Rust or see{" "}
            <PageLink to="/settings">Settings</PageLink> to raise the limit.
          </Alert>
        )}
        <Stack
          direction="row"
          sx={{
            mt: 1.5,
            px: 1,
            gap: 1,
            height: 32,
            alignItems: "center",
            border: 1,
            borderColor: metal[4],
            backgroundColor: metal[0],
            "&:focus-within": { borderColor: "secondary.main" },
          }}
        >
          <Search fontSize="small" color="disabled" />
          <InputBase
            fullWidth
            type="number"
            value={selectedTypeId ?? ""}
            placeholder="show the type with this id"
            inputProps={{ "aria-label": "show the type with this id" }}
            onChange={({ target }) =>
              target.value === ""
                ? navigate({ to: "/type-graph" })
                : navigate({
                    to: "/type-graph/$typeId",
                    params: { typeId: target.value },
                  })
            }
            sx={{ fontSize: "0.92rem" }}
          />
        </Stack>
      </Box>

      <Section
        title="kinds of relations"
        action={
          <>
            <Link component="button" onClick={() => setKinds(allKinds)}>
              all
            </Link>
            <Link component="button" onClick={() => setKinds(noKinds)}>
              none
            </Link>
          </>
        }
      >
        <Typography
          variant="body2"
          color="textSecondary"
          sx={{ px: 2, pb: 0.75 }}
        >
          point at one to see only that
        </Typography>
        {counts.map(({ kind, count }) => (
          <Kind
            key={kind}
            kind={kind}
            count={count}
            isShown={kinds.has(kind)}
            onToggle={() => toggle(kind)}
            onHighlight={onHighlight}
          />
        ))}
        <FormControlLabel
          sx={{ px: 2, mt: 0.5, mx: 0, gap: 1 }}
          control={
            <Switch
              size="small"
              checked={showsFreeTypes}
              onChange={(_, isChecked) => setShowsFreeTypes(isChecked)}
            />
          }
          label="types without relations"
        />
      </Section>

      <Section title="types with the most relations">
        {hubs.map(({ id, count }) => (
          <PageLink
            key={id}
            to="/type-graph/$typeId"
            params={{ typeId: String(id) }}
            underline="none"
            title={names?.[id]}
            onMouseEnter={() => onPointAt(id)}
            onMouseLeave={() => onPointAt(null)}
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              px: 2,
              height: 27,
              fontWeight: 400,
              color:
                String(id) === selectedTypeId
                  ? "primary.light"
                  : "text.secondary",
              "&:hover": { color: "text.primary", backgroundColor: metal[3] },
            }}
          >
            <Box
              component="span"
              sx={{
                ...codeStyles,
                fontSize: "0.82rem",
                flexGrow: 1,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {names?.[id] ?? "…"}
            </Box>
            <Box component="span" sx={{ fontVariantNumeric: "tabular-nums" }}>
              {count.toLocaleString()}
            </Box>
          </PageLink>
        ))}
      </Section>
    </Stack>
  );
};
