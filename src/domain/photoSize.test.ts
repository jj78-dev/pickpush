import { expect, it } from "vitest";
import { fitWithin } from "./photoSize";

it.each([
  ["横長", [4032, 3024], [1200, 900]],
  ["縦長", [3024, 4032], [900, 1200]],
  ["ちょうど上限", [1200, 800], [1200, 800]],
  ["上限より小さい", [640, 480], [640, 480]],
  ["極端に細長い", [10000, 2], [1200, 1]],
])("%s", (_, [width, height], [expectedWidth, expectedHeight]) => {
  expect(fitWithin({ width, height }, 1200)).toEqual({
    width: expectedWidth,
    height: expectedHeight,
  });
});
