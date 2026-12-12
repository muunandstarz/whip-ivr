import React, { lazy, Suspense } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import { getLoginUrl } from "@/const";
import { Button } from "@/components/ui/button";
import { AvowBrand } from "./AvowBrand";

const RentalHandoff = lazy(() => import("@/pages/RentalHandoff"));
const RentalHandoffPwa = lazy(() => import("@/components/RentalHandoffPwa"));
const OwnerPresenter = lazy(
  () => import("@/components/ClaimsAcademyPresenter")
);
function NeutralAccess({
  children,
  avowBrand = false,
}: {
  children: React.ReactNode;
  avowBrand?: boolean;
}) {
  return (
    <main className="min-h-screen bg-background p-6 text-foreground">
      {avowBrand ? <AvowBrand /> : (
        <div className="flex items-center gap-3">
          <span className="text-xl font-semibold tracking-tight">Claims Desk</span>
          <span className="border-l border-border pl-3 text-sm text-muted-foreground">by Whip</span>
        </div>
      )}
      <section className="mx-auto mt-12 max-w-xl rounded-xl border border-border bg-card p-6 text-card-foreground">
        {children}
      </section>
    </main>
  );
}

/** No Claims providers are mounted until independent Claims admission succeeds. */
export function CompanyApplicationAccess({
  children,
}: {
  children: React.ReactNode;
}) {
  const [location, navigate] = useLocation();
  const rentalRoute =
    location === "/rental-handoff" || location.startsWith("/rental-handoff/");
  const auth = trpc.auth.me.useQuery(undefined, {
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  // auth.access independently resolves the current server session. Starting it
  // alongside auth.me removes a client round trip without trusting cached roles.
  // Children still require both fresh mount results and successful verification.
  const access = trpc.auth.access.useQuery(undefined, {
    enabled: true,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const rental = trpc.rentalHandoff.session.useQuery(undefined, {
    enabled: rentalRoute,
    retry: false,
    refetchOnMount: "always",
  });
  if (rentalRoute && !rental.isFetchedAfterMount)
    return (
      <NeutralAccess avowBrand>
        <p role="status">Checking rental session…</p>
      </NeutralAccess>
    );
  if (
    rentalRoute &&
    (rental.data?.actor?.role === "shop" ||
      (auth.isFetchedAfterMount && !auth.data))
  )
    return (
      <Suspense
        fallback={
          <NeutralAccess avowBrand>
            <p role="status">Opening rental workspace…</p>
          </NeutralAccess>
        }
      >
        <RentalHandoffPwa>
          <RentalHandoff />
        </RentalHandoffPwa>
      </Suspense>
    );
  if (
    auth.isLoading ||
    !auth.isFetchedAfterMount ||
    (!!auth.data && !access.isFetchedAfterMount)
  )
    return (
      <NeutralAccess>
        <p role="status">Checking application access…</p>
      </NeutralAccess>
    );
  if (!auth.data || auth.error)
    return (
      <NeutralAccess>
        <h1 className="text-xl font-semibold">Sign in to continue</h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Use your work account. Claims and company AvowPrint access are granted
          separately.
        </p>
        {auth.error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {auth.error.message}
          </p>
        )}
        <Button asChild className="mt-5">
          <a href={getLoginUrl()}>Sign in</a>
        </Button>
      </NeutralAccess>
    );
  if (access.error)
    return (
      <NeutralAccess>
        <h1 className="text-xl font-semibold">
          Could not verify application access
        </h1>
        <p role="alert" className="mt-3 text-sm text-red-700">
          {access.error.message}
        </p>
        <Button
          variant="outline"
          className="mt-5"
          onClick={() => void access.refetch()}
        >
          Retry access check
        </Button>
      </NeutralAccess>
    );
  if (access.data?.claimsDesk) return <>{children}</>;
  // Presenter capabilities remain owner/session-bound on the server. An owner
  // without Claims admission gets the presenter itself, never Claims navigation.
  if (location === "/training/presenter" && access.data?.companyOwner)
    return (
      <Suspense
        fallback={
          <NeutralAccess>
            <p role="status">Opening presenter…</p>
          </NeutralAccess>
        }
      >
        <OwnerPresenter />
      </Suspense>
    );
  if (access.data?.workspace)
    return (
      <NeutralAccess avowBrand>
        <h1 className="text-xl font-semibold">
          Your AvowPrint workspace is ready
        </h1>
        <p className="mt-3 text-sm text-muted-foreground">
          Your account has company AvowPrint access, but not Claims access.
        </p>
        <Button
          className="mt-5"
          onClick={() => navigate("/avowprint/workspace")}
        >
          Open company workspace
        </Button>
      </NeutralAccess>
    );
  return (
    <NeutralAccess>
      <h1 className="text-xl font-semibold">Application access required</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        Ask the company owner or a workspace administrator for an employee
        invitation. If you already received one, open its private link and
        accept it with the matching work account.
      </p>
      <Button
        variant="outline"
        className="mt-5"
        onClick={() => void access.refetch()}
      >
        Check access again
      </Button>
    </NeutralAccess>
  );
}
