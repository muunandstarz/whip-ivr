// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({ user: { id: 123, role: "admin", handlerProfileId: null } as any,
  loading: false, preview: null as any, accessLoading: false, error: false,
  access: { viewerId: 123, effectiveHandlerId: null, isImpersonating: false, allowed: true } as any,
  query: vi.fn(), builder: vi.fn(), renderer: vi.fn(),
}));
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ user: fixture.user, loading: fixture.loading }) }));
vi.mock("@/contexts/ImpersonationContext", () => ({ useImpersonation: () => ({ impersonating: fixture.preview, isImpersonating: !!fixture.preview }) }));
vi.mock("@/components/WhipLayout", () => ({ default: ({ children }: any) => fixture.user ? React.createElement("div", null, children) : React.createElement("div", null, "Sign in") }));
vi.mock("@/components/CertificateNavigation", () => ({ default: () => React.createElement("nav", null, "COI destinations") }));
vi.mock("@/components/AcordCertificateBuilder", () => ({ default: (props: any) => { fixture.builder(props); return React.createElement("section", null, "Certificate builder"); } }));
vi.mock("@/pages/DocGenerator", () => ({ UnifiedCOITab: (props: any) => { fixture.renderer(props); return React.createElement("section", { "data-native-renderer": true }, "Native form"); } }));
vi.mock("@/lib/trpc", () => ({ trpc: { kb: { originalMetroCarsCoiAccess: { useQuery: (input: any, options: any) => {
  fixture.query(input, options); return { data: fixture.access, isLoading: fixture.accessLoading, isError: fixture.error };
} } } } }));
vi.mock("wouter", () => ({ Link: ({ href, children, ...props }: any) => React.createElement("a", { href, ...props }, children) }));
import AcordCOI from "./AcordCOI";
import LegacyMetroCarsCOI from "./LegacyMetroCarsCOI";
let root: Root, container: HTMLDivElement;
async function render(Page: typeof AcordCOI) { await act(async () => { root.render(React.createElement(Page)); }); }
beforeEach(() => {
  vi.stubGlobal("React", React); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.assign(fixture, { user: { id: 123, role: "admin", handlerProfileId: null }, loading: false, preview: null,
    accessLoading: false, error: false, access: { viewerId: 123, effectiveHandlerId: null, isImpersonating: false, allowed: true } });
  for (const mock of [fixture.query, fixture.builder, fixture.renderer]) mock.mockClear();
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => { root.unmount(); }); container.remove(); vi.unstubAllGlobals(); });
describe("Klutch advisory workspace", () => {
  it.each([{ role: "admin", handlerProfileId: null }, { role: "user", handlerProfileId: 2 }, { role: "user", handlerProfileId: 7 }, { role: "user", handlerProfileId: null }])("renders its builder for all authenticated staff: %j", async user => {
    fixture.user = { id: 44, ...user };
    await render(AcordCOI);
    expect(container.querySelector("h1")?.textContent).toBe("Klutch COIs");
    expect(container.textContent).toContain("Management/Admin Only — advisory audience");
    expect(container.textContent).toContain("accessible to all authenticated staff");
    expect(fixture.builder).toHaveBeenLastCalledWith(expect.objectContaining({ allowedPresets: ["klutch-fl-uber-black", "klutch-minimum"] }));
    expect(fixture.builder.mock.calls.at(-1)?.[0]).not.toHaveProperty("lockedPreset");
  });
});
describe("Native MetroCars page server authorization", () => {
  it("shows its exact label/audience and red warning to native administrators, retaining only the native MetroCars renderer", async () => {
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("h1")?.textContent).toBe("Native MetroCars COI");
    expect(container.textContent).toContain("Liability Only");
    expect(container.querySelector("p.text-red-600")?.textContent).toBe("Use only as permitted.");
    expect(container.querySelector("[data-native-renderer]")).not.toBeNull();
    expect(fixture.renderer).toHaveBeenLastCalledWith({ carrierMode: "metrocars" });
    expect(fixture.query).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.objectContaining({ enabled: true }));
    expect(container.textContent).not.toMatch(/owner-only|Owner Review Only/);
  });
  it.each([2, 90002, 330001])("allows authenticated Liability profile %s only with its matching server response", async handlerProfileId => {
    fixture.user = { id: 44, role: "user", handlerProfileId };
    fixture.access = { viewerId: 44, effectiveHandlerId: handlerProfileId, isImpersonating: false, allowed: true };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).not.toBeNull();
  });
  it.each([2, 90002, 330001])("allows matching effective Liability preview %s and refuses cached native-admin access on preview switch", async id => {
    await render(LegacyMetroCarsCOI);
    fixture.preview = { id };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    fixture.access = { viewerId: 123, effectiveHandlerId: id, isImpersonating: true, allowed: true };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).not.toBeNull();
    expect(fixture.query).toHaveBeenLastCalledWith({ previewHandlerId: id }, expect.objectContaining({ enabled: true }));
    fixture.preview = { id: 7 };
    fixture.access = { viewerId: 123, effectiveHandlerId: 7, isImpersonating: true, allowed: true };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    fixture.preview = null;
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
  });
  it.each([{ allowed: false }, { viewerId: 999 }, { effectiveHandlerId: 2 }, { isImpersonating: true }])("fails closed for a denied or identity-mismatched capability %j", async change => {
    fixture.access = { ...fixture.access, ...change };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    expect(container.querySelector("p.text-red-600")?.textContent).toBe("Use only as permitted.");
  });
  it("never grants an ordinary non-Liability handler access even when a forged client response says allowed", async () => {
    fixture.user = { id: 44, role: "user", handlerProfileId: 7 };
    fixture.access = { viewerId: 44, effectiveHandlerId: 7, isImpersonating: false, allowed: true };
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
  });
  it("blocks unavailable/error capabilities and waits for authorization before rendering a form", async () => {
    fixture.accessLoading = true;
    await render(LegacyMetroCarsCOI);
    expect(container.textContent).toContain("Loading certificate workspace");
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    fixture.accessLoading = false; fixture.error = true;
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    fixture.error = false; fixture.access = undefined;
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
  });
  it("requires authentication and disables the server query while logged out", async () => {
    fixture.user = null;
    await render(LegacyMetroCarsCOI);
    expect(container.querySelector("[data-native-renderer]")).toBeNull();
    expect(fixture.query).toHaveBeenLastCalledWith({ previewHandlerId: null }, expect.objectContaining({ enabled: false }));
  });
});
