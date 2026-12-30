/** How many columns the picture falls apart into, like in Doom on a screen that's 320 pixels wide */
const COLUMNS = 160;
/** Doom counts in rows of a screen with 200 */
const ROWS = 200;

/** The way that Doom goes from one screen to the next: the old one falls down in columns, and some start earlier */
export class Melt {
  readonly #offsets: number[];

  constructor(random: () => number = Math.random) {
    let offset = -Math.floor(random() * 16);
    this.#offsets = Array.from({ length: COLUMNS }, () => {
      const current = offset;
      // at most 15 rows later than the first one, and never before the others
      offset = Math.min(
        0,
        Math.max(-15, offset + Math.floor(random() * 3) - 1),
      );
      return current;
    });
  }

  /** One of the 35 steps per second */
  step() {
    for (let column = 0; column < COLUMNS; column++) {
      const offset = this.#offsets[column];
      if (offset < 0) {
        this.#offsets[column] = offset + 1;
      } else if (offset < ROWS) {
        this.#offsets[column] = offset + (offset < 16 ? offset + 1 : 8);
      }
    }
  }

  get isDone() {
    return this.#offsets.every(offset => offset >= ROWS);
  }

  /** Draws what's left of the old picture. The canvas has to be as large as the picture. */
  paint(context: CanvasRenderingContext2D, old: CanvasImageSource) {
    const { width, height } = context.canvas;
    context.clearRect(0, 0, width, height);
    this.#offsets.forEach((offset, column) => {
      const left = Math.floor((column * width) / COLUMNS);
      const right = Math.floor(((column + 1) * width) / COLUMNS);
      const top = Math.floor((Math.max(0, offset) * height) / ROWS);
      if (top < height && right > left) {
        const size = [right - left, height - top] as const;
        context.drawImage(old, left, 0, ...size, left, top, ...size);
      }
    });
  }
}

export const STEP = 1000 / 35;
