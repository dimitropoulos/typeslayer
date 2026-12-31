import { describe, expect, it } from "vitest";
import { lastStep, type Moment, nextMoment, shownAt } from "./timeline";

const sessions = [
  { command: "one", output: "a\nb" },
  { command: "three", output: "c" },
];

const play = (start: Moment, goesOn: boolean) => {
  const moments = [start];
  let time = 0;
  for (;;) {
    const next = nextMoment(sessions, moments[moments.length - 1], goesOn);
    if (!next) {
      return { moments, time };
    }
    moments.push(next.moment);
    time += next.delay;
  }
};

describe("the terminal", () => {
  it("types the command, then runs it, then prints line by line", () => {
    const { moments } = play({ session: 0, step: 0 }, false);
    expect(
      moments.map(({ step }) => {
        const { typed, isRunning, lines } = shownAt(sessions[0], step);
        return [typed, isRunning, lines];
      }),
    ).toEqual([
      [0, false, 0],
      [1, false, 0],
      [2, false, 0],
      [3, false, 0],
      [3, true, 0],
      [3, true, 1],
      [3, true, 2],
    ]);
    expect(shownAt(sessions[0], lastStep(sessions[0])).isDone).toBe(true);
  });

  it("goes through all of the commands once, and then it stops", () => {
    const { moments, time } = play({ session: 0, step: 0 }, true);
    expect(moments.at(-1)).toEqual({
      session: 1,
      step: lastStep(sessions[1]),
    });
    expect(time).toBeLessThan(20_000);
  });

  it("stays at the command that somebody picked", () => {
    const { moments } = play({ session: 0, step: 0 }, false);
    expect(new Set(moments.map(({ session }) => session))).toEqual(
      new Set([0]),
    );
  });
});
