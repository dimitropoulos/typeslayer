import ContentCopy from "@mui/icons-material/ContentCopy";
import Done from "@mui/icons-material/Done";
import { Box, type BoxProps, IconButton, Tooltip } from "@mui/material";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { type CodeError, type CodeLanguage, highlight } from "./highlight";
import { panelBackground } from "./mui-theme";

/** Like an editor, and like the code on typescriptlang.org */
const errorStyles = {
  "& .code-error": {
    textDecoration: "underline wavy",
    textDecorationColor: "#F07A7A",
    textDecorationThickness: "1.5px",
    textUnderlineOffset: "4px",
    textDecorationSkipInk: "none",
  },
  "& .code-error-message": {
    display: "block",
    my: 1,
    px: 1.5,
    py: 0.75,
    borderLeft: 3,
    borderColor: "error.main",
    backgroundColor: "#D34F4F26",
    color: "error.light",
    whiteSpace: "pre-wrap",
    // the code can be wider than its box, and this shouldn't be
    position: "sticky",
    left: 0,
    maxWidth: "100cqw",
    boxSizing: "border-box",
    // a long message shouldn't make the code any wider
    contain: "inline-size",
  },
} as const;

/** The same as in the theme, and a bit more for the browsers that have their own */
const SCROLLBAR = 12;

/**
 * Lets the code fade out at the right side, so that it's clear that there's more, and so that it's never below the button. The
 * scrollbars are at the edges, and those stay.
 */
const fadeOut = (from: number, to: number, hasVerticalScrollbar: boolean) =>
  [
    `linear-gradient(to left, transparent ${to}px, #000 ${from}px)`,
    `linear-gradient(#000 0 0) bottom / 100% ${SCROLLBAR}px no-repeat`,
    ...(hasVerticalScrollbar
      ? [`linear-gradient(#000 0 0) right / ${SCROLLBAR}px 100% no-repeat`]
      : []),
  ].join(", ");

/** What `highlight` makes of it, for before the colors are there */
const withErrors = (value: string, errors: CodeError[]) =>
  value.split("\n").map((line, index, lines) => {
    const ending = index < lines.length - 1 ? "\n" : "";
    const error = errors.find(error => error.line === index + 1);
    if (!error) {
      return line + ending;
    }
    const start = line.indexOf(error.text);
    return (
      <Fragment key={index}>
        {line.slice(0, start)}
        <span className="code-error">{error.text}</span>
        {line.slice(start + error.text.length)}
        <span className="code-error-message">{error.message}</span>
        {ending}
      </Fragment>
    );
  });

export const Code = ({
  value,
  maxHeight,
  title,
  lang = "json",
  disableSyntaxHighlighting,
  copyThisInstead,
  hideCopyButton = false,
  footer,
  errors,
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
  /** What the compiler says about it. Has to be the same array every time. */
  errors?: CodeError[];
} & Omit<BoxProps, "title">) => {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const render = async () => {
      try {
        const rendered = await highlight(value, lang, errors);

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
  }, [value, lang, disableSyntaxHighlighting, errors]);

  const { sx: boxPropsSx, ...boxPropsRest } = boxProps;
  const isOneLine = !value.trimEnd().includes("\n") && !footer;
  const edge = maxHeight === undefined ? 0 : SCROLLBAR;
  // the button is 30 wide, and there's a bit of space on both sides
  const fadeEnd = edge + (hideCopyButton ? 0 : 42);
  const fadeStart = fadeEnd + 32;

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
          backgroundColor: panelBackground,
          border: 1,
          borderColor: "divider",
          borderRadius: 1,
          // the button is in here and not in what scrolls, or it would scroll too
          position: "relative",
        }}
      >
        {hideCopyButton ? null : (
          <Box
            sx={{
              position: "absolute",
              display: "flex",
              zIndex: 1,
              right: 8 + edge,
              // in the middle of a single line, however large its text is, and also if there's a scrollbar below it
              ...(isOneLine
                ? { top: "calc(16px + 0.5lh)", transform: "translateY(-50%)" }
                : { top: 8 }),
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

        <Box
          sx={{
            p: 2,
            // the end of the longest line can be scrolled out of where it fades
            pr: `${fadeStart}px`,
            overflow: "auto",
            maxHeight,
            mask: fadeOut(fadeStart, fadeEnd, maxHeight !== undefined),
            // without this, the space on the right isn't there for lines that are too long
            "& pre": { width: "max-content", minWidth: "100%" },
            ...(errors && { containerType: "inline-size", ...errorStyles }),
          }}
        >
          {html ? (
            <Box
              component="div"
              sx={{ m: 0 }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <Box component="pre" sx={{ m: 0 }}>
              {errors ? withErrors(value, errors) : value}
            </Box>
          )}
          {footer}
        </Box>
      </Box>
    </Box>
  );
};
