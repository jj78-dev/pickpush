"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { issueInvite, revokeInvite } from "./actions";

const noSubscription = () => () => {};

type Props = {
  albumId: string;
  albumName: string;
  invite: { token: string; expiresAtText: string } | null;
};

/** 招待リンクの発行と共有。アルバムの作成者にだけ表示する。 */
export function InvitePanel({ albumId, albumName, invite }: Props) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const canShare = useSyncExternalStore(
    noSubscription,
    () => typeof navigator.share === "function",
    () => true,
  );

  function run(action: (albumId: string) => Promise<boolean>) {
    setMessage(null);
    startTransition(async () => {
      const succeeded = await action(albumId).catch(() => false);
      if (!succeeded) {
        setMessage("うまくいきませんでした。もう一度お試しください");
      }
    });
  }

  async function sendLink({
    token,
    expiresAtText,
  }: NonNullable<Props["invite"]>) {
    const url = new URL(`/invite/${token}`, window.location.origin);
    // Google は LINE 内ブラウザでのログインを拒否するため、標準ブラウザで開かせる
    url.searchParams.set("openExternalBrowser", "1");
    const text = `『${albumName}』のアルバムに招待します。リンクは${expiresAtText}まで有効です`;

    setMessage(null);
    try {
      if (canShare) {
        await navigator.share({ text, url: url.toString() });
      } else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        setMessage("コピーしました");
      }
    } catch (error) {
      // 共有画面を閉じただけなら、何も表示しない
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage("リンクを送れませんでした。もう一度お試しください");
    }
  }

  return (
    <div className="space-y-3">
      {invite ? (
        <div className="space-y-3 rounded-xl border p-4">
          <p className="text-sm text-muted-foreground">
            招待リンクは {invite.expiresAtText} まで使えます
          </p>
          <Button
            className="h-12 w-full text-base"
            disabled={isPending}
            onClick={() => sendLink(invite)}
          >
            {canShare ? "招待リンクを共有する" : "招待リンクをコピー"}
          </Button>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "リンクを作り直しますか？ 今のリンクは使えなくなります。",
                  )
                ) {
                  run(issueInvite);
                }
              }}
            >
              作り直す
            </Button>
            <Button
              variant="outline"
              className="h-11 flex-1"
              disabled={isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "リンクを無効にしますか？ 今のリンクでは参加できなくなります。",
                  )
                ) {
                  run(revokeInvite);
                }
              }}
            >
              無効にする
            </Button>
          </div>
        </div>
      ) : (
        <Button
          variant="outline"
          className="h-12 w-full text-base"
          disabled={isPending}
          onClick={() => run(issueInvite)}
        >
          {isPending ? "リンクを作っています…" : "メンバーを招待"}
        </Button>
      )}
      {message && (
        <output className="block text-sm text-muted-foreground">
          {message}
        </output>
      )}
    </div>
  );
}
