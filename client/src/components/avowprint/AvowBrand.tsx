import React from "react";
import { cn } from "@/lib/utils";

/** The owner's official top black wordmark, cropped without redrawing its lettering. */
export const AVOWPRINT_LOGO =
  "/manus-storage/public/avowprint-official-wordmark_49d55a0f.png";

export function AvowBrand({
  className,
  publicMode = false,
}: {
  className?: string;
  publicMode?: boolean;
}) {
  return (
    <div
      className={cn("avow-brand flex min-w-0 items-center gap-3", className)}
    >
      <img
        src={AVOWPRINT_LOGO}
        alt="AvowPrint"
        width={1129}
        height={192}
        referrerPolicy="no-referrer"
        draggable={false}
        className={cn(
          "h-auto w-[160px] shrink-0 object-contain sm:w-[194px]",
          !publicMode && "dark:invert"
        )}
      />
      <span
        className={cn(
          "border-l pl-3 text-[11px] font-medium leading-4",
          publicMode
            ? "border-slate-200 text-slate-500"
            : "border-border text-muted-foreground"
        )}
      >
        by
        <br />
        <span className={publicMode ? "text-slate-800" : "text-foreground"}>
          Whip
        </span>
      </span>
    </div>
  );
}
