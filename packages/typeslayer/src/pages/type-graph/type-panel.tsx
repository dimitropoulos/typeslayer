import Close from "@mui/icons-material/Close";
import FilterCenterFocus from "@mui/icons-material/FilterCenterFocus";
import OpenInNew from "@mui/icons-material/OpenInNew";
import {
  Box,
  Button,
  IconButton,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import { useNavigate } from "@tanstack/react-router";
import { metal } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import { type PointerEvent, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { DisplayRecursiveType } from "../../components/display-recursive-type";
import { PageButton } from "../../components/page";
import { TypeFacts, useTypeName } from "../../components/type-header";
import { TypeTarget } from "../../components/type-list";
import { MadeOf, UsedBy } from "../../components/type-relations";

const MIN_WIDTH = 300;

/** The type that's selected. Its left edge can be dragged. */
export const TypePanel = ({
  typeId,
  onCenter,
}: {
  typeId: TypeId;
  onCenter: () => void;
}) => {
  const navigate = useNavigate();
  const [width, setWidth] = useState(420);
  const [tab, setTab] = useState<"relations" | "definition">("relations");
  const { type, name } = useTypeName(typeId);

  const resize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      const widest = window.innerWidth * 0.7;
      const next = window.innerWidth - event.clientX;
      setWidth(Math.max(MIN_WIDTH, Math.min(widest, next)));
    }
  };

  return (
    <Box
      component="aside"
      aria-label="the selected type"
      sx={{
        position: "relative",
        flexShrink: 0,
        width,
        borderLeft: 1,
        borderColor: "divider",
        backgroundColor: metal[1],
      }}
    >
      <Box
        title="drag to resize"
        onPointerDown={event =>
          event.currentTarget.setPointerCapture(event.pointerId)
        }
        onPointerMove={resize}
        sx={{
          position: "absolute",
          inset: "0 auto 0 -4px",
          width: 8,
          zIndex: 1,
          cursor: "ew-resize",
          touchAction: "none",
          "&:hover, &:active": { backgroundColor: "primary.main" },
        }}
      />
      <Stack sx={{ height: "100%", overflowY: "auto", gap: 2, px: 2.5, py: 2 }}>
        <Stack direction="row" sx={{ gap: 1, alignItems: "flex-start" }}>
          <Typography
            variant="h3"
            component="h2"
            title={name}
            sx={{
              flexGrow: 1,
              overflowWrap: "anywhere",
              display: "-webkit-box",
              WebkitLineClamp: 3,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}
          >
            {name}
          </Typography>
          <IconButton
            title="back to all types"
            aria-label="back to all types"
            onClick={() => navigate({ to: "/type-graph" })}
          >
            <Close />
          </IconButton>
        </Stack>
        {type ? <TypeFacts type={type} /> : <CenterLoader />}
        <Stack direction="row" sx={{ gap: 1, flexWrap: "wrap" }}>
          <PageButton
            variant="outlined"
            size="small"
            startIcon={<OpenInNew />}
            to="/search/$typeId"
            params={{ typeId: String(typeId) }}
          >
            all details
          </PageButton>
          <Button
            variant="outlined"
            size="small"
            startIcon={<FilterCenterFocus />}
            title="focus the selected type"
            onClick={onCenter}
          >
            center
          </Button>
        </Stack>
        <Tabs value={tab} onChange={(_, value) => setTab(value)}>
          <Tab value="relations" label="relations" />
          <Tab value="definition" label="full definition" />
        </Tabs>
        {tab === "relations" ? (
          <TypeTarget value="/type-graph/$typeId">
            <Typography variant="h5" component="h3">
              used by
            </Typography>
            <UsedBy typeId={typeId} />
            <Typography variant="h5" component="h3">
              made of
            </Typography>
            <MadeOf typeId={typeId} />
          </TypeTarget>
        ) : (
          <DisplayRecursiveType id={typeId} />
        )}
      </Stack>
    </Box>
  );
};
