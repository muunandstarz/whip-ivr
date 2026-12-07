import { useEffect, useState } from "react";

/** The generating tab owns its URL; inline/full-screen renderers only borrow it. */
export function useDocgenPdfUrl() {
  const state = useState<string | null>(null);
  const [url] = state;
  useEffect(() => () => {
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
  }, [url]);
  return state;
}
