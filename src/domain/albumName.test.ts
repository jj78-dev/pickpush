import { describe, expect, it } from "vitest";
import { normalizeAlbumName } from "./albumName";

describe("normalizeAlbumName", () => {
  it.each([
    ["沖縄旅行", "沖縄旅行"],
    ["  沖縄 旅行　", "沖縄 旅行"],
    ["あ".repeat(100), "あ".repeat(100)],
    ["🏝".repeat(100), "🏝".repeat(100)],
  ])("%j を受け付ける", (value, expected) => {
    expect(normalizeAlbumName(value)).toBe(expected);
  });

  it.each([
    "",
    " 　",
    "あ".repeat(101),
    "🏝".repeat(101),
    null,
    undefined,
  ])("%j を拒否する", (value) => {
    expect(normalizeAlbumName(value)).toBeNull();
  });
});
