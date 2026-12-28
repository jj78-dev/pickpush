type Size = { width: number; height: number };

/** 縦横比を保ったまま、長辺が maxEdge に収まる大きさを返す。小さい写真は拡大しない。 */
export function fitWithin({ width, height }: Size, maxEdge: number): Size {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    // 極端に細長い写真でも、0 にはしない
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
