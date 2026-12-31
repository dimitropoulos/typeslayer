import type { Theme } from "@mui/material";
import { createTheme } from "@mui/material";

const black = "#000000";
const white = "#FFFFFF";

/** Below code, tables and lists, so that the noise of the page doesn't get in the way of reading */
export const panelBackground = "#0C0C0DD9";

/** What everything is on. They're all flat and without a color, so that red is the only one. */
export const metal = {
  0: "#000000",
  1: "#0F0F10",
  2: "#171718",
  3: "#202022",
  4: "#2D2D30",
  5: "#47474B",
};

/** From what's glowing to what's white-hot. Only for problems, and for the one thing to press. */
export const heat = {
  low: "#8D140B",
  mid: "#D92A12",
  high: "#FF5A2B",
  top: "#FFB04A",
};

/** What isn't a problem, but still a number to look at */
export const cold = "#69696E";

export const headingFont = [
  '"Saira Variable"',
  '"Arial Narrow"',
  "system-ui",
  "sans-serif",
].join(",");

/** For headlines, buttons and large numbers */
export const headingStyles = {
  fontFamily: headingFont,
  fontStretch: "75%",
} as const;

export const textFont = [
  '"Archivo Variable"',
  "system-ui",
  '"Segoe UI"',
  "Ubuntu",
  "sans-serif",
].join(",");

export const codeFont = [
  '"Martian Mono Variable"',
  "ui-monospace",
  "Menlo",
  "Consolas",
  "monospace",
].join(",");

/** It's a wide font, so this is as narrow as it gets */
export const codeStyles = {
  fontFamily: codeFont,
  fontStretch: "75%",
} as const;

/** A plate with its top right and bottom left corners cut off */
export const plate = (cut: number) => ({
  clipPath: `polygon(0 0, calc(100% - ${cut}px) 0, 100% ${cut}px, 100% 100%, ${cut}px 100%, 0 calc(100% - ${cut}px))`,
});

/** A panel */
export const plateStyles = {
  ...plate(14),
  backgroundColor: metal[2],
};

/** Which one of the tabs it is, for `aria-selected` and `aria-current` */
export const selectedTab = {
  '&[aria-selected="true"], &[aria-current="page"]': {
    color: white,
    backgroundColor: metal[4],
    "& .MuiSvgIcon-root": { color: heat.high, opacity: 1 },
  },
} as const;

/** For the part of a headline that matters */
export const moltenText = {
  background: `linear-gradient(${heat.top}, ${heat.high} 45%, ${heat.mid})`,
  WebkitBackgroundClip: "text",
  backgroundClip: "text",
  color: "transparent",
};

const doomRed = {
  main: "#D3301A",
  light: "#FF6A3D",
  dark: "#A31D0E",
  darker: "#4D0F08",
  contrastText: "#FFFFFF",
};

const doomYellow = {
  main: "#E8A93A",
  light: "#FFC560",
  dark: "#9E7A1F",
  contrastText: "#1A1A1A",
};

const text = {
  primary: "#EDEBEA",
  secondary: "#A9A7A6",
  disabled: "#7F7D7C",
};

const error = {
  main: "#E5452F",
  dark: "#8A2A1C",
  light: "#FF8A6B",
  contrastText: "#1A1A1A",
};

const success = {
  main: "#5FA53A",
  dark: "#2A4F19",
  light: "#8FD45F",
  contrastText: "#101010",
};

const divider = "#2A2A2C";
const border = {
  subtle: `${white}08`,
  subtleHover: `${white}1F`,
  subtleHoverActive: `${white}3D`,
  glass: `${white}12`,
};

const heading = { ...headingStyles, lineHeight: 1.15 };

