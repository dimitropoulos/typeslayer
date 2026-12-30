import ContentCopy from "@mui/icons-material/ContentCopy";
import Done from "@mui/icons-material/Done";
import { Box, type BoxProps, IconButton, Tooltip } from "@mui/material";
import { type ReactNode, useEffect, useState } from "react";
import { type CodeLanguage, highlight } from "./highlight";
import { panelBackground } from "./mui-theme";

export const Code = ({
  value,
  maxHeight,
  title,
  lang = "json",
  disableSyntaxHighlighting,
  copyThisInstead,
  hideCopyButton = false,
  footer,
  ...boxProps
}: {
  value: string;
  /** Optional max height for the code box. */
  maxHeight?: number | string;
  /** file name or path for the code snippet */
  title?: ReactNode;
  /** language for syntax highlighting */
  lang?: CodeLanguage;
  disableSyntaxHighlighting?: boolean | undefined;
  copyThisInstead?: string | undefined;
  hideCopyButton?: boolean | undefined;
  /** below the code, in the same box */
  footer?: ReactNode;
} & Omit<BoxProps, "title">) => {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      try {
        const rendered = await highlight(value, lang);

        if (!cancelled) {
          setHtml(rendered);
        }
      } catch (error) {
        console.error(error);
        if (!cancelled) {
          setHtml(null);
        }
      }
    };

    if (disableSyntaxHighlighting) {
      setHtml(null);
      return;
    }

    void render();

    return () => {
      cancelled = true;
    };
  }, [value, lang, disableSyntaxHighlighting]);

  const { sx: boxPropsSx, ...boxPropsRest } = boxProps;

  return (
    <Box
      sx={{
        ...boxPropsSx,
      }}
      {...boxPropsRest}
    >
      {title && (
        <Box
          sx={{
            backgroundColor: "background.paper",
            border: 1,
            borderColor: "divider",
            borderBottom: 0,
            p: 1,
            userSelect: "none",
            display: "flex",
            gap: 1,
            alignItems: "center",
            fontFamily: "monospace",
            fontSize: "0.85rem",
            fontWeight: "bold",
          }}
        >
          {title}
        </Box>
      )}
      <Box
        component="div"
        sx={{
          p: 2,
          paddingRight: 5,
          backgroundColor: panelBackground,
          border: 1,
          borderColor: "divider",
          borderRadius: 1,
          overflow: "auto",
          maxHeight,
          position: "relative",
        }}
      >
        {hideCopyButton ? null : (
          <Box
            sx={{
              position: "absolute",
              top: 8,
              right: 8,
              // the code can be longer than the box, and then it's behind this
              backgroundColor: "#0b0b0be6",
            }}
          >
            <Tooltip title={copied ? "Copied" : "Copy"} placement="left">
              <IconButton
                size="small"
                aria-label="copy code"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      copyThisInstead ?? value,
                    );
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                  } catch (error) {
                    setCopied(false);
                    console.error(error);
                  }
                }}
              >
                {copied ? (
                  <Done fontSize="small" />
                ) : (
                  <ContentCopy fontSize="small" />
                )}
              </IconButton>
            </Tooltip>
          </Box>
        )}

        {html ? (
          <Box
            component="div"
            sx={{ m: 0 }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          <Box component="pre" sx={{ m: 0 }}>
            {value}
          </Box>
        )}
        {footer}
      </Box>
    </Box>
  );
};
