import Add from "@mui/icons-material/Add";
import FilterCenterFocus from "@mui/icons-material/FilterCenterFocus";
import Pause from "@mui/icons-material/Pause";
import PlayArrow from "@mui/icons-material/PlayArrow";
import Remove from "@mui/icons-material/Remove";
import ZoomOutMap from "@mui/icons-material/ZoomOutMap";
import { Box, IconButton, Stack, Typography } from "@mui/material";
import { useNavigate, useParams } from "@tanstack/react-router";
import { metal } from "@typeslayer/common";
import type { TypeId } from "@typeslayer/validate";
import { useEffect, useMemo, useRef, useState } from "react";
import { CenterLoader } from "../../components/center-loader";
import { NoData } from "../../components/no-data";
import { Page } from "../../components/page";
import {
  type NodesAndLinks,
  useTypeDescriptions,
  useTypeGraphNodesAndLinks,
} from "../../hooks/tauri-hooks";
import { type LinkKind, relationWords } from "../../types/type-graph";
import { GraphView, type Look } from "./graph-view";
import { type GraphLabel, Labels } from "./labels";
import { allKinds, Legend } from "./legend";
import { TypePanel } from "./type-panel";

const HUBS = 12;
const MAX_NEIGHBOR_LABELS = 14;

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, button, a, [role=dialog]") !== null;

