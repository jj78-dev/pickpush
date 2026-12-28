"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { deletePhoto } from "@/lib/uploadPhoto";

type Props = { photoId: string; listPath: string };

export function DeletePhotoButton({ photoId, listPath }: Props) {
  const router = useRouter();
  const [isPending, setIsPending] = useState(false);
  const [hasError, setHasError] = useState(false);

  async function confirmAndDelete() {
    if (!window.confirm("この写真を消しますか？ 元には戻せません。")) return;
    setIsPending(true);
    setHasError(false);
    if (await deletePhoto(photoId).catch(() => false)) {
      // 消した写真の画面に「戻る」で戻らないよう、履歴を置き換える
      router.replace(listPath as Route);
      router.refresh();
    } else {
      setHasError(true);
      setIsPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button
        variant="destructive"
        className="h-12 w-full text-base"
        disabled={isPending}
        onClick={confirmAndDelete}
      >
        {isPending ? "消しています…" : "この写真を消す"}
      </Button>
      {hasError && (
        <p role="alert" className="text-sm text-destructive">
          消せませんでした。もう一度お試しください
        </p>
      )}
    </div>
  );
}
