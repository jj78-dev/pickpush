export const DEFAULT_PATH = "/albums";

/**
 * ログイン後の移動先を、このアプリ内のパスに限定する。
 * 外部サイトへ誘導するリンクに悪用されるのを防ぐ。
 */
export function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return DEFAULT_PATH;

  const base = "https://app.invalid";
  try {
    const url = new URL(value, base);
    if (url.origin !== base || url.pathname.startsWith("//")) {
      return DEFAULT_PATH;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return DEFAULT_PATH;
  }
}
