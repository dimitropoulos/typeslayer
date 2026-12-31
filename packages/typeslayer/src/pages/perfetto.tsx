import { useSearch } from "@tanstack/react-router";
import { TRACE_JSON_FILENAME } from "@typeslayer/validate";
import { useEffect, useRef } from "react";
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
    if (data && iframeRef.current) {
      if (isLoading || !iframeRef.current?.contentWindow) {
        console.error("No trace data or iframe not ready.");
        return;
      }
      const buffer = new TextEncoder().encode(JSON.stringify(data)).buffer;
      const perfettoWindow = iframeRef.current.contentWindow;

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
    }
  }, [data, isLoading, start, end]);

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
