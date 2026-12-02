import { useEffect, useRef, useState } from "react";
import { useLocation, useRoute } from "wouter";
import {
  Car,
  FileText,
  LayoutList,
  Settings2,
  LogOut,
  Plus,
  Search,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ShieldCheck,
  Mail,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import WhipLayout from "@/components/WhipLayout";
import ResourcePageFrame from "@/components/ResourcePageFrame";
import {
  groupHandoffIssues,
  rentalSteps,
  rentalWorkspaceStyles,
  schedulingIssues,
  type HandoffIssue,
} from "./RentalHandoff.ui";
import { getLoginUrl } from "@/const";
import { useTheme, type Theme } from "@/contexts/ThemeContext";
import { createReceiptRequestKey } from "@/lib/receiptBrowser";
import {
  emptyRentalDraft,
  handoffMissing,
  PICKUP_EVIDENCE_KINDS,
  type RentalDraft,
} from "@shared/rentalHandoff";
import {
  Card,
  Empty,
  ErrorNotice,
  Field,
  PacketLinks,
  dateDisplay,
  errorMessage,
} from "@/components/rental/Controls";
import {
  Details,
  Pickup,
  Protection,
  Signatures,
  Summary,
  hasExplicitReturnTime,
  rentalDateDisplay,
  type ManualRentalVehicle,
  type UploadRentalSupport,
} from "@/components/rental/Steps";
import { Admin } from "@/components/rental/Admin";
import { ReturnFlow } from "@/components/rental/ReturnFlow";
import { AppointmentReminders } from "@/components/rental/AppointmentReminders";
import { PickupVehicleAssignment } from "@/components/rental/PickupVehicleAssignment";
import { useRentalAutosave } from "@/components/rental/useRentalAutosave";
import type { UploadAsset } from "@/components/rental/Media";
import type {
  RentalRecord,
  RentalSession,
  RentalRow,
} from "@/components/rental/types";
import "@/components/rental/rental.css";

type View = "Rentals" | "Vehicles" | "Documents" | "Settings";
const RENTAL_LOGO = "/manus-storage/metrocars-leasing-original_0b89b3d7.webp";
export default function RentalHandoff() {
  const [, navigate] = useLocation();
  const [, params] = useRoute<{ id: string }>("/rental-handoff/:id");
  const id = params?.id ? Number(params.id) : 0;
  const session = trpc.rentalHandoff.session.useQuery(undefined, {
    retry: false,
    staleTime: 30000,
    refetchInterval: 60000,
  });
  const refreshInventory = trpc.rentalHandoff.refreshInventory.useMutation();
  const signOut = trpc.rentalHandoff.signOut.useMutation();
  const { theme, setTheme } = useTheme();
  const [view, setView] = useState<View>(() =>
    params?.id === "admin" ? "Settings" : "Rentals"
  );
  const [newRental, setNewRental] = useState(false);
  const [error, setError] = useState("");
  const data = session.data as RentalSession | undefined;
  const move = (next: View) => {
    setView(next);
    setNewRental(false);
    navigate("/rental-handoff");
  };
  const logout = async () => {
    try {
      await signOut.mutateAsync();
      await session.refetch();
      navigate("/rental-handoff");
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const title =
    session.isLoading || !data?.actor
      ? "Rental operations"
      : id || newRental
        ? "Rental handoff"
        : view === "Vehicles"
          ? "Rental vehicles"
          : view === "Documents"
            ? "Rental documents"
            : view === "Settings" && data.actor.role === "admin"
              ? "Rental settings"
              : "Rentals";
  const workspace = (
    <div className="rental-app rental-resource">
      <style>{rentalWorkspaceStyles}</style>
      <ResourcePageFrame
        title={title}
        description="Schedule, prepare and review each rental handoff. Saved packets, evidence and delivery history stay with the rental."
        icon={Car}
        backHref="/"
        backLabel="Back to IVR Dashboard"
        className="rental-frame"
        actions={
          <>
            <label className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              Theme
              <select
                className="min-h-11 rounded-md border border-border bg-card px-2 text-card-foreground"
                aria-label="Rental workspace theme"
                value={theme}
                onChange={event => setTheme(event.target.value as Theme)}
              >
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="high-contrast">High contrast</option>
              </select>
            </label>
            {data?.actor?.role === "shop" && (
              <button
                type="button"
                className="r-icon-button"
                aria-label="Sign out"
                disabled={signOut.isPending}
                onClick={() => void logout()}
              >
                <LogOut size={19} />
              </button>
            )}
          </>
        }
      >
        <div className="r-topbar">
          <div className="rental-toolbar-brand">
            <img src={RENTAL_LOGO} alt="MetroCars Leasing" />
            {data?.actor && (
              <p>
                <strong>{data.actor.name}</strong> ·{" "}
                {data.actor.role === "shop"
                  ? "Shop staff"
                  : data.actor.role === "admin"
                    ? "Administrator"
                    : "Claims team"}
              </p>
            )}
          </div>
          {data?.actor && (
            <nav className="rental-local-nav" aria-label="Rental navigation">
              {(
                [
                  ["Rentals", LayoutList],
                  ["Vehicles", Car],
                  ["Documents", FileText],
                  ...(data.actor.role === "admin"
                    ? [["Settings", Settings2]]
                    : []),
                ] as [View, typeof Car][]
              ).map(([name, Icon]) => (
                <button
                  type="button"
                  key={name}
                  className={view === name ? "r-nav-active" : ""}
                  aria-pressed={view === name}
                  onClick={() => move(name)}
                >
                  <Icon size={18} aria-hidden="true" />
                  {name}
                </button>
              ))}
            </nav>
          )}
        </div>
        <div className="r-main">
          <ErrorNotice message={error} />
          {data?.actor && <SharedSenderStatus session={data} />}
          {data?.actor && data.inventorySource?.enabled && (
            <div className="r-launch-note" role="status">
              <div>
                <strong>FLEET sheet · read-only inventory</strong>
                <p>
                  {data.inventorySource.pending
                    ? "Initial inventory refresh pending."
                    : `${data.inventorySource.available} source Available vehicles · last successful refresh ${data.inventorySource.updatedAt ? dateDisplay(data.inventorySource.updatedAt) : "not yet checked"}.`}{" "}
                  Blank LOCATION remains UNASSIGNED until staff selects a pickup
                  location.
                </p>
                {data.inventorySource.error && (
                  <p>{data.inventorySource.error}</p>
                )}
                {data.actor.role === "admin" && (
                  <button
                    type="button"
                    className="r-button"
                    disabled={refreshInventory.isPending}
                    onClick={async () => {
                      setError("");
                      try {
                        await refreshInventory.mutateAsync();
                        await session.refetch();
                      } catch (e) {
                        setError(errorMessage(e));
                      }
                    }}
                  >
                    {refreshInventory.isPending
                      ? "Refreshing…"
                      : "Refresh fleet inventory"}
                  </button>
                )}
              </div>
            </div>
          )}
          {session.isLoading ? (
            <div className="r-loading" role="status">
              Loading secure rental session…
            </div>
          ) : session.error ? (
            <Card title="Unable to load rental session">
              <ErrorNotice message={session.error.message} />
              <button
                type="button"
                className="r-button"
                onClick={() => void session.refetch()}
              >
                Try again
              </button>
            </Card>
          ) : !data?.actor ? (
            <ShopLogin
              onAuthenticated={async () => {
                await session.refetch();
              }}
            />
          ) : id ? (
            <ExistingRental
              key={id}
              id={id}
              session={data}
              onHome={() => move("Rentals")}
            />
          ) : newRental ? (
            <NewRental
              session={data}
              onCreated={async createdId => {
                await session.refetch();
                setNewRental(false);
                navigate(`/rental-handoff/${createdId}`);
              }}
              onCancel={() => setNewRental(false)}
            />
          ) : view === "Vehicles" ? (
            <Fleet session={data} onAdmin={() => move("Settings")} />
          ) : view === "Settings" && data.actor.role === "admin" ? (
            <Admin
              locations={data.locations}
              vehicles={data.vehicles}
              settings={data.settings}
              refresh={() => session.refetch()}
            />
          ) : (
            <RentalList
              session={data}
              documents={view === "Documents"}
              onNew={() => setNewRental(true)}
              onOpen={rentalId => navigate(`/rental-handoff/${rentalId}`)}
            />
          )}
        </div>
        <footer className="r-legal">
          Metrocars Leasing Corp. · Private rental operations
        </footer>
      </ResourcePageFrame>
    </div>
  );
  // Invited shops use the existing rental-only session, not platform OAuth.
  // Claims/admin get the single Claims Desk shell; no second rental sidebar.
  return data?.actor && data.actor.role !== "shop" ? (
    <WhipLayout>{workspace}</WhipLayout>
  ) : (
    workspace
  );
}

function SharedSenderStatus({ session }: { session: RentalSession }) {
  const ready = session.sender
    ? session.sender.configured === true && session.sender.connected
    : session.settings.emailProviderReady === true &&
      !!session.settings.senderEmail;
  return (
    <div
      className={`r-sender-status ${ready ? "" : "r-sender-pending"}`}
      role="status"
    >
      <Mail size={15} aria-hidden="true" />
      <span>
        {ready
          ? "Packet copies go to renter + claim email"
          : "Shared email is not configured."}
        {!ready && (
          <small>
            {session.actor?.role === "admin"
              ? " Administrator: arrange shared sender setup before packet delivery."
              : " Ask your rental administrator to set up packet delivery."}
          </small>
        )}
      </span>
    </div>
  );
}
function ShopLogin({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const signIn = trpc.rentalHandoff.signIn.useMutation();
  const activate = trpc.rentalHandoff.activate.useMutation();
  const [token, setToken] = useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get("activate") ||
      new URLSearchParams(window.location.search).get("activate") ||
      ""
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (token) window.history.replaceState({}, "", "/rental-handoff");
  }, [token]);
  const submit = async () => {
    setError("");
    try {
      if (token) {
        if (password !== confirm)
          throw new Error("The passwords do not match.");
        await activate.mutateAsync({ token, password });
        window.history.replaceState({}, "", "/rental-handoff");
        setToken("");
      } else await signIn.mutateAsync({ email, password });
      setPassword("");
      setConfirm("");
      await onAuthenticated();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="r-login">
      <div className="r-page-heading">
        <div>
          <div className="r-login-brand">
            <img src={RENTAL_LOGO} alt="MetroCars Leasing" />
          </div>
          <h2>
            {token
              ? "Activate your shop account"
              : "Welcome to rental operations"}
          </h2>
          <p>Secure access for the people handling each handoff.</p>
        </div>
      </div>
      <Card
        title={token ? "Create your password" : "Shop sign-in"}
        detail={
          token
            ? "This private invitation belongs to one individual. Use a unique password with at least 12 characters."
            : "Use your individually invited shop account. No separate platform account is required."
        }
      >
        <form
          onSubmit={e => {
            e.preventDefault();
            void submit();
          }}
        >
          <ErrorNotice message={error} />
          {!token && (
            <Field
              label="Work email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          )}
          <Field
            label="Password"
            type="password"
            required
            minLength={token ? 12 : undefined}
            autoComplete={token ? "new-password" : "current-password"}
            value={password}
            onChange={e => setPassword(e.target.value)}
          />
          {token && (
            <Field
              label="Confirm password"
              type="password"
              required
              minLength={12}
              autoComplete="new-password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
            />
          )}
          <button
            type="submit"
            className="r-button r-primary"
            disabled={signIn.isPending || activate.isPending}
          >
            {signIn.isPending || activate.isPending
              ? "Signing in…"
              : token
                ? "Activate account"
                : "Sign in"}
          </button>
        </form>
        <div className="r-login-divider">Claims team</div>
        <button
          type="button"
          className="r-button"
          onClick={() => {
            try {
              window.location.href = getLoginUrl();
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Claims sign-in
        </button>
        {!token && (
          <p className="r-guidance">
            Need access or a password reset? Ask your rental administrator for
            individual account assistance.
          </p>
        )}
      </Card>
    </div>
  );
}
function RentalList({
  session,
  documents,
  onNew,
  onOpen,
}: {
  session: RentalSession;
  documents: boolean;
  onNew: () => void;
  onOpen: (id: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const records = trpc.rentalHandoff.list.useQuery({
    search,
    ...(status ? { status: status as RentalRow["status"] } : {}),
  });
  const rows = ((records.data || []) as RentalRow[]).filter(
    row => !documents || row.status !== "Scheduled"
  );
  return (
    <>
      <div className="r-page-heading">
        <div>
          <p className="r-eyebrow">RENTAL OPERATIONS</p>
          <h2>{documents ? "Rental documents" : "Rentals"}</h2>
          <p>
            {documents
              ? "Find a rental to view, print, download or resend its saved packets."
              : "Schedule rentals and keep every handoff moving."}
          </p>
        </div>
        {!documents && session.actor?.role !== "shop" && (
          <button type="button" className="r-button r-primary" onClick={onNew}>
            <Plus size={18} />
            New rental
          </button>
        )}
      </div>
      {session.launchGaps.length > 0 && (
        <div className="r-launch-note">
          <ShieldCheck size={20} />
          <div>
            <strong>Launch setup is still pending</strong>
            <p>{session.launchGaps.join(" ")}</p>
            <small>
              Draft preparation is available. Handoff completion remains
              blocked.
            </small>
          </div>
        </div>
      )}
      <Card title={documents ? "Saved rental packets" : "All rentals"}>
        <div className="r-search">
          <Search size={19} />
          <input
            aria-label="Search rentals"
            placeholder="Search renter, claim, plate or last six of either VIN"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {(search || status) && (
          <button
            type="button"
            className="r-text-button"
            onClick={() => {
              setSearch("");
              setStatus("");
            }}
          >
            Clear search & filters
          </button>
        )}
        <div className="r-filters" aria-label="Rental status filter">
          {["", "Scheduled", "Out", "Returned", "Closed"].map(value => (
            <button
              type="button"
              key={value}
              aria-pressed={status === value}
              className={`r-chip ${status === value ? "r-chip-active" : ""}`}
              onClick={() => setStatus(value)}
            >
              {value || "All statuses"}
            </button>
          ))}
        </div>
        <ErrorNotice message={records.error?.message} />
        {records.isLoading ? (
          <p role="status">Loading rentals…</p>
        ) : !rows.length ? (
          <Empty
            title={
              search || status
                ? "No matching rentals"
                : documents
                  ? "No completed packets yet"
                  : "No rentals yet"
            }
          >
            {search || status
              ? "Try a different name, claim number or last six VIN digits."
              : session.actor?.role === "shop"
                ? "Claims will schedule rentals for your assigned locations. Only your location’s records are shown."
                : "Schedule the customer at a real Total Recon location. The shop can assign the rental vehicle at pickup."}
          </Empty>
        ) : (
          <div className="r-rental-list">
            {rows.map(row => {
              const v = session.vehicles.find(v => v.id === row.vehicleId);
              return (
                <button
                  type="button"
                  className="r-rental-row"
                  key={row.id}
                  onClick={() => onOpen(row.id)}
                >
                  <div className="r-row-name">
                    <span className="r-avatar">
                      <Car size={20} />
                    </span>
                    <div>
                      <strong>{row.draft.renterName}</strong>
                      <span>
                        Claim {row.draft.claimNumber || "Not entered"}
                      </span>
                    </div>
                  </div>
                  <div>
                    <strong>
                      {v?.isDemo ? "DEMO ONLY · " : ""}
                      {v?.ymm || "Vehicle not assigned"}
                    </strong>
                    <span>
                      Rental VIN …{v?.vin.slice(-6) || "—"} · {v?.plate || "—"}
                    </span>
                    <span>
                      Renter VIN …{row.draft.renterVehicleVin.slice(-6) || "—"}
                    </span>
                  </div>
                  <div>
                    <strong>
                      {session.locations.find(l => l.id === row.locationId)
                        ?.name || "No location"}
                    </strong>
                    <span>{dateDisplay(row.draft.scheduledPickup)}</span>
                  </div>
                  <div>
                    <span
                      className={`r-status r-status-${row.status.toLowerCase()}`}
                    >
                      {row.status}
                    </span>
                    <span>
                      {row.draft.election
                        ? `Option ${row.draft.election}`
                        : "Protection pending"}
                    </span>
                  </div>
                  <ArrowRight size={18} />
                </button>
              );
            })}
          </div>
        )}
      </Card>
    </>
  );
}
function Fleet({
  session,
  onAdmin,
}: {
  session: RentalSession;
  onAdmin: () => void;
}) {
  return (
    <>
      <div className="r-page-heading">
        <div>
          <p className="r-eyebrow">LIVE INVENTORY</p>
          <h2>Rental vehicles</h2>
          <p>
            Accessible locations and the shared UNASSIGNED pool. Sheet pickups
            require a fresh Available check.
          </p>
        </div>
        {session.actor?.role === "admin" && (
          <button
            type="button"
            className="r-button r-primary"
            onClick={onAdmin}
          >
            <Plus size={18} />
            Manage inventory
          </button>
        )}
      </div>
      {!session.vehicles.length ? (
        <Card title="Vehicle inventory">
          <Empty title="No vehicles configured">
            An administrator must add real locations and vehicles in Settings
            before a rental can be scheduled.
          </Empty>
        </Card>
      ) : (
        <div className="r-fleet-grid">
          {session.vehicles.map(v => (
            <Card key={v.id} title={v.ymm}>
              <div className="r-fleet-car">
                <Car size={68} strokeWidth={1.25} />
              </div>
              <span
                className={`r-status ${v.status === "Out" ? "r-status-out" : "r-status-returned"}`}
              >
                {v.isDemo
                  ? "DEMO ONLY"
                  : v.assigned && v.status !== "Out"
                    ? "Reserved"
                    : v.status}
              </span>
              {v.isDemo && (
                <p className="r-guidance">
                  Fictional app-only vehicle. Drafts allowed; final pickup and
                  packet email disabled.
                </p>
              )}
              {v.source === "sheet" && (
                <p className="r-guidance">
                  Sheet linked · {v.sourceStatus}
                  {v.sourceLocationIssue
                    ? " · Unknown source location — staff review"
                    : ""}
                  {v.pickupEligible === false
                    ? " · Not cleared for new pickup"
                    : ""}
                </p>
              )}
              <dl>
                <dt>Location</dt>
                <dd>
                  {session.locations.find(l => l.id === v.locationId)?.name ||
                    "UNASSIGNED"}
                </dd>
                <dt>VIN</dt>
                <dd>{v.vin}</dd>
                <dt>Plate</dt>
                <dd>{v.plate}</dd>
                <dt>Last odometer</dt>
                <dd>{v.lastOdometer.toLocaleString()} mi</dd>
                {v.renterName && (
                  <>
                    <dt>Renter</dt>
                    <dd>{v.renterName}</dd>
                  </>
                )}
              </dl>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
function NewRental({
  session,
  onCreated,
  onCancel,
}: {
  session: RentalSession;
  onCreated: (id: number) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(emptyRentalDraft);
  const [vehicleMode, setVehicleMode] = useState<
    "inventory" | "manual" | "later"
  >("later");
  const [manualVehicle, setManualVehicle] = useState<ManualRentalVehicle>({
    ymm: "",
    vin: "",
    plate: "",
    lastOdometer: 0,
  });
  const [error, setError] = useState("");
  const create = trpc.rentalHandoff.create.useMutation();
  const vehicleReady =
    vehicleMode === "manual"
      ? /^(?:19|20)\d{2}\s+\S+\s+\S.*$/.test(manualVehicle.ymm.trim()) &&
        /^[A-HJ-NPR-Z0-9]{17}$/.test(manualVehicle.vin) &&
        Number.isInteger(manualVehicle.lastOdometer) &&
        manualVehicle.lastOdometer >= 0 &&
        manualVehicle.lastOdometer <= 2000000
      : vehicleMode === "later" || draft.vehicleId > 0;
  const ready =
    !!draft.renterName.trim() && draft.locationId > 0 && vehicleReady;
  const prerequisites = schedulingIssues(draft, vehicleMode, manualVehicle);
  return (
    <>
      <HandoffHeading draft={draft} session={session} />
      <Stepper step={1} onChange={() => {}} initialOnly />
      <div className="r-two-column">
        <div id="rental-step-content">
          <p className="r-guidance">
            New setup is not yet saved. Enter renter name and location, then
            select Schedule & continue. The rental vehicle can be assigned at
            pickup. All subsequent changes autosave.
          </p>
          <ErrorNotice message={error} />
          <div
            id="rental-scheduling-prerequisites"
            className="rental-requirements"
            role="status"
            aria-live="polite"
          >
            <strong>
              {prerequisites.length
                ? "Before you can schedule"
                : "Ready to schedule"}
            </strong>
            {prerequisites.length ? (
              <ul>
                {prerequisites.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : (
              <p>
                The rental vehicle can still be assigned at pickup. Scheduling
                does not complete a handoff or email a packet.
              </p>
            )}
          </div>
          <Details
            draft={draft}
            update={next => setDraft(next)}
            locations={session.locations}
            vehicles={session.vehicles}
            vehicleMode={vehicleMode}
            onVehicleModeChange={mode => {
              setVehicleMode(mode);
              if (mode !== "inventory") setDraft({ ...draft, vehicleId: 0 });
            }}
            manualVehicle={manualVehicle}
            onManualVehicleChange={setManualVehicle}
          />
        </div>
        <Summary
          draft={draft}
          locations={session.locations}
          vehicles={session.vehicles}
        />
      </div>
      <div className="r-sticky-footer">
        <span className="r-save-status rental-schedule-status">
          Not scheduled yet
        </span>
        <div className="r-actions">
          <button type="button" className="r-button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="r-button r-primary"
            disabled={!ready || create.isPending}
            aria-describedby="rental-scheduling-prerequisites"
            onClick={async () => {
              setError("");
              try {
                const result = await create.mutateAsync({
                  draft,
                  ...(vehicleMode === "manual"
                    ? { vehicle: manualVehicle }
                    : {}),
                });
                await onCreated(result.id);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            {create.isPending ? "Scheduling…" : "Schedule & continue"}
            <ArrowRight size={16} />
          </button>
        </div>
      </div>
    </>
  );
}
function ExistingRental({
  id,
  session,
  onHome,
}: {
  id: number;
  session: RentalSession;
  onHome: () => void;
}) {
  const record = trpc.rentalHandoff.get.useQuery({ id }, { retry: false });
  const [editorEpoch, setEditorEpoch] = useState(0);
  if (record.isLoading) return <p role="status">Loading rental…</p>;
  if (record.error || !record.data)
    return (
      <Card title="Rental unavailable">
        <ErrorNotice
          message={
            record.error?.message ||
            "This record is not available to your account."
          }
        />
        <button type="button" className="r-button" onClick={onHome}>
          Back to rentals
        </button>
      </Card>
    );
  return (
    <RentalEditor
      key={`${id}-${record.data.activePacketId || "draft"}-${record.data.status}-${editorEpoch}`}
      record={record.data as RentalRecord}
      session={session}
      refresh={() => record.refetch()}
      onAssigned={async () => {
        await record.refetch();
        setEditorEpoch(value => value + 1);
      }}
      onHome={onHome}
    />
  );
}
function RentalEditor({
  record,
  session,
  refresh,
  onHome,
  onAssigned,
}: {
  record: RentalRecord;
  session: RentalSession;
  refresh: () => Promise<unknown>;
  onAssigned: () => Promise<void>;
  onHome: () => void;
}) {
  const save = trpc.rentalHandoff.save.useMutation();
  const uploadMutation = trpc.rentalHandoff.upload.useMutation();
  const supportMutation = trpc.rentalHandoff.uploadSupport.useMutation();
  const complete = trpc.rentalHandoff.complete.useMutation();
  const version = trpc.rentalHandoff.newVersion.useMutation();
  const locked =
    !!(record.status === "Out" && record.activePacketId) ||
    record.status === "Returned" ||
    record.status === "Closed";
  const autosave = useRentalAutosave({
    id: record.id,
    initialDraft: record.draft,
    initialRevision: record.revision,
    locked,
    save: async input => {
      const result = await save.mutateAsync(input);
      await refresh();
      return result;
    },
  });
  const [step, setStep] = useState(
    !locked && (session.actor?.role === "shop" || !record.draft.vehicleId)
      ? 2
      : locked
        ? 5
        : 1
  );
  const [returning, setReturning] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const navigationLock = useRef(false);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [focusEpoch, setFocusEpoch] = useState(0);
  const [reason, setReason] = useState("");
  const [localAssetCutoff, setLocalAssetCutoff] = useState(0);
  const requestId = useRef<string | null>(null);
  const d = autosave.draft;
  const demoVehicle =
    session.vehicles.find(v => v.id === d.vehicleId)?.isDemo === true;
  const returnTimeState = useRef(
    hasExplicitReturnTime(
      record.draft,
      session.locations.find(l => l.id === record.draft.locationId)?.timezone ||
        "America/New_York"
    )
  );
  const assetCutoff = Math.max(
    localAssetCutoff,
    0,
    ...record.audit
      .filter(event =>
        ["version.open", "signature.invalidate"].includes(event.action || "")
      )
      .map(event =>
        Number(
          (event.detail as { assetCutoffId?: number } | undefined)
            ?.assetCutoffId || 0
        )
      )
  );
  const vehicleAssetCutoff = Math.max(
    0,
    ...record.audit
      .filter(event => event.action === "vehicle.assign")
      .map(event =>
        Number((event.detail as { assetCutoffId?: number })?.assetCutoffId || 0)
      )
  );
  const currentAssets = record.assets.filter(
    asset =>
      !(
        asset.id <= vehicleAssetCutoff &&
        ([...PICKUP_EVIDENCE_KINDS, "extra"] as readonly string[]).includes(
          asset.kind
        )
      ) &&
      !(
        (asset.kind.endsWith("Signature") ||
          ["signedPayment", "coverageConfirmation"].includes(asset.kind)) &&
        asset.id <= assetCutoff
      )
  );
  const missing = handoffMissing(
    d,
    currentAssets,
    Date.now(),
    session.locations.find(l => l.id === d.locationId)?.timezone ||
      "America/New_York",
    session.settings.forceInkForRenter || false
  );
  const issueGroups = groupHandoffIssues(missing);
  const currentIssues =
    issueGroups.find(group => group.step === step)?.issues || [];
  useEffect(() => {
    if (!focusEpoch) return;
    stepHeading.current?.focus({ preventScroll: true });
    stepHeading.current?.scrollIntoView?.({ block: "start", behavior: "auto" });
  }, [step, focusEpoch]);
  const change = (next: RentalDraft) => {
    requestId.current = null;
    const materiallyChanged = Object.keys(next).some(
      key =>
        !["staffNote", "claimEmail"].includes(key) &&
        JSON.stringify(next[key as keyof RentalDraft]) !==
          JSON.stringify(d[key as keyof RentalDraft])
    );
    if (
      materiallyChanged &&
      record.assets.some(
        asset =>
          asset.kind.endsWith("Signature") || asset.kind === "signedPayment"
      )
    )
      setLocalAssetCutoff(Math.max(0, ...record.assets.map(asset => asset.id)));
    autosave.update(next);
  };
  const upload: UploadAsset = async (kind, base64, signerName) => {
    if (!locked || kind.startsWith("return")) {
      if (!locked) await autosave.flush();
      await uploadMutation.mutateAsync({
        id: record.id,
        kind,
        base64,
        ...(signerName
          ? { signerName }
          : kind === "signedPayment"
            ? { signerName: d.payment.cardholderName }
            : kind === "coverageConfirmation"
              ? { signerName: d.insurance.verifiedBy }
              : {}),
      });
      await refresh();
    }
  };
  const uploadSupport: UploadRentalSupport = async (kind, base64, fileName) => {
    if (["Returned", "Closed"].includes(record.status)) return;
    if (!locked) await autosave.flush();
    await supportMutation.mutateAsync({
      id: record.id,
      kind,
      base64,
      fileName,
    });
    await refresh();
  };
  const props = {
    draft: d,
    update: change,
    disabled: locked || busy || navigating,
    locations: session.locations,
    vehicles: session.vehicles,
    assets: currentAssets,
    forceInkForRenter: session.settings.forceInkForRenter || false,
    upload,
    returnTimeState,
  };
  const move = async (target: number) => {
    if (navigationLock.current || busy || target < 1 || target > 5) return;
    if (target === step) {
      setFocusEpoch(value => value + 1);
      return;
    }
    navigationLock.current = true;
    setNavigating(true);
    setError("");
    try {
      if (!locked) await autosave.flush();
      setStep(target);
      setFocusEpoch(value => value + 1);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      navigationLock.current = false;
      setNavigating(false);
    }
  };
  const done = async () => {
    setBusy(true);
    setError("");
    try {
      const revision = await autosave.flush();
      requestId.current ||= createReceiptRequestKey();
      const result = await complete.mutateAsync({
        id: record.id,
        revision,
        requestId: requestId.current,
      });
      setNotice(
        `Packet saved and locked. Email delivery: ${result.emailStatus}.`
      );
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  if (returning)
    return (
      <ReturnFlow
        record={record}
        session={session}
        upload={upload}
        refresh={refresh}
        onBack={() => setReturning(false)}
      />
    );
  return (
    <>
      <HandoffHeading draft={d} session={session} />
      <div className="r-handoff-meta">
        <span className={`r-status r-status-${record.status.toLowerCase()}`}>
          {record.status}
        </span>
        <span>
          Rental #{record.id} · Revision {autosave.revision.current}
        </span>
        <button
          type="button"
          className="r-text-button"
          onClick={async () => {
            try {
              if (!locked) await autosave.flush();
              onHome();
            } catch (e) {
              setError(errorMessage(e));
            }
          }}
        >
          Back to rentals
        </button>
      </div>
      <Stepper
        step={step}
        onChange={target => void move(target)}
        disabled={busy || navigating}
        issues={locked ? undefined : missing}
        locked={locked}
      />
      <ErrorNotice message={error} />
      <ErrorNotice message={autosave.error} />
      {demoVehicle && (
        <div className="r-launch-note" role="status">
          <div>
            <strong>DEMO ONLY — fictional vehicle</strong>
            <p>
              This draft can be used for a walkthrough. Final pickup completion
              and all packet email are disabled; this is not real vehicle
              identification.
            </p>
          </div>
        </div>
      )}
      {autosave.state === "conflict" && (
        <div className="r-actions">
          <p>
            Another user changed this record. Your local edits have not
            overwritten their changes. Reload the latest record before editing
            again.
          </p>
          <button
            type="button"
            className="r-button"
            onClick={() => {
              if (
                window.confirm(
                  "Discard your unsaved local edits and reload the latest record?"
                )
              )
                window.location.reload();
            }}
          >
            Reload latest record
          </button>
        </div>
      )}
      {autosave.state === "error" && (
        <button
          type="button"
          className="r-button"
          onClick={() => void autosave.retry().catch(() => {})}
        >
          Retry saving draft
        </button>
      )}
      {notice && (
        <p className="r-success" role="status">
          {notice}
        </p>
      )}
      {locked && (
        <div className="r-lock-note">
          <ShieldCheck size={19} />
          <p>
            The signed record is locked. Original packets are never overwritten.
            {session.actor?.role !== "shop" && record.status === "Out"
              ? " To correct it, open an audited replacement version below."
              : ""}
          </p>
        </div>
      )}
      <div className="r-two-column">
        <div
          id="rental-step-content"
          className="r-form-stack"
          aria-busy={navigating}
        >
          <h2 ref={stepHeading} tabIndex={-1} className="rental-step-heading">
            Step {step} of 5 · {rentalSteps[step - 1]}
          </h2>
          {!locked && step < 5 && (
            <div className="rental-requirements">
              {currentIssues.length ? (
                <details key={step}>
                  <summary>
                    {currentIssues.length}{" "}
                    {currentIssues.length === 1 ? "item needs" : "items need"}{" "}
                    attention before handoff completion
                  </summary>
                  {step === 1 && session.actor?.role === "shop" && (
                    <p>
                      Details are read-only for shop staff. Ask Claims to
                      correct these items.
                    </p>
                  )}
                  <ul>
                    {currentIssues.map(item => (
                      <li key={item.message}>{item.message}</li>
                    ))}
                  </ul>
                </details>
              ) : (
                <p>
                  No missing requirements in this step. All steps and launch
                  checks are verified again before completion.
                </p>
              )}
              <button
                type="button"
                className="r-text-button"
                disabled={busy || navigating}
                onClick={() => void move(5)}
              >
                Review all handoff requirements
              </button>
            </div>
          )}
          {step === 1 && (
            <>
              <Details
                {...props}
                disabled={
                  locked || busy || navigating || session.actor?.role === "shop"
                }
                supportAssets={record.assets}
                uploadSupport={uploadSupport}
                supportDisabled={
                  busy || ["Returned", "Closed"].includes(record.status)
                }
              />
              <AppointmentReminders
                id={record.id}
                actor={session.actor!}
                beforeSave={() =>
                  locked ? Promise.resolve() : autosave.flush()
                }
              />
            </>
          )}
          {step === 2 && (
            <>
              {!d.vehicleId && !locked && (
                <PickupVehicleAssignment
                  id={record.id}
                  locationId={d.locationId}
                  vehicles={session.vehicles}
                  disabled={busy}
                  beforeAssign={() => autosave.flush()}
                  onAssigned={onAssigned}
                />
              )}
              <Pickup {...props} />
            </>
          )}
          {step === 3 && <Protection {...props} />}
          {step === 4 && <Signatures {...props} />}
          {step === 5 && (
            <>
              <Card
                title="Handoff readiness"
                detail="Every required item is checked before the signed packet can be issued."
              >
                {locked ? (
                  <p className="r-success">
                    <CheckCircle2 size={18} />
                    The packet is saved. Use the existing PDF actions below.
                  </p>
                ) : (
                  <>
                    {missing.length ? (
                      <div id="rental-packet-requirements">
                        <p>
                          {missing.length} required items remain. Select an item
                          to open its step.
                        </p>
                        {issueGroups
                          .filter(group => group.issues.length)
                          .map(group => (
                            <section
                              key={group.step}
                              className="rental-readiness-group"
                              aria-label={`${group.name} requirements`}
                            >
                              <h3>
                                Step {group.step} · {group.name} (
                                {group.issues.length})
                              </h3>
                              {group.step === 1 &&
                                session.actor?.role === "shop" && (
                                  <p>
                                    Ask Claims to correct these read-only
                                    details.
                                  </p>
                                )}
                              <ul className="r-missing">
                                {group.issues.map(item => (
                                  <li key={item.message}>
                                    <button
                                      type="button"
                                      disabled={busy || navigating}
                                      onClick={() => void move(group.step)}
                                    >
                                      <span>
                                        Step {group.step} · {item.message}
                                      </span>
                                      <ArrowRight
                                        size={14}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            </section>
                          ))}
                      </div>
                    ) : (
                      <p className="r-success">
                        Required handoff fields and evidence are ready.
                      </p>
                    )}
                    {session.launchGaps.length > 0 && (
                      <div className="r-launch-note">
                        <div>
                          <strong>Administrator launch requirements</strong>
                          <ul>
                            {session.launchGaps.map(gap => (
                              <li key={gap}>{gap}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                    <button
                      type="button"
                      className="r-button r-primary"
                      aria-describedby="rental-completion-guidance"
                      disabled={
                        busy ||
                        navigating ||
                        demoVehicle ||
                        !!missing.length ||
                        !!session.launchGaps.length ||
                        autosave.state === "conflict" ||
                        autosave.state === "error"
                      }
                      onClick={() => void done()}
                    >
                      {busy
                        ? "Issuing packet…"
                        : "Complete handoff & email packet"}
                    </button>
                    <p id="rental-completion-guidance" className="r-guidance">
                      {missing.length > 0 &&
                        "Complete the required items listed above. "}
                      {session.launchGaps.length > 0 &&
                        "Administrator launch requirements must also be resolved. "}
                      {demoVehicle &&
                        "Demo vehicles cannot be released or emailed. "}
                      {["conflict", "error"].includes(autosave.state) &&
                        "Resolve the draft save issue before completing. "}
                      Completion saves and locks the signed packet, generates
                      the printable PDF and attempts actual email delivery. A
                      failed email does not unlock or regenerate the packet.
                    </p>
                  </>
                )}
              </Card>
              <PacketHistory record={record} refresh={refresh} />
              {record.status === "Out" && record.activePacketId && (
                <Card title="Process vehicle return">
                  <p>
                    Compare pickup and return values, capture return evidence
                    and generate the return copy.
                  </p>
                  <button
                    type="button"
                    className="r-button r-primary"
                    onClick={() => setReturning(true)}
                  >
                    Start return
                    <ArrowRight size={16} />
                  </button>
                </Card>
              )}
              {["Returned", "Closed"].includes(record.status) && (
                <button
                  type="button"
                  className="r-button"
                  onClick={() => setReturning(true)}
                >
                  View return & charges
                </button>
              )}
              {record.status === "Out" &&
                record.activePacketId &&
                session.actor?.role !== "shop" && (
                  <Card
                    title="Create an audited correction"
                    detail="The original PDF is retained. Replacement versions require new signatures and evidence."
                  >
                    <Field
                      label="Reason for correction"
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                    />
                    <button
                      type="button"
                      className="r-button"
                      disabled={busy || !reason.trim()}
                      onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          await version.mutateAsync({
                            id: record.id,
                            revision: record.revision,
                            reason,
                          });
                          await refresh();
                        } catch (e) {
                          setError(errorMessage(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Open replacement version
                    </button>
                  </Card>
                )}
              <AuditHistory record={record} />
            </>
          )}
        </div>
        <Summary
          draft={d}
          locations={session.locations}
          vehicles={session.vehicles}
        />
      </div>
      <div className="r-sticky-footer">
        <div className="rental-footer-context">
          <span
            className={`r-save-status ${autosave.state === "error" || autosave.state === "conflict" ? "r-save-error" : ""}`}
            role="status"
          >
            {locked
              ? "Signed packet locked"
              : {
                  saved: "All changes saved",
                  unsaved: "Unsaved changes…",
                  saving: "Saving changes…",
                  error: "Save failed — retry needed",
                  conflict: "Save conflict — reload needed",
                }[autosave.state]}
          </span>
          {!locked && (
            <span className="text-xs text-muted-foreground">
              {navigating
                ? "Saving before changing steps…"
                : missing.length
                  ? `${missing.length} handoff requirements remain`
                  : "Handoff requirements ready"}
            </span>
          )}
        </div>
        <div className="r-actions">
          <button
            type="button"
            className="r-button"
            disabled={step === 1 || busy || navigating}
            onClick={() => void move(step - 1)}
          >
            <ArrowLeft size={16} />
            Back
          </button>
          {step < 5 && (
            <button
              type="button"
              className="r-button r-primary"
              disabled={
                busy ||
                navigating ||
                autosave.state === "conflict" ||
                autosave.state === "error"
              }
              onClick={() => void move(step + 1)}
            >
              Continue to {rentalSteps[step]}
              <ArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
function HandoffHeading({
  draft,
  session,
}: {
  draft: RentalDraft;
  session: RentalSession;
}) {
  const location = session.locations.find(l => l.id === draft.locationId);
  return (
    <div className="r-page-heading r-handoff-heading">
      <div>
        <h2>Rental handoff</h2>
        <p className="r-handoff-context">
          <strong>{draft.renterName || "New rental"}</strong>
          {" | "}Claim {draft.claimNumber || "not entered"}
          {" | "}
          {location?.name || "Choose pickup location"}
          {" | "}Pickup{" "}
          {rentalDateDisplay(
            draft.scheduledPickup,
            location?.timezone || "America/New_York"
          )}
        </p>
      </div>
    </div>
  );
}
function Stepper({
  step,
  onChange,
  disabled = false,
  initialOnly = false,
  issues,
  locked = false,
}: {
  step: number;
  onChange: (step: number) => void;
  disabled?: boolean;
  initialOnly?: boolean;
  issues?: HandoffIssue[];
  locked?: boolean;
}) {
  const groups = groupHandoffIssues(issues || []);
  return (
    <nav
      className="r-stepper"
      aria-label="Rental handoff steps"
      aria-busy={disabled}
    >
      <div className="r-mobile-progress" aria-live="polite" aria-atomic="true">
        <span>
          Step {step} of 5 • {rentalSteps[step - 1]}
        </span>
      </div>
      <ol>
        {rentalSteps.map((name, i) => {
          const count = i < 4 ? groups[i].issues.length : issues?.length || 0;
          const status = initialOnly
            ? i === 0
              ? "Start here"
              : "Schedule first"
            : locked
              ? "View saved record"
              : issues === undefined
                ? "Open step"
                : i === 4
                  ? "Review & issue"
                  : count
                    ? `${count} to resolve`
                    : "Requirements ready";
          return (
            <li key={name} className={i + 1 === step ? "r-step-current" : ""}>
              <button
                type="button"
                aria-current={i + 1 === step ? "step" : undefined}
                aria-label={`Step ${i + 1} · ${name} · ${status}`}
                aria-controls="rental-step-content"
                disabled={disabled || (initialOnly && i > 0)}
                onClick={() => onChange(i + 1)}
              >
                <span aria-hidden="true">{i + 1}</span>
                <span className="rental-step-copy">
                  {name}
                  <small>{status}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="rental-step-hint">
        {initialOnly
          ? "Schedule the rental to unlock the remaining steps."
          : locked
            ? "Read-only signed record. Saved PDF and return actions are in Packet."
            : "You can move between steps. Requirements remain pending until resolved; Continue does not issue or email a packet."}
      </p>
    </nav>
  );
}
function PacketHistory({
  record,
  refresh,
}: {
  record: RentalRecord;
  refresh: () => Promise<unknown>;
}) {
  const resend = trpc.rentalHandoff.resend.useMutation();
  const requests = useRef<Record<number, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const deliveryUncertain = record.emails.some(
    email =>
      /uncertain|pending/i.test(email.status) ||
      /uncertain|reconcile before resend/i.test(email.error || "")
  );
  return (
    <Card
      title="Saved packets & delivery"
      detail="View, print and download the already-issued version. These actions never create a new packet."
    >
      <ErrorNotice message={error} />
      {deliveryUncertain && (
        <div className="r-error" role="alert">
          A previous email delivery has an uncertain result. Ask your rental
          administrator to reconcile the delivery before requesting another
          send, to avoid duplicate emails.
        </div>
      )}
      {notice && (
        <p role="status" className="r-success">
          {notice}
        </p>
      )}
      {!record.packets.length ? (
        <Empty title="No packet issued yet">
          Complete the handoff to generate the signed rental packet.
        </Empty>
      ) : (
        record.packets.map(packet => (
          <div className="r-packet" key={packet.id}>
            <div>
              <strong>
                {packet.kind === "return" ? "Return copy" : "Pickup packet"} ·
                Version {packet.version}
              </strong>
              <p>{dateDisplay(packet.createdAt)}</p>
            </div>
            <PacketLinks url={packet.url} />
            <button
              type="button"
              className="r-button"
              disabled={resend.isPending || deliveryUncertain}
              onClick={async () => {
                setError("");
                try {
                  requests.current[packet.id] ||= createReceiptRequestKey();
                  const result = await resend.mutateAsync({
                    packetId: packet.id,
                    requestId: requests.current[packet.id],
                  });
                  if (result.status !== "pending")
                    delete requests.current[packet.id];
                  setNotice(`Email delivery: ${result.status}.`);
                  await refresh();
                } catch (e) {
                  setError(errorMessage(e));
                }
              }}
            >
              Resend email
            </button>
          </div>
        ))
      )}
      {record.emails.length > 0 && (
        <div className="r-email-log">
          <h3>Email delivery log</h3>
          {record.emails.map((email, i) => (
            <div key={email.id || i}>
              <span className={email.status === "sent" ? "r-teal" : ""}>
                {email.status}
              </span>
              {email.recipient && <span>{email.recipient}</span>}
              <span>{dateDisplay(email.sentAt || email.createdAt)}</span>
              {email.error && <span>{email.error}</span>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
function AuditHistory({ record }: { record: RentalRecord }) {
  return (
    <Card title="Record audit log">
      <details>
        <summary>
          Show who changed this record and when ({record.audit.length})
        </summary>
        <div className="r-audit">
          {record.audit.map((event, i) => (
            <div key={event.id || i}>
              <strong>{event.action || event.what || "Record update"}</strong>
              <span>
                {event.actorName || event.actorKey || "Recorded user"} ·{" "}
                {dateDisplay(event.createdAt)}
              </span>
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}