export const muiTheme: Theme = createTheme({
  palette: {
    mode: "dark",
    primary: doomRed,
    secondary: doomYellow,
    background: {
      default: metal[0],
      paper: metal[2],
    },
    text,
    error,
    warning: {
      main: doomYellow.main,
      contrastText: doomYellow.contrastText,
    },
    success,
    divider,
  },
  shape: {
    borderRadius: 0,
  },
  typography: {
    fontFamily: textFont,
    h1: { ...heading, fontSize: "2.8rem", fontWeight: 800 },
    h2: { ...heading, fontSize: "2.2rem", fontWeight: 800 },
    h3: { ...heading, fontSize: "1.8rem", fontWeight: 700 },
    h4: { ...heading, fontSize: "1.55rem", fontWeight: 700 },
    h5: { ...heading, fontSize: "1.3rem", fontWeight: 700 },
    h6: { ...heading, fontSize: "1.12rem", fontWeight: 700 },
    button: {
      ...headingStyles,
      textTransform: "none",
      fontSize: "1.06rem",
      fontWeight: 700,
      letterSpacing: 0.2,
    },
    subtitle2: { fontWeight: 500 },
  },
  shadows: [
    `none`,
    `0 2px 4px -2px ${black}80`,
    `0 3px 6px -2px ${black}8C`,
    `0 4px 12px -3px ${black}99`,
    `0 6px 18px -4px ${black}99`,
    `0 0 0 1px ${white}0A, 0 4px 24px -4px ${black}99`,
    `0 0 0 1px ${white}0A, 0 6px 26px -6px ${black}A6`,
    `0 0 0 1px ${white}0B, 0 8px 30px -6px ${black}B3`,
    `0 0 0 1px ${white}0B, 0 10px 34px -8px ${black}B8`,
    `0 0 0 1px ${white}0B, 0 12px 38px -10px ${black}C0`,
    `0 0 0 1px ${white}0B, 0 14px 42px -12px ${black}C7`,
    `0 0 0 1px ${white}0B, 0 16px 46px -14px ${black}CC`,
    `0 0 0 1px ${white}0B, 0 18px 50px -16px ${black}D1`,
    `0 0 0 1px ${white}0B, 0 20px 54px -18px ${black}D6`,
    `0 0 0 1px ${white}0B, 0 22px 58px -20px ${black}DB`,
    `0 0 0 1px ${white}0B, 0 24px 62px -22px ${black}E0`,
    `0 0 0 1px ${white}0B, 0 26px 66px -24px ${black}E6`,
    `0 0 0 1px ${white}0F, 0 28px 70px -26px ${black}EB`,
    `0 0 0 1px ${white}0F, 0 30px 74px -28px ${black}F0`,
    `0 0 0 1px ${white}0F, 0 32px 78px -30px ${black}F5`,
    `0 0 0 1px ${white}0F, 0 34px 82px -32px ${black}F7`,
    `0 0 0 1px ${white}12, 0 36px 86px -34px ${black}FB`,
    `0 0 0 1px ${white}12, 0 38px 90px -36px ${black}FD`,
    `0 0 0 1px ${white}12, 0 40px 94px -38px ${black}FF`,
    `0 0 0 1px ${white}12, 0 42px 98px -40px ${black}FF`,
  ],
  components: {
    MuiAccordion: {
      styleOverrides: {
        root: {
          border: `1px solid ${divider}`,
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          borderRadius: 0,
        },
      },
    },
    MuiSwitch: {
      styleOverrides: {
        thumb: {
          borderRadius: 0,
          height: 17,
          width: 17,
        },
        track: {
          borderRadius: 0,
        },
        switchBase: {
          padding: 10,
        },
        root: {
          height: 36,
          padding: `12px 11px`,
          "&.MuiSwitch-sizeSmall": {
            width: 40,
            height: 24,
            padding: 7,
            "& .MuiSwitch-thumb": { width: 14, height: 14 },
            "& .MuiSwitch-switchBase": { padding: 5 },
          },
        },
      },
    },
    MuiSvgIcon: {
      styleOverrides: {
        root: {
          // Fix Tauri zoom scaling issues by using explicit dimensions instead of font-size
          width: "1em",
          height: "1em",
        },
        fontSizeSmall: {
          width: "1.125rem",
          height: "1.125rem",
        },
        fontSizeMedium: {
          width: "1.25rem",
          height: "1.25rem",
        },
        fontSizeLarge: {
          width: "2rem",
          height: "2rem",
        },
        fontSizeInherit: {
          // MuiAlert icons
          width: "1.5rem",
          height: "1.5rem",
        },
      },
    },
    MuiListItemIcon: {
      styleOverrides: {
        root: {
          // Ensure list icons provide a consistent box for SVGs to fill
          minWidth: 32,
          height: 24,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        },
      },
    },
    MuiFormLabel: {
      styleOverrides: {
        root: {
          marginBottom: "4px !important",
        },
      },
    },
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: metal[0],
          minHeight: "100vh",
          WebkitFontSmoothing: "antialiased",
          MozOsxFontSmoothing: "grayscale",
        },
        "code, pre, kbd, samp": {
          ...codeStyles,
          // it's larger than the text next to it
          fontSize: "0.86em",
        },
        "pre code, code code": { fontSize: "inherit" },
        "::selection": { backgroundColor: doomRed.dark, color: white },
        "*::-webkit-scrollbar": {
          width: 12,
          height: 12,
        },
        "*::-webkit-scrollbar-thumb:hover": { background: metal[5] },
        // white in WebKit otherwise
        "*::-webkit-scrollbar-corner": { background: "transparent" },
        "*::-webkit-scrollbar-track": {
          background: "transparent",
        },
        "*::-webkit-scrollbar-thumb": {
          background: metal[4],
          border: `3px solid ${metal[0]}`,
        },
        // Hide number input spinner buttons
        "input[type=number]::-webkit-inner-spin-button, input[type=number]::-webkit-outer-spin-button":
          {
            WebkitAppearance: "none",
            margin: 0,
          },
        "input[type=number]": {
          MozAppearance: "textfield",
        },
      },
    },
    MuiFormControl: {
      defaultProps: {
        variant: "standard",
      },
    },
    MuiInputLabel: {
      defaultProps: {
        shrink: true,
      },
      styleOverrides: {
        root: {
          position: "relative",
          transform: "none",
          fontSize: "0.875rem",
          fontWeight: 600,
          color: text.secondary,
          marginBottom: "8px",
          "&.Mui-focused": {
            color: doomRed.light,
          },
        },
      },
    },
    MuiInput: {
      styleOverrides: {
        root: {
          marginTop: "0 !important",
          "&::before": {
            borderBottom: `1px solid ${border.subtleHover}`,
          },
          "&:hover:not(.Mui-disabled):before": {
            borderBottom: `1px solid ${border.subtleHoverActive}`,
          },
          "&.Mui-focused:after": {
            borderBottomColor: doomRed.main,
          },
        },
        input: {
          padding: "8px 0",
          fontSize: "0.95rem",
        },
      },
    },
    MuiTable: {
      defaultProps: {
        size: "small",
      },
    },
    MuiTableRow: {
      defaultProps: {
        hover: true,
      },
    },
    MuiTabs: {
      defaultProps: {
        variant: "scrollable",
        scrollButtons: "auto",
      },
      styleOverrides: {
        root: { minHeight: 40 },
        list: { gap: 4 },
        // the selected one has a background
        indicator: { display: "none" },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          fontSize: "1.1rem",
          minHeight: 34,
          padding: "5px 14px",
          marginBottom: 6,
          "&:hover": { color: text.primary, backgroundColor: metal[2] },
          ...selectedTab,
        },
      },
    },
    MuiTextField: {
      defaultProps: {
        variant: "standard",
        slotProps: {
          inputLabel: {
            shrink: true,
          },
        },
      },
    },
    MuiSelect: {
      defaultProps: {
        variant: "standard",
        displayEmpty: true,
      },
      styleOverrides: {
        root: {
          "& .MuiSelect-icon": {
            top: 0,
            bottom: 0,
            right: 0,
            alignSelf: "center",
          },
        },
        select: {
          padding: "8px 48px 8px 12px !important",
          fontSize: "0.95rem",
          backgroundColor: `${black}4D`,
          borderRadius: 0,
          border: `1px solid ${border.subtleHover}`,
          "&:hover": {
            backgroundColor: `${black}66`,
            borderColor: border.subtleHoverActive,
          },
          "&.Mui-focused": {
            backgroundColor: `${black}66`,
            borderColor: doomRed.main,
          },
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: "none",
        },
        rounded: {
          backgroundColor: metal[2],
          border: `1px solid ${divider}`,
        },
      },
    },
    MuiDrawer: {
      styleOverrides: {
        paper: { backgroundColor: metal[1] },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: {
          backgroundColor: metal[1],
          border: 0,
          borderTop: `2px solid ${heat.mid}`,
          ...plate(20),
        },
      },
    },
    MuiDialogTitle: {
      styleOverrides: {
        root: { ...headingStyles, fontSize: "1.7rem", fontWeight: 800 },
      },
    },
    MuiPopover: {
      styleOverrides: {
        paper: { background: metal[2], border: `1px solid ${metal[5]}` },
      },
    },
    MuiButtonBase: {
      defaultProps: {
        disableRipple: true,
      },
      styleOverrides: {
        root: {
          "&.Mui-focusVisible": {
            outline: `2px solid ${doomYellow.light}`,
            outlineOffset: -3,
          },
        },
      },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: {
          padding: "7px 20px",
          lineHeight: 1.5,
          color: text.primary,
          transition: "filter 120ms",
          "&:hover": { filter: "brightness(1.2)" },
          "&.Mui-disabled": { color: text.disabled },
        },
        contained: {
          ...plate(9),
          color: white,
          backgroundColor: doomRed.main,
          "&:hover": { backgroundColor: doomRed.main },
          "&.Mui-disabled": { backgroundColor: metal[3] },
        },
        text: {
          padding: "7px 12px",
          color: doomRed.light,
          "&:hover": { background: metal[3] },
        },
        outlined: {
          ...plate(9),
          border: 0,
          backgroundColor: metal[4],
          "&:hover": { border: 0, backgroundColor: metal[4] },
        },
        sizeSmall: { fontSize: "0.98rem", padding: "4px 14px" },
        sizeLarge: { fontSize: "1.3rem", padding: "10px 30px" },
      },
    },
    MuiToggleButton: {
      styleOverrides: {
        root: {
          fontSize: "1rem",
          color: text.secondary,
          borderColor: metal[5],
          "&.Mui-selected, &.Mui-selected:hover": {
            color: white,
            backgroundColor: doomRed.main,
          },
        },
      },
    },
    MuiChip: {
      styleOverrides: {
        root: {
          borderRadius: 0,
          fontWeight: 600,
          background: metal[4],
          gap: 5,
          "&.MuiChip-sizeSmall .MuiChip-label": {
            paddingLeft: 4,
            paddingRight: 4,
          },
        },
      },
      defaultProps: {
        size: "small",
      },
    },
    MuiList: {
      styleOverrides: {
        root: {
          padding: 0,
        },
      },
    },
    MuiListSubheader: {
      styleOverrides: {
        root: {
          padding: "14px 16px 4px",
          ...headingStyles,
          fontSize: "1rem",
          fontWeight: 700,
          lineHeight: "24px",
          color: doomYellow.main,
          background: "transparent",
        },
      },
    },
    MuiAlertTitle: {
      styleOverrides: {
        root: {
          fontWeight: 700,
        },
      },
    },
    MuiLink: {
      styleOverrides: {
        root: {
          color: doomRed.light,
          textDecorationColor: `${doomRed.light}80`,
          fontWeight: 600,
          "&:hover": { textDecorationColor: doomRed.light },
          "&:focus-visible": {
            outline: `2px solid ${doomYellow.light}`,
            outlineOffset: 2,
          },
        },
      },
    },
    MuiListItemButton: {
      styleOverrides: {
        root: {
          "&:hover": { backgroundColor: metal[3] },
          "&.Mui-selected, &.Mui-selected:hover": {
            background: `linear-gradient(90deg, ${doomRed.dark}, ${doomRed.dark}30)`,
            boxShadow: `inset 3px 0 ${heat.high}`,
          },
        },
      },
    },
    MuiTooltip: {
      styleOverrides: {
        tooltip: {
          background: metal[3],
          border: `1px solid ${metal[5]}`,
          color: text.primary,
          fontSize: "0.9rem",
        },
      },
    },
  },
});
