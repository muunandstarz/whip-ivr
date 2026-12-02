import type { ReactNode } from "react";
import WhipLayout from "@/components/WhipLayout";

/** Preserve the standalone shell and DOM-less embedded content.
 * A component boundary consumes development JSX-location props instead of
 * passing them to an aliased React.Fragment, which accepts only children/key.
 */
export default function EmbeddedPageLayout({
  embedded = false,
  children,
}: {
  embedded?: boolean;
  children: ReactNode;
}) {
  return embedded ? <>{children}</> : <WhipLayout>{children}</WhipLayout>;
}
