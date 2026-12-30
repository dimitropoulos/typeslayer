import { expect, it } from "vitest";
import { savedHours } from "./loop";

it("counts the hours of a week", () => {
  // 21 seconds, 200 times a day, for 5 days
  expect(savedHours({ before: 30, after: 9, checksPerDay: 200 })).toBe(5.8);
  expect(savedHours({ before: 120, after: 9, checksPerDay: 2000 })).toBe(308);
});

it("never takes time away", () => {
  expect(savedHours({ before: 9, after: 30, checksPerDay: 200 })).toBe(0);
});
