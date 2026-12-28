import type { Metadata } from "next";
import { PhotoCheck } from "./PhotoCheck";

export const metadata: Metadata = {
  title: "写真の検証 | PickPush",
  robots: { index: false },
};

export default function PhotoCheckPage() {
  return (
    <main className="mx-auto min-h-dvh max-w-md space-y-6 px-6 py-8">
      <h1 className="text-2xl font-bold">写真の検証</h1>
      <p className="text-sm text-muted-foreground">
        選んだ写真をこの端末の中で縮小し、結果を表示します。写真はどこにも送信・保存しません。
      </p>
      <PhotoCheck />
    </main>
  );
}
