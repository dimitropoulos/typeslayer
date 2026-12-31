import { Graph } from "@cosmos.gl/graph";
import { type TypeId, typeRelationOrder } from "@typeslayer/validate";
import {
  type GraphLink,
  graphLinkIndex,
  type LinkKind,
} from "../../types/type-graph";

/** All of them are different in brightness or hue, and none is too dark for the background */
const colors = [
  "#ff3b30", // red
  "#33e63a", // green
  "#4d7dff", // blue
  "#ffee2e", // yellow
  "#ff3df2", // magenta
  "#1ff0ff", // cyan
  "#ff9326", // orange
  "#a366ff", // violet
  "#26ffa0", // spring green
  "#ff9e9e", // light red
  "#a6ff2e", // chartreuse
  "#59b3ff", // azure
  "#a8a8a8", // gray
  "#b8b83a", // olive
  "#26b5b5", // teal
  "#ffc83d", // amber
  "#d65cff", // purple
  "#8cffe0", // aquamarine
  "#ff6b3d", // vermilion
  "#99e6ff", // sky
];

export const kindColors = Object.fromEntries(
  typeRelationOrder.map((kind, index) => [kind, colors[index]]),
) as Record<LinkKind, string>;

const toRgb = (hex: string) =>
  [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255);

const rgb = typeRelationOrder.map(kind => toRgb(kindColors[kind]));

const GRAY = [0.6, 0.6, 0.6];
const WHITE = [1, 1, 1];
const SELECTED = toRgb("#ff5a2b");

const MIN_POINT_SIZE = 2;
const MAX_POINT_SIZE = 14;

export interface Neighbor {
  id: TypeId;
  kind: LinkKind;
  /** Whether the selected type is made of it. Otherwise it's the other way round. */
  isPart: boolean;
  /** How often: the same type can be there several times, like in a tuple */
  count: number;
}

export interface GraphData {
  nodeCount: number;
  linksByType: Record<LinkKind, GraphLink[]>;
}

export interface Look {
  kinds: ReadonlySet<LinkKind>;
  /** Also the types that have no relations, at least none of these kinds */
  showsFreeTypes: boolean;
  highlighted: LinkKind | null;
  /** The type that's shown with its relations: the one that's selected, or that the mouse points at */
  focused: TypeId | null;
}

/** Everything that's drawn. The positions of the types are only on the GPU. */
export class GraphView {
  private readonly graph: Graph;
  private readonly degrees: Uint32Array;
  private pairs = new Float32Array();
  private pairKinds = new Uint8Array();
  private visible = new Uint8Array();
  private look: Look;
  private isDestroyed = false;

  constructor(
    container: HTMLDivElement,
    private readonly data: GraphData,
    look: Look,
    on: {
      select: (typeId: TypeId | null) => void;
      /** Something is somewhere else on the screen now */
      move: () => void;
    },
  ) {
    const { nodeCount } = data;
    this.look = look;
    this.degrees = new Uint32Array(nodeCount);
    for (const links of Object.values(data.linksByType)) {
      for (const link of links) {
        this.degrees[link[graphLinkIndex.sourceId]]++;
        this.degrees[link[graphLinkIndex.targetId]]++;
      }
    }

    this.graph = new Graph(container, {
      renderLinks: true,
      // cosmos v3 defaults to 4096, but the seed positions below are centered on the v2 space
      spaceSize: 8192,
      // snap to updates instead of animating: position transitions would pause the simulation
      transitionDuration: 0,
      linkDefaultWidth: 1,
      pointDefaultSize: 3,
      scalePointsOnZoom: true,
      linkWidthScale: 0.55,
      scaleLinksOnZoom: true,
      // it's multiplied with the alpha of the colors
      linkOpacity: 1,
      renderHoveredPointRing: true,
      hoveredPointRingColor: "#ffb04a",
      backgroundColor: "#00000000",
      onPointClick: index =>
        on.select(index === this.look.focused ? null : index),
      onBackgroundClick: () => on.select(null),
      onSimulationTick: on.move,
      onZoom: on.move,
    });

    // seed positions near the settled center that was observed, to reduce the drift at the start
    const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
    const CENTER = 4150;
    const RADIUS = 1300;
    const positions = new Float32Array(nodeCount * 2);
    for (let i = 0; i < nodeCount; i++) {
      const angle = (i + 1) * GOLDEN_ANGLE;
      const radius = Math.sqrt((i + 1) / nodeCount) * RADIUS;
      positions[i * 2] = CENTER + Math.cos(angle) * radius;
      positions[i * 2 + 1] = CENTER + Math.sin(angle) * radius;
    }
    this.graph.setPointPositions(positions);
    this.updateLinks();
    this.graph.start();
    this.paint();
  }

