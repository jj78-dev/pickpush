import { describe, expect, it } from "vitest";
import { DEFAULT_PATH, safeRedirectPath } from "./safeRedirectPath";

describe("safeRedirectPath", () => {
  it.each([
    "/albums",
    "/invite/abc?from=line",
    "/albums/1#photo",
  ])("アプリ内のパス %s はそのまま使う", (path) => {
    expect(safeRedirectPath(path)).toBe(path);
  });

  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "/.//evil.example",
    "javascript:alert(1)",
    "albums",
    "",
    null,
    undefined,
    ["/albums"],
  ])("アプリ外を指しうる値 %j は既定の画面に置き換える", (value) => {
    expect(safeRedirectPath(value)).toBe(DEFAULT_PATH);
  });
});
