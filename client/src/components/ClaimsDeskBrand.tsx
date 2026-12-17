import React, { useState } from "react";

/** Owner-supplied artwork only; the light surface keeps its dark lettering readable. */
export function ClaimsDeskBrand({ className = "", contrastSurface = false, sidebar = false, compact = false }: { className?: string; contrastSurface?: boolean; sidebar?: boolean; compact?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (sidebar) {
    return (
      <span className={`inline-flex min-w-0 shrink-0 items-center gap-2 ${className}`}>
        <img src="/claims-desk/icon-192.png" width="192" height="192" alt="Claims Desk" className="h-10 w-10 shrink-0 rounded-lg" />
        {!compact && <img src="/claims-desk/sidebar-wordmark.png" width="862" height="195" alt="Claims Desk sidebar wordmark" className="block h-auto min-w-0 w-0 flex-1 object-contain brightness-0 invert" />}
      </span>
    );
  }
  return (
    <span className={`inline-flex min-w-0 shrink-0 items-center ${contrastSurface ? "rounded-lg bg-white px-2" : ""} ${className}`}>
      {failed ? <span className="text-sm font-semibold text-[#171b31]">Claims Desk <span className="font-normal">by Whip</span></span> :
        <img src="/claims-desk/logo.png" width="1062" height="335" alt="Claims Desk by Whip" className="block h-auto w-full object-contain" onError={() => setFailed(true)} />}
    </span>
  );
}