  /** Positions can't be read before that */
  get ready(): Promise<boolean> {
    return this.graph.ready.then(() => !this.isDestroyed);
  }

  destroy() {
    this.isDestroyed = true;
    this.graph.destroy();
  }

  setLook(look: Look) {
    const { kinds, showsFreeTypes } = this.look;
    this.look = look;
    if (kinds !== look.kinds || showsFreeTypes !== look.showsFreeTypes) {
      this.updateLinks();
    }
    this.paint();
  }

  setPaused(isPaused: boolean) {
    if (isPaused) {
      this.graph.pause();
    } else {
      this.graph.unpause();
    }
  }

  zoomBy(factor: number) {
    this.graph.setZoomLevel(this.graph.getZoomLevel() * factor, 200);
  }

  showAll() {
    if (this.look.showsFreeTypes) {
      this.graph.fitView();
      return;
    }
    const indices: number[] = [];
    this.visible.forEach((isVisible, index) => {
      if (isVisible) {
        indices.push(index);
      }
    });
    this.graph.fitViewByPointIndices(indices);
  }

  center(typeId: TypeId) {
    this.graph.zoomToPointByIndex(typeId, 300);
  }

  has(typeId: TypeId) {
    return typeId > 0 && typeId < this.data.nodeCount;
  }

  /** What's shown now, and not what there is */
  count() {
    return {
      types: this.visible.reduce((sum, isVisible) => sum + isVisible, 0),
      relations: this.pairKinds.length,
    };
  }

