/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/cn";

// The Checkpoint brand mark (location pin + gamepad). Self-contained tile.
export function Logo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/icon.svg"
      width={size}
      height={size}
      alt="چک‌پوینت"
      className={cn("rounded-xl shrink-0", className)}
      style={{ width: size, height: size }}
    />
  );
}
