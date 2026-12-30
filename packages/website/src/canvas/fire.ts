/**
 * The fire of Doom on the PlayStation. The bottom row is as hot as it gets, and every pixel gets what's below it, a little
 * colder and a little to the side.
 *
 * https://fabiensanglard.net/doom_fire_psx/
 */

// from nothing to white
const PALETTE = [
  "00000000",
  "1f070740",
  "2f0f0780",
  "470f07b0",
  "571707d0",
  "671f07ff",
  "771f07ff",
  "8f2707ff",
  "9f2f07ff",
  "af3f07ff",
  "bf4707ff",
  "c74707ff",
  "df4f07ff",
  "df5707ff",
  "df5707ff",
  "d75f07ff",
  "d75f07ff",
  "d7670fff",
  "cf6f0fff",
  "cf770fff",
  "cf7f0fff",
  "cf8717ff",
  "c78717ff",
  "c78f17ff",
  "c7971fff",
  "bf9f1fff",
  "bf9f1fff",
  "bfa727ff",
  "bfa727ff",
  "bfaf2fff",
  "b7af2fff",
  "b7b72fff",
  "b7b737ff",
  "cfcf6fff",
  "dfdf9fff",
  "efefc7ff",
  "ffffffff",
].map(color =>
  [0, 2, 4, 6].map(start => Number.parseInt(color.slice(start, start + 2), 16)),
);

export const MAX_HEAT = PALETTE.length - 1;

export class Fire {
  readonly width: number;
  readonly height: number;
  readonly heat: Uint8Array;
  readonly #random: () => number;

  constructor(
    width: number,
    height: number,
    random: () => number = Math.random,
  ) {
    this.width = width;
    this.height = height;
    this.heat = new Uint8Array(width * height);
    this.#random = random;
    this.heat.fill(MAX_HEAT, width * (height - 1));
  }

  /** How hot the bottom is, from 0 to 1. The hotter it is, the higher the fire goes. */
  setSource(strength: number) {
    this.heat.fill(
      Math.round(MAX_HEAT * strength),
      this.width * (this.height - 1),
    );
  }

  /** Makes a round spot hot */
  ignite(centerX: number, centerY: number, radius: number) {
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        const column = Math.round(centerX + x);
        const row = Math.round(centerY + y);
        if (
          x * x + y * y <= radius * radius &&
          column >= 0 &&
          column < this.width &&
          row >= 0 &&
          // the source stays as it is
          row < this.height - 1
        ) {
          this.heat[row * this.width + column] = MAX_HEAT;
        }
      }
    }
  }

  step() {
    const { width, height, heat } = this;
    for (let y = 1; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = y * width + x;
        const value = heat[from];
        if (value === 0) {
          heat[from - width] = 0;
          continue;
        }
        const random = Math.floor(this.#random() * 4);
        const column = Math.min(width - 1, Math.max(0, x - random + 1));
        heat[(y - 1) * width + column] = value - (random & 1);
      }
    }
  }

  paint(pixels: Uint8ClampedArray) {
    for (let index = 0; index < this.heat.length; index++) {
      const [red, green, blue, alpha] = PALETTE[this.heat[index]];
      const offset = index * 4;
      pixels[offset] = red;
      pixels[offset + 1] = green;
      pixels[offset + 2] = blue;
      pixels[offset + 3] = alpha;
    }
  }
}