  /** The types with the most relations, of every kind */
  hubs(limit: number): { id: TypeId; count: number }[] {
    return Array.from(this.degrees, (count, id) => ({ id, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);
  }

  neighborsOf(typeId: TypeId, kinds: ReadonlySet<LinkKind>): Neighbor[] {
    const neighbors = new Map<string, Neighbor>();
    for (const kind of kinds) {
      for (const [part, whole] of this.data.linksByType[kind] ?? []) {
        if ((part !== typeId && whole !== typeId) || part === whole) {
          continue;
        }
        const isPart = whole === typeId;
        const id = isPart ? part : whole;
        const key = `${id} ${kind} ${isPart}`;
        const neighbor = neighbors.get(key);
        if (neighbor) {
          neighbor.count++;
        } else {
          neighbors.set(key, { id, kind, isPart, count: 1 });
        }
      }
    }
    return [...neighbors.values()].sort(
      (a, b) =>
        Number(b.isPart) - Number(a.isPart) ||
        this.degrees[b.id] - this.degrees[a.id],
    );
  }

  /** From now on, `positions` has where these are */
  track(typeIds: TypeId[]) {
    this.graph.trackPointPositionsByIndices(typeIds);
  }

  positions(): Map<TypeId, { x: number; y: number; radius: number }> {
    const positions = new Map<
      TypeId,
      { x: number; y: number; radius: number }
    >();
    // waiting for the GPU would slow down the simulation
    const tracked = this.graph.getTrackedPointPositionsMap({
      nonBlocking: true,
    });
    for (const [id, position] of tracked) {
      if (this.visible[id] || id === this.look.focused) {
        const [x, y] = this.graph.spaceToScreenPosition(position);
        const radius = this.graph.spaceToScreenRadius(this.sizeOf(id) / 2);
        positions.set(id, { x, y, radius });
      }
    }
    return positions;
  }

  private sizeOf(id: TypeId) {
    return Math.min(
      MAX_POINT_SIZE,
      MIN_POINT_SIZE + Math.sqrt(this.degrees[id]) * 0.12,
    );
  }

  private updateLinks() {
    const { linksByType, nodeCount } = this.data;
    const { kinds, showsFreeTypes } = this.look;
    const shown = typeRelationOrder.map((kind, index) => ({
      index,
      links: kinds.has(kind) ? (linksByType[kind] ?? []) : [],
    }));
    const count = shown.reduce((sum, { links }) => sum + links.length, 0);
    this.pairs = new Float32Array(count * 2);
    this.pairKinds = new Uint8Array(count);
    this.visible = new Uint8Array(nodeCount).fill(showsFreeTypes ? 1 : 0);
    let at = 0;
    for (const { index, links } of shown) {
      for (const link of links) {
        const source = link[graphLinkIndex.sourceId];
        const target = link[graphLinkIndex.targetId];
        this.pairs[at * 2] = source;
        this.pairs[at * 2 + 1] = target;
        this.pairKinds[at] = index;
        this.visible[source] = 1;
        this.visible[target] = 1;
        at++;
      }
    }
    this.graph.setLinks(this.pairs);
  }

  private paint() {
    const { nodeCount } = this.data;
    const { focused, highlighted } = this.look;
    const { pairs, pairKinds, visible } = this;
    const highlightedIndex =
      highlighted === null ? -1 : typeRelationOrder.indexOf(highlighted);

    const pointColors = new Float32Array(nodeCount * 4);
    const pointSizes = new Float32Array(nodeCount);
    const setPoint = (id: TypeId, [r, g, b]: number[], alpha: number) => {
      pointColors[id * 4] = r;
      pointColors[id * 4 + 1] = g;
      pointColors[id * 4 + 2] = b;
      pointColors[id * 4 + 3] = visible[id] ? alpha : 0;
    };
    // everything else fades if there's something to look at
    const isFading = focused !== null || highlighted !== null;
    for (let id = 0; id < nodeCount; id++) {
      setPoint(id, GRAY, isFading ? 0.3 : 1);
      pointSizes[id] = visible[id] ? this.sizeOf(id) : 0;
    }

    const linkColors = new Float32Array(pairKinds.length * 4);
    const linkWidths = new Float32Array(pairKinds.length).fill(1);
    const lastKindOf = new Map<TypeId, number>();
    for (let link = 0; link < pairKinds.length; link++) {
      const kind = pairKinds[link];
      const source = pairs[link * 2];
      const target = pairs[link * 2 + 1];
      let [r, g, b] = rgb[kind];
      let alpha = 0.8;

      if (highlighted !== null) {
        alpha = kind === highlightedIndex ? 1 : 0.03;
        if (kind === highlightedIndex) {
          setPoint(source, rgb[kind], 1);
          setPoint(target, rgb[kind], 1);
        }
      } else if (focused !== null) {
        const isIncident = source === focused || target === focused;
        alpha = isIncident ? 1 : 0.035;
        if (isIncident) {
          linkWidths[link] = 4;
          const other = source === focused ? target : source;
          const before = lastKindOf.get(other);
          // white if there are several kinds of relations
          setPoint(
            other,
            before === undefined || before === kind ? rgb[kind] : WHITE,
            1,
          );
          pointSizes[other] = Math.max(4, pointSizes[other]);
          lastKindOf.set(other, before === undefined ? kind : -1);
        } else {
          [r, g, b] = GRAY;
        }
      }
      linkColors[link * 4] = r;
      linkColors[link * 4 + 1] = g;
      linkColors[link * 4 + 2] = b;
      linkColors[link * 4 + 3] = alpha;
    }

    if (focused !== null && this.has(focused)) {
      // also if none of its relations are shown
      pointColors.set([...SELECTED.slice(0, 3), 1], focused * 4);
      pointSizes[focused] = Math.max(8, this.sizeOf(focused));
    }

    this.graph.setPointColors(pointColors);
    this.graph.setPointSizes(pointSizes);
    this.graph.setLinkColors(linkColors);
    this.graph.setLinkWidths(linkWidths);
    this.graph.render();
  }
}
