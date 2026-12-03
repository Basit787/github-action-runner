"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

// a fixed-height list that scrolls itself (not the page) to keep the active item in the middle
export function ScrollList({
  active,
  className,
  children,
}: {
  active: number;
  className?: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    const item = el?.children[active] as HTMLElement | undefined;
    if (!el || !item) return;
    el.scrollTo({
      top: item.offsetTop - el.clientHeight / 2 + item.offsetHeight / 2,
      behavior: "smooth",
    });
  }, [active]);
  return (
    <div
      ref={box}
      className={cn(
        "relative flex max-h-[420px] flex-col gap-1 overflow-y-auto pr-1 [scrollbar-width:thin]",
        className,
      )}
    >
      {children}
    </div>
  );
}
