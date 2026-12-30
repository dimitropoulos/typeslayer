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
    maxWidth: "100%",
    boxSizing: "border-box",
  },
} as const;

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
          ...errorStyles,
        }}
      >
        {hideCopyButton ? null : (
          <Box
            sx={{
              position: "absolute",
              right: 8,
              // in the middle of a single line, however large its text is
              ...(isOneLine
                ? { top: "50%", transform: "translateY(-50%)" }
                : { top: 8 }),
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
            {errors ? withErrors(value, errors) : value}
          </Box>
        )}
        {footer}
      </Box>
    </Box>
  );
};
