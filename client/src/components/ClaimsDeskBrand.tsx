import React, { useState } from "react";

/** Owner-supplied artwork only; the light surface keeps its dark lettering readable. */
export function ClaimsDeskBrand({ className = "", contrastSurface = false }: { className?: string; contrastSurface?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`inline-flex min-w-0 shrink-0 items-center ${contrastSurface ? "rounded-lg bg-white px-2" : ""} ${className}`}>
      {failed ? <span className="text-sm font-semibold text-[#171b31]">Claims Desk <span className="font-normal">by Whip</span></span> :
        <img src="/claims-desk/logo.png" width="1062" height="335" alt="Claims Desk by Whip" className="block h-auto w-full object-contain" onError={() => setFailed(true)} />}
    </span>
  );
}
