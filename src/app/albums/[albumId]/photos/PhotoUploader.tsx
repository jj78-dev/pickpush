"use client";

import { useRouter } from "next/navigation";
import { type ChangeEvent, useEffect, useState } from "react";
import { buttonVariants } from "@/components/ui/button";
import {
  checkSelection,
  MAX_PHOTOS_PER_UPLOAD,
  MAX_PHOTOS_PER_USER,
} from "@/domain/photoLimits";
import { deletePhoto, uploadPhoto } from "@/lib/uploadPhoto";

type Failure = { id: string; fileName: string; reason: string };

type Props = {
  albumId: string;
  usedCount: number;
  abandonedIds: string[];
};

export function PhotoUploader({ albumId, usedCount, abandonedIds }: Props) {
  const router = useRouter();
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failures, setFailures] = useState<Failure[]>([]);
  const remaining = Math.max(0, MAX_PHOTOS_PER_USER - usedCount);
  const isDisabled = progress !== null || remaining === 0;

  // 途中で放置された写真が上限を圧迫しないよう、画面を開いたときに片付ける
  useEffect(() => {
    if (abandonedIds.length === 0) return;
    Promise.all(abandonedIds.map(deletePhoto)).then((results) => {
      if (results.includes(true)) router.refresh();
    });
  }, [abandonedIds, router]);

  async function addPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    // 同じ写真を続けて選び直せるようにする
    event.target.value = "";
    if (files.length === 0) return;

    setFailures([]);
    const problem = checkSelection(files.length, usedCount);
    if (problem) {
      setMessage(
        problem === "tooManyAtOnce"
          ? `1回に追加できるのは${MAX_PHOTOS_PER_UPLOAD}枚までです。選び直してください`
          : `あと${remaining}枚まで追加できます。選び直してください`,
      );
      return;
    }

    setMessage(null);
    const failed: Failure[] = [];
    // スマホのメモリを使いすぎないよう、1枚ずつ処理する
    for (const [index, file] of files.entries()) {
      setProgress(`${index + 1} / ${files.length}枚目を追加しています…`);
      const reason = await uploadPhoto(albumId, file).catch(
        () => "送信できませんでした",
      );
      if (reason) {
        failed.push({ id: crypto.randomUUID(), fileName: file.name, reason });
      }
    }
    setProgress(null);
    setFailures(failed);
    const addedCount = files.length - failed.length;
    setMessage(addedCount > 0 ? `${addedCount}枚を追加しました` : null);
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <label
        className={buttonVariants({
          className: `h-12 w-full text-base has-focus-visible:ring-3 has-focus-visible:ring-ring/50 ${isDisabled ? "pointer-events-none opacity-50" : "cursor-pointer"}`,
        })}
      >
        {progress ?? "写真を追加"}
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={isDisabled}
          onChange={addPhotos}
          className="sr-only"
        />
      </label>
      {remaining === 0 && (
        <p className="text-sm text-muted-foreground">
          上限の{MAX_PHOTOS_PER_USER}
          枚に達しています。不要な写真を消すと追加できます。
        </p>
      )}
      {message && <output className="block text-sm">{message}</output>}
      {failures.length > 0 && (
        <div role="alert" className="space-y-1 text-sm text-destructive">
          <p>{failures.length}枚を追加できませんでした</p>
          {failures.map(({ id, fileName, reason }) => (
            <p key={id} className="break-all">
              {fileName}：{reason}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
