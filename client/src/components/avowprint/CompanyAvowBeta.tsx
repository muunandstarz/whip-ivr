import React from "react";
import { cn } from "@/lib/utils";

/** Website-only pilot label; never included in signing documents or global branding. */
export function CompanyAvowBeta({ publicMode = false }: { publicMode?: boolean }) {
  return (
    <span
      role="note"
      aria-label="Beta — pilot testing"
      title="Beta — pilot testing"
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold leading-4 text-blue-800",
        !publicMode && "dark:border-blue-700 dark:bg-blue-950 dark:text-blue-200"
      )}
    >
      Beta
    </span>
  );
}