/** Hold the space bar to stop it for a moment, or to let it move for a moment */
const useSpaceBar = (toggle: () => void) => {
  const toggleRef = useRef(toggle);
  useEffect(() => {
    toggleRef.current = toggle;
  });
  useEffect(() => {
    let isHeld = false;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || (!isHeld && isTyping(event.target))) {
        return;
      }
      event.preventDefault();
      if (!isHeld) {
        isHeld = true;
        toggleRef.current();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space" && isHeld) {
        event.preventDefault();
        isHeld = false;
        toggleRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);
};

const describeNeighbor = (kind: LinkKind, isPart: boolean) => {
  if (kind === "instantiatedType") {
    return isPart ? "it's an instance of this" : "an instance of it";
  }
  const { madeOf } = relationWords[kind];
  return isPart ? `its ${madeOf}` : `has it as ${madeOf}`;
};

const Loaded = ({ typeGraph }: { typeGraph: NodesAndLinks }) => {
  const navigate = useNavigate();
  const { typeId } = useParams({ strict: false });
  const container = useRef<HTMLDivElement>(null);
  const onMove = useRef(() => {});
  const [view, setView] = useState<GraphView | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [kinds, setKinds] = useState(allKinds);
  const [showsFreeTypes, setShowsFreeTypes] = useState(true);
  const [highlighted, setHighlighted] = useState<LinkKind | null>(null);

  const parsed = typeId === undefined ? Number.NaN : Number(typeId);
  const selected: TypeId | null =
    Number.isInteger(parsed) && parsed > 0 && parsed < typeGraph.nodeCount
      ? parsed
      : null;

  const [pointedAt, setPointedAt] = useState<TypeId | null>(null);
  const focused = pointedAt ?? selected;

  const look = useMemo<Look>(
    () => ({ kinds, showsFreeTypes, highlighted, focused }),
    [kinds, showsFreeTypes, highlighted, focused],
  );
  const firstLook = useRef(look);
  useEffect(() => {
    firstLook.current = look;
  }, [look]);

  useEffect(() => {
    if (!container.current) {
      return;
    }
    const view = new GraphView(
      container.current,
      typeGraph,
      firstLook.current,
      {
        select: typeId =>
          typeId === null
            ? navigate({ to: "/type-graph" })
            : navigate({
                to: "/type-graph/$typeId",
                params: { typeId: String(typeId) },
              }),
        move: () => onMove.current(),
      },
    );
    view.ready.then(
      isReady => {
        if (isReady) {
          setView(view);
          setIsPaused(false);
        }
      },
      error => console.error("unable to draw the type graph", error),
    );
    return () => {
      setView(null);
      view.destroy();
    };
  }, [typeGraph, navigate]);

  const [count, setCount] = useState({
    types: typeGraph.nodeCount,
    relations: 0,
  });
  useEffect(() => {
    if (view) {
      view.setLook(look);
      setCount(view.count());
      onMove.current();
    }
  }, [view, look]);

  useEffect(() => {
    if (selected !== null) {
      view?.center(selected);
    }
  }, [view, selected]);

  const togglePaused = () => {
    view?.setPaused(!isPaused);
    setIsPaused(!isPaused);
  };
  useSpaceBar(togglePaused);

  const hubs = useMemo(() => view?.hubs(HUBS) ?? [], [view]);

  const labeled = useMemo<Omit<GraphLabel, "name">[]>(() => {
    if (!view) {
      return [];
    }
    if (focused === null) {
      return hubs;
    }
    // a type can have several relations with the same one
    const details = new Map<TypeId, string[]>();
    for (const { id, kind, isPart, count } of view.neighborsOf(
      focused,
      kinds,
    )) {
      const detail = `${describeNeighbor(kind, isPart)}${count > 1 ? ` × ${count.toLocaleString()}` : ""}`;
      const others = details.get(id);
      if (others) {
        others.push(detail);
      } else if (details.size < MAX_NEIGHBOR_LABELS) {
        details.set(id, [detail]);
      }
    }
    details.delete(focused);
    return [
      { id: focused, isSelected: true },
      ...Array.from(details, ([id, texts]) => ({
        id,
        detail: texts.join(", "),
      })),
    ];
  }, [view, focused, hubs, kinds]);
  const { data: names } = useTypeDescriptions(labeled.map(({ id }) => id));
  const labels = useMemo(
    () => labeled.map(label => ({ ...label, name: names?.[label.id] ?? "…" })),
    [labeled, names],
  );

  const tools = [
    {
      title: `${isPaused ? "resume" : "pause"} (or hold the space bar)`,
      icon: isPaused ? <PlayArrow /> : <Pause />,
      onClick: togglePaused,
    },
    { title: "zoom in", icon: <Add />, onClick: () => view?.zoomBy(1.5) },
    { title: "zoom out", icon: <Remove />, onClick: () => view?.zoomBy(2 / 3) },
    {
      title: "fit all types in view",
      icon: <ZoomOutMap />,
      onClick: () => view?.showAll(),
    },
    {
      title: "focus the selected type",
      icon: <FilterCenterFocus />,
      isDisabled: selected === null,
      onClick: () => selected !== null && view?.center(selected),
    },
  ];

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <Legend
        count={count}
        linksByType={typeGraph.linksByType}
        isLimited={typeGraph.isLimited}
        kinds={kinds}
        setKinds={setKinds}
        onHighlight={setHighlighted}
        showsFreeTypes={showsFreeTypes}
        setShowsFreeTypes={setShowsFreeTypes}
        hubs={hubs}
        onPointAt={setPointedAt}
        selectedTypeId={typeId}
      />
      <Box sx={{ position: "relative", flex: "1 1 0", minWidth: 0 }}>
        <Box ref={container} sx={{ position: "absolute", inset: 0 }} />
        <Labels view={view} labels={labels} onMoveRef={onMove} />
        <Stack
          direction="row"
          role="toolbar"
          aria-label="the graph"
          sx={{
            position: "absolute",
            top: 12,
            left: 12,
            backgroundColor: metal[2],
            border: 1,
            borderColor: metal[4],
          }}
        >
          {tools.map(({ title, icon, isDisabled = false, onClick }) => (
            <IconButton
              key={title}
              title={title}
              aria-label={title}
              disabled={isDisabled}
              onClick={onClick}
            >
              {icon}
            </IconButton>
          ))}
        </Stack>
        {typeId !== undefined && selected === null && (
          <Typography
            role="status"
            sx={{
              position: "absolute",
              top: 20,
              left: 240,
              color: "warning.main",
            }}
          >
            there's no type with the id {typeId} in this graph
          </Typography>
        )}
      </Box>
      {selected !== null && (
        <TypePanel
          key={selected}
          typeId={selected}
          onCenter={() => view?.center(selected)}
        />
      )}
    </Stack>
  );
};

export const TypeGraph = () => {
  const { data: typeGraph, isLoading } = useTypeGraphNodesAndLinks();
  if (isLoading) {
    return <CenterLoader />;
  }
  if (!typeGraph || typeGraph.nodeCount === 0) {
    return (
      <Page>
        <NoData />
      </Page>
    );
  }
  return <Loaded typeGraph={typeGraph} />;
};
