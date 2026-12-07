import { useAuth } from "@/_core/hooks/useAuth";
import ClaimsAcademy from "@/components/ClaimsAcademy";
import WhipLayout from "@/components/WhipLayout";
import { useImpersonation } from "@/contexts/ImpersonationContext";
import { useTheme } from "@/contexts/ThemeContext";
import "@/components/academyColorPolish.css";

export default function Training() {
  const { user } = useAuth();
  const { isImpersonating, impersonating } = useImpersonation();
  const { theme } = useTheme();
  // A changed account / preview identity unmounts all old attempts and listeners,
  // even if a cached summary is still being replaced by the new query.
  const viewerKey = `${user?.id ?? "anonymous"}:${isImpersonating ? `preview-${impersonating?.id ?? "unknown"}` : "self"}`;
  return (
    <WhipLayout>
      <main className="claims-academy academy-color-polish" data-theme={theme}>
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
