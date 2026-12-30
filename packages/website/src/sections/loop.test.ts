import { expect, it } from "vitest";
import { wastedHours } from "./loop";

it("counts the hours of a year", () => {
  // 21 seconds, 200 times a day, for 250 days
  expect(wastedHours({ before: 30, after: 9, checksPerDay: 200 })).toBe(292);
});

it("never gives time back", () => {
  expect(wastedHours({ before: 9, after: 30, checksPerDay: 200 })).toBe(0);
});
