import { Box, Button, Stack, Typography } from "@mui/material";
import { muiTheme } from "@typeslayer/common";
import { useRef, useState } from "react";
import { DoomText } from "../doom/doom-text";
import { FASTEST, Graph, SLOWEST } from "./graph";
import { useCanvas } from "./use-canvas";

const { primary, secondary, text } = muiTheme.palette;

const drawCrosshair = (
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  isOnTarget: boolean,
) => {
  context.strokeStyle = isOnTarget ? secondary.light : text.primary;
  context.lineWidth = 2;
  context.beginPath();
  for (const [stepX, stepY] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    context.moveTo(x + stepX * 5, y + stepY * 5);
    context.lineTo(x + stepX * 14, y + stepY * 14);
  }
  context.stroke();
};

/** Three types are what makes this project slow. Click them. */
export const GraphCanvas = () => {
  const graph = useRef<Graph | null>(null);
  const [seconds, setSeconds] = useState(SLOWEST);
  const size = useRef({ width: 0, height: 0 });

  const slay = (boss = graph.current?.bosses[0]) => {
    if (graph.current && boss) {
      graph.current.slay(boss);
      setSeconds(graph.current.seconds);
    }
  };

  const restart = () => {
    graph.current = new Graph(size.current.width, size.current.height);
    setSeconds(SLOWEST);
  };

  const canvas = useCanvas({
    isSharp: true,
    onResize: (width, height) => {
      size.current = { width, height };
      // a phone changes the height while scrolling, and that's no reason to begin again
      if (graph.current && Math.abs(graph.current.width - width) < 80) {
        graph.current.width = width;
        graph.current.height = height;
      } else {
        restart();
      }
    },
    onPress: ({ x, y }) => {
      const boss = graph.current?.bossAt(x, y);
      if (boss) {
        slay(boss);
      }
    },
    draw: ({ context, width, height, elapsed }, pointer) => {
      const current = graph.current;
      if (!current) {
        return;
      }
      for (let step = 0; step < Math.round(elapsed / (1000 / 60)); step++) {
        current.step();
      }
      context.clearRect(0, 0, width, height);

      const target = pointer && current.bossAt(pointer.x, pointer.y);
      for (const { from, to } of current.links) {
        context.strokeStyle = to.name
          ? `${primary.main}${to === target ? "cc" : "66"}`
          : `${text.disabled}55`;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(from.x, from.y);
        context.lineTo(to.x, to.y);
        context.stroke();
      }
      const now = performance.now();
      context.textAlign = "center";
      context.font = "600 13px monospace";
      for (const node of current.nodes) {
        if (node.isGone) {
          continue;
        }
        if (node.name) {
          const pulse = 1 + Math.sin(now / 260 + node.cost) * 0.09;
          const radius = Math.round(node.radius * pulse);
          context.fillStyle = `${primary.main}40`;
          context.fillRect(
            Math.round(node.x - radius - 5),
            Math.round(node.y - radius - 5),
            radius * 2 + 10,
            radius * 2 + 10,
          );
          context.fillStyle = node === target ? secondary.light : primary.light;
          context.fillRect(
            Math.round(node.x - radius),
            Math.round(node.y - radius),
            radius * 2,
            radius * 2,
          );
          context.fillStyle = text.primary;
          context.strokeStyle = "black";
          context.lineWidth = 4;
          const y = node.y + node.radius + 24;
          context.strokeText(node.name, node.x, y);
          context.fillText(node.name, node.x, y);
        } else {
          context.fillStyle = text.secondary;
          const side = Math.round(node.radius * 1.6);
          context.fillRect(
            Math.round(node.x - side / 2),
            Math.round(node.y - side / 2),
            side,
            side,
          );
        }
      }
      for (const { x, y, life, size } of current.particles) {
        context.fillStyle =
          life > 0.7
            ? secondary.light
            : life > 0.35
              ? primary.light
              : primary.dark;
        context.fillRect(Math.round(x), Math.round(y), size, size);
      }
      if (pointer) {
        drawCrosshair(context, pointer.x, pointer.y, Boolean(target));
      }
    },
  });

  const isDone = seconds === FASTEST;

  return (
    <Box
      sx={{
        border: 1,
        borderColor: "divider",
        background: "#00000090",
      }}
    >
      <Box
        component="canvas"
        ref={canvas}
        aria-hidden
        sx={{
          display: "block",
          width: "100%",
          height: { xs: 380, md: 500 },
          cursor: { md: "none" },
          // so that a finger can still scroll the page
          touchAction: "pan-y",
          imageRendering: "auto",
        }}
      />
      <Stack
        direction="row"
        sx={{
          borderTop: 1,
          borderColor: "divider",
          background: t => t.palette.background.paper,
          p: 2,
          gap: 2,
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Box aria-live="polite">
          <Typography variant="caption" color="textSecondary">
            type checking takes
          </Typography>
          <Box>
            <DoomText font="status-red" pixel={2}>
              {`${seconds} seconds`}
            </DoomText>
          </Box>
        </Box>
        {isDone ? (
          <Button variant="outlined" onClick={restart}>
            Bring them back
          </Button>
        ) : (
          <Button onClick={() => slay()}>Slay the largest one</Button>
        )}
      </Stack>
    </Box>
  );
};
