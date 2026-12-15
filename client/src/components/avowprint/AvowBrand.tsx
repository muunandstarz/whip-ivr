import React, { useState } from "react";
import { cn } from "@/lib/utils";
import { AVOW_COMPANY_FAVICON } from "@shared/avowCompanyBrand";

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
  const [wordmarkReady, setWordmarkReady] = useState(false);
  return (
    <div
      className={cn("avow-brand relative flex min-w-0 items-center gap-3", className)}
    >
      <img
        src={AVOWPRINT_LOGO}
        alt="AvowPrint"
        width={1129}
        height={192}
        referrerPolicy="no-referrer"
        draggable={false}
        onLoad={() => setWordmarkReady(true)}
        onError={() => setWordmarkReady(false)}
        className={cn(
          "h-auto w-[160px] shrink-0 object-contain sm:w-[194px]",
          !wordmarkReady && "opacity-0",
          !publicMode && "dark:invert"
        )}
      />
      {!wordmarkReady && <div data-avow-brand-fallback aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 left-0 flex items-center gap-2", publicMode ? "text-slate-900 dark:text-slate-100" : "text-foreground")}>
        <img src={AVOW_COMPANY_FAVICON} alt="" width={28} height={28} draggable={false} className="h-7 w-7 shrink-0 rounded bg-white object-contain" />
        <strong className="text-base font-semibold tracking-tight max-[400px]:hidden">AvowPrint</strong>
      </div>}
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
