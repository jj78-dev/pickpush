"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { createAlbum } from "../actions";

export function CreateAlbumForm() {
  const [error, formAction, isPending] = useActionState(createAlbum, null);
  // 送信後にフォームが初期化されても、入力した名前を残す
  const [name, setName] = useState("");

  return (
    <form action={formAction} className="space-y-6">
      <div className="space-y-2">
        <label htmlFor="name" className="text-sm font-medium">
          アルバムの名前
        </label>
        <Input
          id="name"
          name="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="例：沖縄旅行 2026"
          autoComplete="off"
          aria-invalid={error !== null}
          aria-describedby={error ? "name-error" : undefined}
          className="h-12 px-3 md:text-base"
        />
        {error && (
          <p id="name-error" role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Button
        type="submit"
        disabled={isPending}
        className="h-12 w-full text-base"
      >
        {isPending ? "作っています…" : "作る"}
      </Button>
    </form>
  );
}
