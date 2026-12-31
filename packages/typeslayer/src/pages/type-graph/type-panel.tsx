import Close from "@mui/icons-material/Close";
import FilterCenterFocus from "@mui/icons-material/FilterCenterFocus";
import OpenInNew from "@mui/icons-material/OpenInNew";
import {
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
import { useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { DisplayRecursiveType } from "../../components/display-recursive-type";
import { PageButton } from "../../components/page";
import { SidePane } from "../../components/side-pane";
import {
  TypeFacts,
  TypeTitle,
  useTypeName,
} from "../../components/type-header";
import { TypeTarget } from "../../components/type-list";
import { MadeOf, UsedBy } from "../../components/type-relations";

/** The type that's selected. Its left edge can be dragged. */
export const TypePanel = ({
  typeId,
  onCenter,
}: {
  typeId: TypeId;
  onCenter: () => void;
}) => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"relations" | "definition">("relations");
  const { type, name } = useTypeName(typeId);

  return (
    <SidePane
      id="type-graph"
      label="the selected type"
      defaultWidth={420}
      minRest={500}
      backgroundColor={metal[1]}
    >
      <Stack sx={{ height: "100%", overflowY: "auto", gap: 2, px: 2.5, py: 2 }}>
        <Stack direction="row" sx={{ gap: 1, alignItems: "flex-start" }}>
          <TypeTitle name={name} />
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
    </SidePane>
  );
};
