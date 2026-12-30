import { describe, expect, it } from "vitest";
import { Fire, MAX_HEAT } from "./fire";
import { FASTEST, Graph, SLOWEST } from "./graph";
import { Melt } from "./melt";

/** Always the same numbers, so that a test can't fail by chance */
const seeded = (seed = 1) => {
  let state = seed;
  return () => {
    state = (state * 16_807) % 2_147_483_647;
    return state / 2_147_483_647;
  };
};

describe("Fire", () => {
  const row = (fire: Fire, y: number) =>
    fire.heat.slice(y * fire.width, (y + 1) * fire.width);
  const average = (values: Uint8Array) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;

  it("climbs from the bottom, and gets colder on the way", () => {
    const fire = new Fire(40, 30, seeded());
    expect(average(row(fire, 28))).toBe(0);
    for (let step = 0; step < 200; step++) {
      fire.step();
    }
    expect(average(row(fire, 29))).toBe(MAX_HEAT);
    expect(average(row(fire, 25))).toBeGreaterThan(average(row(fire, 5)));
    expect(average(row(fire, 5))).toBeGreaterThan(0);
  });

  it("goes out without a source", () => {
    const fire = new Fire(20, 20, seeded());
    fire.ignite(10, 10, 4);
    fire.setSource(0);
    for (let step = 0; step < 400; step++) {
      fire.step();
    }
    expect(Math.max(...fire.heat)).toBe(0);
  });

  it("can be lit at the edges", () => {
    const fire = new Fire(20, 20, seeded());
    fire.ignite(-1, 0, 3);
    fire.ignite(21, 25, 3);
    expect(fire.heat).toHaveLength(400);
    expect(fire.heat[0]).toBe(MAX_HEAT);
  });
});

describe("Melt", () => {
  it("is over after about two seconds", () => {
    const melt = new Melt(seeded());
    let steps = 0;
    while (!melt.isDone && steps < 1000) {
      melt.step();
      steps++;
    }
    expect(steps).toBeGreaterThan(25);
    expect(steps).toBeLessThan(70);
  });
});

describe("Graph", () => {
  it.each([
    ["a desktop", 1150, 500],
    ["a phone", 320, 380],
  ])("shows all three that can be slain on %s", (_name, width, height) => {
    const graph = new Graph(width, height, seeded());
    expect(graph.bosses).toHaveLength(3);
    for (const { x, y } of graph.nodes) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(height);
    }
  });

  it("gets faster with every one of them", () => {
    const graph = new Graph(1150, 500, seeded());
    expect(graph.seconds).toBe(SLOWEST);

    const [first] = graph.bosses;
    expect(graph.bossAt(first.x + 5, first.y)).toBe(first);
    graph.slay(first);
    expect(graph.bossAt(first.x, first.y)).not.toBe(first);
    expect(graph.seconds).toBe(SLOWEST - first.cost);

    for (const boss of graph.bosses) {
      graph.slay(boss);
    }
    expect(graph.seconds).toBe(FASTEST);
    expect(graph.links.every(({ to }) => !to.name)).toBe(true);
  });
});
