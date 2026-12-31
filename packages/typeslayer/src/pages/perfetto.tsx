import Box from "@mui/material/Box";
import { useSearch } from "@tanstack/react-router";
import { TRACE_JSON_FILENAME, type TraceEvent } from "@typeslayer/validate";
import { useEffect, useRef } from "react";
import { CenterLoader } from "../components/center-loader";
import { NoData } from "../components/no-data";
import { useTraceJson } from "../hooks/tauri-hooks";

/** Where to look, in microseconds, like everything in a trace */
export interface TimeRange {
  start?: number;
  end?: number;
}

/** By itself, Perfetto only does this if there's nothing else next to the process of the compiler, and often there is */
const expandCompiler = [
  { id: "dev.perfetto.ExpandTracksByRegex", args: ["^tsc\\b", "name"] },
];

/**
 * The compiler reads all files at the same time, so each of them has a row of its own. That can be thousands, with the
 * checkers somewhere in between. As another process they're below those, and closed until somebody opens them.
 */
export const separateFiles = (trace: TraceEvent[]) => {
  const files = new Set<number>();
  let compiler = 1;
  for (const event of trace) {
    if (event.name === "process_name") {
      compiler = event.pid;
    } else if (
      event.name === "thread_name" &&
      event.args.name.startsWith("file:")
    ) {
      files.add(event.tid);
    }
  }
  if (files.size === 0) {
    return trace;
  }
  const pid = compiler + 1;
  const events: unknown[] = trace.map(event =>
    files.has(event.tid) ? { ...event, pid } : event,
  );
  const describe = (name: string, args: object, of = pid) =>
    events.push({
      name,
      ph: "M",
      cat: "__metadata",
      pid: of,
      tid: 0,
      ts: 0,
      args,
    });
  describe("process_name", {
    name: `reading and binding ${files.size === 1 ? "1 file" : `${files.size.toLocaleString()} files`}`,
  });
  describe("process_sort_index", { sort_index: 1 });
  describe("process_sort_index", { sort_index: 0 }, compiler);
  return events;
};

const perfettoUrl = `/perfetto-ui/index.html?${new URLSearchParams({
  hideSidebar: "true",
  startupCommands: JSON.stringify(expandCompiler),
})}`;

export const Perfetto = () => {
  const { start, end }: TimeRange = useSearch({ strict: false });
  const { data, isLoading } = useTraceJson();
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Auto-load trace when data is available
  useEffect(() => {
    const perfettoWindow = iframeRef.current?.contentWindow;
    if (!data || !perfettoWindow) {
      return;
    }
    const buffer = new TextEncoder().encode(
      JSON.stringify(separateFiles(data)),
    ).buffer;

    // Wait for iframe to be ready via PING/PONG
    const interval = setInterval(() => {
      perfettoWindow.postMessage("PING", "*");
    }, 100);

    const handleMessage = (event: MessageEvent) => {
      if (event.source !== perfettoWindow) {
        return;
      }
      if (event.data !== "PONG") {
        return;
      }

      clearInterval(interval);
      window.removeEventListener("message", handleMessage);

      perfettoWindow.postMessage(
        {
          perfetto: {
            buffer,
            title: TRACE_JSON_FILENAME,
            // it stops listening otherwise
            keepApiOpen: true,
          },
        },
        "*",
      );
      if (start !== undefined && end !== undefined) {
        perfettoWindow.postMessage(
          {
            perfetto: {
              timeStart: start / 1_000_000,
              timeEnd: end / 1_000_000,
              viewPercentage: 0.7,
            },
          },
          "*",
        );
      }
    };

    window.addEventListener("message", handleMessage);
    // also if somebody leaves before it's ready
    return () => {
      clearInterval(interval);
      window.removeEventListener("message", handleMessage);
    };
  }, [data, start, end]);

  if (isLoading) {
    return <CenterLoader />;
  }
  if (!data || data.length === 0) {
    return (
      <Box sx={{ my: 2, mr: 2 }}>
        <NoData />
      </Box>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      src={perfettoUrl}
      style={{
        width: "100%",
        height: "100%",
        border: "none",
        display: "block",
      }}
      title="Perfetto UI"
    />
  );
};
