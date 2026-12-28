import { expect, it } from "vitest";
import { checkSelection } from "./photoLimits";

it.each([
  [1, 0, null],
  [20, 80, null],
  [21, 0, "tooManyAtOnce"],
  [20, 81, "overLimit"],
  [1, 100, "overLimit"],
])("%i枚を、使用中%i枚のときに選ぶ → %s", (selected, used, expected) => {
  expect(checkSelection(selected, used)).toBe(expected);
});
