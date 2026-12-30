import { Box } from "@mui/material";
import { codeStyles, heat, highlight, metal } from "@typeslayer/common";
import { useEffect, useState } from "react";
import { useSourceExcerpt } from "../hooks/tauri-hooks";

/** The code around a line of a file, with that line highlighted */
export const SourceExcerpt = ({
  path,
  line,
}: {
  path: string;
  line: number | undefined;
}) => {
  const { data: excerpt } = useSourceExcerpt({ path, line });
  const [html, setHtml] = useState<string | null>(null);
  const code = excerpt?.lines.join("\n");

  useEffect(() => {
    let isCurrent = true;
    setHtml(null);
    if (code !== undefined) {
      highlight(code, "typescript").then(
        html => isCurrent && setHtml(html),
        console.error,
      );
    }
    return () => {
      isCurrent = false;
    };
  }, [code]);

  if (!excerpt || line === undefined) {
    return null;
  }

  const row = line - excerpt.firstLine;
  return (
    <Box
      sx={{
        position: "relative",
        display: "grid",
        gridTemplateColumns: "auto minmax(0, 1fr)",
        py: 1.5,
        border: 1,
        borderColor: "divider",
        backgroundColor: metal[0],
        ...codeStyles,
        fontSize: 13,
        lineHeight: "22px",
        "&::before": {
          content: '""',
          position: "absolute",
          left: 0,
          right: 0,
          top: `calc(12px + ${row} * 22px)`,
          height: 22,
          background: "linear-gradient(90deg, #A31D0EA0, #A31D0E30)",
          boxShadow: `inset 3px 0 ${heat.high}`,
        },
      }}
    >
      <Box
        aria-hidden
        sx={{
          position: "relative",
          px: 1.5,
          textAlign: "right",
          color: "text.disabled",
        }}
      >
        {excerpt.lines.map((_, index) => (
          <div key={index}>{excerpt.firstLine + index}</div>
        ))}
      </Box>
      <Box
        sx={{
          position: "relative",
          overflowX: "auto",
          pr: 1.5,
          "& pre, & code": {
            m: 0,
            font: "inherit",
            background: "none !important",
            whiteSpace: "pre",
          },
        }}
      >
        {html ? (
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre>{code}</pre>
        )}
      </Box>
    </Box>
  );
};
