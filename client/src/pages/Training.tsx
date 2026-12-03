import { useAuth } from "@/_core/hooks/useAuth";
import ClaimsAcademy from "@/components/ClaimsAcademy";
import WhipLayout from "@/components/WhipLayout";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { useTheme } from "@/contexts/ThemeContext";

export default function Training() {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const { theme } = useTheme();
  // A changed account / preview identity unmounts all old attempts and listeners,
  // even if a cached summary is still being replaced by the new query.
  const viewerKey = `${user?.id ?? "anonymous"}:${isImpersonating ? `preview-${impersonating?.id ?? "unknown"}` : "self"}`;
  return (
    <WhipLayout>
      <main className="claims-academy" data-theme={theme}>
        <ClaimsAcademy
          key={viewerKey}
          previewHandlerId={
            isImpersonating ? (impersonating?.id ?? null) : null
          }
          preview={isImpersonating}
          previewName={impersonating?.name}
          signedIn={!!user}
          nativeAdmin={user?.role === "admin" && !isImpersonating}
        />
      </main>
    </WhipLayout>
  );
}
