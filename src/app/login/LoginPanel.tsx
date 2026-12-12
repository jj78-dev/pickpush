"use client";

import { useState, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

const noSubscription = () => () => {};

/** LINE 内ブラウザから開いているときだけ、標準ブラウザで開き直す URL を返す。 */
function getExternalBrowserUrl(): string | null {
  if (!/\bLine\//i.test(navigator.userAgent)) return null;
  const url = new URL(window.location.href);
  url.searchParams.set("openExternalBrowser", "1");
  return url.toString();
}

export function LoginPanel({ next }: { next: string }) {
  const [isPending, setIsPending] = useState(false);
  const [hasError, setHasError] = useState(false);
  const externalBrowserUrl = useSyncExternalStore(
    noSubscription,
    getExternalBrowserUrl,
    () => null,
  );

  async function signIn() {
    setIsPending(true);
    setHasError(false);
    const callbackUrl = new URL("/auth/callback", window.location.origin);
    callbackUrl.searchParams.set("next", next);

    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl.toString() },
    });
    if (error) {
      setHasError(true);
      setIsPending(false);
    }
  }

  // Google はアプリ内ブラウザからのログインを拒否する
  if (externalBrowserUrl) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          LINEの画面ではGoogleログインを使えません。SafariやChromeで開いてください。
        </p>
        <a
          href={externalBrowserUrl}
          className={buttonVariants({ className: "h-12 w-full text-base" })}
        >
          ブラウザで開く
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Button
        className="h-12 w-full text-base"
        disabled={isPending}
        onClick={signIn}
      >
        {isPending ? "Googleに移動しています…" : "Googleでログイン"}
      </Button>
      {hasError && (
        <p role="alert" className="text-sm text-destructive">
          ログインを開始できませんでした。もう一度お試しください。
        </p>
      )}
    </div>
  );
}
