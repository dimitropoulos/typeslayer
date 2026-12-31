import ContentCopy from "@mui/icons-material/ContentCopy";
import Done from "@mui/icons-material/Done";
import { Box, type BoxProps, IconButton, Tooltip } from "@mui/material";
import {
  Fragment,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type CodeError, type CodeLanguage, highlight } from "./highlight";
import { codeStyles, panelBackground } from "./mui-theme";

/** Like an editor, and like the code on typescriptlang.org */
const message = {
  display: "block",
  px: 1.5,
  py: 0.75,
  whiteSpace: "pre-wrap",
  // the code can be wider than its box, and this shouldn't be
  position: "sticky",
  left: 0,
  maxWidth: "100cqw",
  boxSizing: "border-box",
  // a long message shouldn't make the code any wider
  contain: "inline-size",
} as const;

const errorStyles = {
  "& .code-error": {
    textDecoration: "underline wavy",
    textDecorationColor: "#F07A7A",
    textDecorationThickness: "1.5px",
    textUnderlineOffset: "4px",
    textDecorationSkipInk: "none",
  },
  "& .code-error-message": {
    ...message,
    my: 1,
    borderLeft: 3,
    borderColor: "error.main",
    backgroundColor: "#D34F4F26",
    color: "error.light",
  },
  "& .code-note": { backgroundColor: "#E8A93A33" },
  "& .code-note-message": {
    ...message,
    mb: "22px",
    border: 1,
    borderColor: "secondary.main",
    backgroundColor: "#E8A93A1A",
    color: "secondary.light",
    // an arrow from here down to the text
    "&::before, &::after": { content: '""', position: "absolute" },
    "&::before": {
      left: "calc(9ch - 1px)",
      top: "100%",
      height: 16,
      borderLeft: "2px solid",
    },
    "&::after": {
      left: "calc(9ch - 6px)",
      top: "calc(100% + 12px)",
      borderInline: "6px solid transparent",
      borderTop: "9px solid",
    },
  },
} as const;

/** The same as in the theme, and a bit more for the browsers that have their own */
const SCROLLBAR = 12;

/** From the edge: the button is 30 wide, and there's a bit of space on both sides */
const BUTTON = 42;
const FADE = 32;

/**
 * Lets the code fade out before the button in the corner, so that it's never below it. That's only about the first line, and
 * everything below that has all of the space.
 */
const fadeCorner = (scrollbar: number) => {
  const firstLine = "calc(16px + 1lh)";
  const end = BUTTON + scrollbar;
  return [
    `linear-gradient(to left, transparent ${end}px, #000 ${end + FADE}px) top / 100% ${firstLine} no-repeat`,
    `linear-gradient(#000 0 0) 0 ${firstLine} / 100% 100% no-repeat`,
    ...(scrollbar > 0
      ? [`linear-gradient(#000 0 0) right / ${scrollbar}px 100% no-repeat`]
      : []),
  ].join(", ");
};

/** Whether the longest line ends at the button, so that it has to be possible to scroll it out from there */
const isFirstLongest = (value: string) => {
  const [first, ...others] = value.split("\n").map(line => line.length);
  // the button and the space around it are about this many characters
  return first + 9 > Math.max(0, ...others);
};

export const CopyButton = ({
  value,
  label = "copy code",
}: {
  value: string;
  label?: string;
}) => {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip title={copied ? "Copied" : "Copy"} placement="left">
      <IconButton
        size="small"
        aria-label={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          } catch (error) {
            setCopied(false);
            console.error(error);
          }
        }}
      >
        {copied ? <Done fontSize="small" /> : <ContentCopy fontSize="small" />}
      </IconButton>
    </Tooltip>
  );
};

/** What `highlight` makes of it, for before the colors are there */
const withErrors = (value: string, errors: CodeError[]) =>
  value.split("\n").map((line, index, lines) => {
    const ending = index < lines.length - 1 ? "\n" : "";
    const error = errors.find(error => error.line === index + 1);
    if (!error) {
      return line + ending;
    }
    const start = line.indexOf(error.text);
    const message = (
      <span
        className={error.isNote ? "code-note-message" : "code-error-message"}
      >
        {error.message}
      </span>
    );
    return (
      <Fragment key={index}>
        {error.isNote && message}
        {line.slice(0, start)}
        <span className={error.isNote ? "code-note" : "code-error"}>
          {error.text}
        </span>
        {line.slice(start + error.text.length)}
        {!error.isNote && message}
        {ending}
      </Fragment>
    );
  });

export const Code = ({
  value,
  maxHeight,
  startsAtEnd = false,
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
  /** Scrolled down, for a log. Needs a `maxHeight`. */
  startsAtEnd?: boolean | undefined;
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

  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (startsAtEnd && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [startsAtEnd, value]);

  const { sx: boxPropsSx, ...boxPropsRest } = boxProps;
  const isOneLine = !value.trimEnd().includes("\n") && !footer;
  const edge = maxHeight === undefined ? 0 : SCROLLBAR;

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
            ...codeStyles,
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
          // because of WebKit too, see below
          "&::selection": { backgroundColor: "transparent" },
          display: "grid",
          gridTemplateColumns: "minmax(0, 1fr)",
        }}
      >
        {hideCopyButton ? null : (
          <Box
            sx={{
              // like the code, because of the height of a line below
              fontSize: "0.86em",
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
            <CopyButton value={copyThisInstead ?? value} />
          </Box>
        )}

        <Box
          ref={scroller}
          sx={{
            p: 2,
            // in a normal block, WebKit also fills the space next to the text and below it when that's selected
            display: "grid",
            "&::selection": { backgroundColor: "transparent" },
            overflow: "auto",
            maxHeight,
            ...(!hideCopyButton && {
              mask: fadeCorner(edge),
              pr: isFirstLongest(value) ? `${BUTTON + FADE + edge}px` : 2,
            }),
            // without this, the space on the right isn't there for lines that are too long
            "& pre, & > .code-text": {
              width: "max-content",
              // what's said about the code is as wide as the box
              minWidth: errors && "100%",
            },
            ...(errors && { containerType: "inline-size", ...errorStyles }),
          }}
        >
          {html ? (
            <Box
              component="div"
              className="code-text"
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
