import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";

export function BackLink({
  href,
  children,
}: Pick<ComponentProps<typeof Link>, "href" | "children">) {
  return (
    <Link
      href={href}
      className="-ml-1 inline-flex h-11 items-center gap-1 text-sm text-muted-foreground"
    >
      <ChevronLeft aria-hidden className="size-4" />
      {children}
    </Link>
  );
}
