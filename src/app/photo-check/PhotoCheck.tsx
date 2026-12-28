"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { resizePhoto } from "@/lib/resizePhoto";

type Result = { id: string; text: string; previewUrl: string | null };

// accept の書き方によって、iPhone が HEIC のまま渡すか JPEG に変えるかが違う可能性がある
const pickers = [
  { label: "選び方A", accept: "image/*" },
  { label: "選び方B", accept: "image/jpeg,image/png,image/heic,image/heif" },
];

const kilobytes = (blob: Blob) => `${Math.round(blob.size / 1024)}KB`;

/** ファイルの先頭から、実際の形式を調べる。拡張子や type は実態と違うことがある。 */
async function detectFormat(file: Blob) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "JPEG";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "PNG";
  const text = String.fromCharCode(...bytes);
  return text.slice(4, 8) === "ftyp" ? `HEIC系(${text.slice(8)})` : "不明";
}

/** 位置情報か機種名が含まれているかを調べる。JPEG だけに対応し、ほかの形式では null を返す。 */
async function hasPrivateInfo(blob: Blob) {
  if ((await detectFormat(blob)) !== "JPEG") return null;
  const bytes = await blob.arrayBuffer();
  const exifAt = new TextDecoder("latin1").decode(bytes).indexOf("Exif\0\0");
  if (exifAt < 0) return false;

  const view = new DataView(bytes, exifAt + 6);
  const isLittleEndian = view.getUint16(0) === 0x4949;
  const start = view.getUint32(4, isLittleEndian);
  const count = view.getUint16(start, isLittleEndian);
  for (let i = 0; i < count; i++) {
    const tag = view.getUint16(start + 2 + i * 12, isLittleEndian);
    // メーカー名、機種名、位置情報
    if (tag === 0x010f || tag === 0x0110 || tag === 0x8825) return true;
  }
  return false;
}

const describePrivateInfo = (value: boolean | null) =>
  value === null ? "判定対象外" : value ? "あり" : "なし";

async function check(label: string, file: File): Promise<Result> {
  const id = crypto.randomUUID();
  const source = `${label} / ${file.name} / ${await detectFormat(file)} / type=${file.type || "なし"} / ${kilobytes(file)}`;
  const startedAt = performance.now();
  try {
    const { original, photos } = await resizePhoto(file, [1200, 400]);
    const elapsed = Math.round(performance.now() - startedAt);
    const [photo, thumbnail] = photos;
    const describe = (p: typeof photo) =>
      `${p.width}×${p.height} ${kilobytes(p.blob)}`;
    return {
      id,
      previewUrl: URL.createObjectURL(photo.blob),
      text: [
        `成功：${source}`,
        `元の大きさ ${original.width}×${original.height}`,
        `保存用 ${describe(photo)} / サムネイル ${describe(thumbnail)}`,
        `位置情報・機種名 元：${describePrivateInfo(await hasPrivateInfo(file))} → 縮小後：${describePrivateInfo(await hasPrivateInfo(photo.blob))}`,
        `${elapsed}ミリ秒`,
      ].join("\n"),
    };
  } catch (error) {
    return { id, previewUrl: null, text: `失敗：${source}\n${error}` };
  }
}

export function PhotoCheck() {
  const [results, setResults] = useState<Result[]>([]);
  const [isPending, setIsPending] = useState(false);
  const [isCopied, setIsCopied] = useState(false);

  async function checkAll(label: string, files: File[]) {
    setIsPending(true);
    setIsCopied(false);
    // メモリの使いすぎを防ぐため、1枚ずつ処理する
    for (const file of files) {
      const result = await check(label, file);
      setResults((previous) => [...previous, result]);
    }
    setIsPending(false);
  }

  return (
    <div className="space-y-6">
      {pickers.map(({ label, accept }) => (
        <label key={label} className="block space-y-2 rounded-xl border p-4">
          <span className="block font-semibold">{label}</span>
          <input
            type="file"
            multiple
            accept={accept}
            disabled={isPending}
            className="w-full text-base"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              checkAll(label, files);
            }}
          />
        </label>
      ))}
      {isPending && <p className="text-sm">処理しています…</p>}
      {results.length > 0 && (
        <Button
          className="h-12 w-full text-base"
          onClick={async () => {
            await navigator.clipboard.writeText(
              [navigator.userAgent, ...results.map(({ text }) => text)].join(
                "\n\n",
              ),
            );
            setIsCopied(true);
          }}
        >
          {isCopied ? "コピーしました" : "結果をコピー"}
        </Button>
      )}
      <ul className="space-y-4">
        {results.map(({ id, text, previewUrl }) => (
          <li key={id} className="space-y-3 rounded-xl border p-4">
            <p className="text-sm break-words whitespace-pre-wrap">{text}</p>
            {previewUrl && (
              // biome-ignore lint/performance/noImgElement: 端末内の画像のため、最適化の対象にならない
              <img src={previewUrl} alt="縮小した写真" className="w-full" />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
