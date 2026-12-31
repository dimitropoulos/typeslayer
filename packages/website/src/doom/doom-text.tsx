import { Box } from "@mui/material";
import type { CSSProperties } from "react";
import fonts from "./fonts.json";
import menu from "./menu.png";
import menuGold from "./menu-gold.png";
import nightmare from "./nightmare.png";
import status from "./status.png";
import statusRed from "./status-red.png";

/**
 * The sheets are from https://c.eev.ee/doom-text-generator, with every glyph next to the others. The fonts don't have
 * brackets.
 */
const sheets = {
  nightmare: { url: nightmare, font: fonts.nightmare },
  menu: { url: menu, font: fonts.menu },
  "menu-gold": { url: menuGold, font: fonts.menu },
  status: { url: status, font: fonts.status },
  "status-red": { url: statusRed, font: fonts.status },
};

export type DoomFont = keyof typeof sheets;

const measure = ({ chars, widths }: (typeof fonts)["menu"]) => {
  const glyphs = new Map<string, { x: number; width: number }>();
  let x = 0;
  [...chars].forEach((char, index) => {
    glyphs.set(char, { x, width: widths[index] });
    x += widths[index];
  });
  return { glyphs, total: x };
};

const measured = new Map(
  Object.values(fonts).map(font => [font.chars + font.height, measure(font)]),
);

/** Text in one of Doom's fonts. It wraps like any other text, and screen readers see the text itself. */
export const DoomText = ({
  children,
  font = "menu",
  pixel = 2,
  label = children,
}: {
  children: string;
  /** What it says for somebody who can't see it */
  label?: string;
  font?: DoomFont;
  /** How large the pixels are, also for each size of the screen. Whole numbers look best. */
  pixel?: number | Record<string, number>;
}) => {
  const { url, font: metrics } = sheets[font];
  const sheet = measured.get(metrics.chars + metrics.height);
  if (!sheet) {
    throw new Error(`Unknown font ${font}`);
  }
  const { glyphs, total } = sheet;

  // on its own and with a type, because the compiler gives up on the union otherwise. Yes, here too.
  const size: string | Record<string, string> =
    typeof pixel === "number"
      ? `${pixel}px`
      : Object.fromEntries(
          Object.entries(pixel).map(([size, value]) => [size, `${value}px`]),
        );

  return (
    <Box
      component="span"
      className="doom-text"
      sx={{
        "--px": size,
        "& .doom-glyph": {
          backgroundImage: `url(${url})`,
          backgroundSize: `calc(${total} * var(--px)) calc(${metrics.height} * var(--px))`,
          height: `calc(${metrics.height} * var(--px))`,
        },
        "& .doom-word:not(:last-child)": {
          marginRight: `calc(${metrics.space} * var(--px))`,
        },
      }}
    >
      <span className="visually-hidden">{label}</span>
      {children.split(" ").map((word, index) => (
        <span
          // the words never change their order
          key={index}
          className="doom-word"
          aria-hidden
        >
          {[...word].map((char, index) => {
            const glyph =
              glyphs.get(char) ??
              glyphs.get(char.toUpperCase()) ??
              glyphs.get("?");
            return glyph ? (
              <span
                key={index}
                className="doom-glyph"
                style={{ "--x": glyph.x, "--w": glyph.width } as CSSProperties}
              />
            ) : null;
          })}
        </span>
      ))}
    </Box>
  );
};

/** The capital letters of this font are larger, and in the logo all of them have the same height */
export const PixelLogo = ({
  pixel,
}: {
  pixel: number | Record<string, number>;
}) => (
  <DoomText font="nightmare" pixel={pixel} label="TypeSlayer">
    typeslayer
  </DoomText>
);
