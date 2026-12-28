"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { joinAlbum } from "./actions";

export function JoinForm({ token }: { token: string }) {
  const [error, formAction, isPending] = useActionState(
    () => joinAlbum(token),
    null,
  );

  return (
    <form action={formAction} className="space-y-3">
      <Button
        type="submit"
        disabled={isPending}
        className="h-12 w-full text-base"
      >
        {isPending ? "参加しています…" : "参加する"}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
