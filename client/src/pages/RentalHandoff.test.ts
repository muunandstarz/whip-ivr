// @vitest-environment happy-dom
// @vitest-environment-options {"happyDOM":{"settings":{"disableIframePageLoading":true}}}
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  emptyRentalDraft,
  DEFAULT_RENTAL_RATES,
  PICKUP_EVIDENCE_KINDS,
  type RentalDraft,
} from "@shared/rentalHandoff";
const mocks = vi.hoisted(() => ({
  session: {
    data: undefined as unknown,
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  },
  list: { data: [] as unknown[], error: null, isLoading: false },
  get: {
    data: undefined as unknown,
    error: null,
    isLoading: false,
    refetch: vi.fn(),
  },
  save: vi.fn(),
  create: vi.fn(),
  complete: vi.fn(),
  signIn: vi.fn(),
  activate: vi.fn(),
  connectSender: vi.fn(),
  disconnectSender: vi.fn(),
  decodeVin: vi.fn(),
  uploadSupport: vi.fn(),
  reminders: {
    data: undefined,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  },
  navigate: vi.fn(),
  routeId: "",
  theme: "light",
  setTheme: vi.fn(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    rentalHandoff: new Proxy(
      {},
      {
        get: (_, key: string) => ({
          useQuery: () =>
            key === "session"
              ? mocks.session
              : key === "list"
                ? mocks.list
                : key === "get"
                  ? mocks.get
                  : key === "reminders" || key === "reminderConfig"
                    ? mocks.reminders
                    : { data: [], isLoading: false, refetch: vi.fn() },
          useMutation: () => ({
            isPending: false,
            mutateAsync:
              (mocks as unknown as Record<string, unknown>)[key] ||
              vi.fn().mockResolvedValue({}),
          }),
        }),
      }
    ),
  },
}));
vi.mock("@/components/WhipLayout", () => ({
  default: ({ children }: { children: React.ReactNode }) =>
    React.createElement("div", { "data-testid": "whip-shell" }, children),
}));
vi.mock("wouter", () => ({
  Link: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement("a", { href, ...props }, children),
  useLocation: () => ["/rental-handoff", mocks.navigate],
  useRoute: () => [
    !!mocks.routeId,
    mocks.routeId ? { id: mocks.routeId } : null,
  ],
}));
vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({ theme: mocks.theme, setTheme: mocks.setTheme }),
}));
import RentalHandoff from "./RentalHandoff";
import {
  Protection,
  Signatures,
  Details,
  Pickup,
  rentalWallClock,
  rentalInstant,
  withPickupTime,
  hasExplicitReturnTime,
} from "@/components/rental/Steps";
import { useRentalAutosave } from "@/components/rental/useRentalAutosave";
let root: Root;
let container: HTMLDivElement;
const settings = {
  counselApproved: false,
  registrationConfirmed: false,
  financialResponsibilityReference: "",
  omitFinancialReference: false,
  retentionYears: 7,
  senderEmail: "",
  emailProviderReady: false,
  rates: DEFAULT_RENTAL_RATES,
  rateVersion: 1,
};
const session = (role = "claims") => ({
  actor: { key: "test-actor", name: "Test staff", role, locationIds: [1] },
  settings,
  locations: [],
  vehicles: [],
  launchGaps: ["Launch approval pending"],
});
const button = (text: string) =>
  Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(b =>
    b.textContent?.includes(text)
  )!;
async function mount(component: React.ReactNode) {
  await act(async () => {
    root.render(component);
  });
}
async function click(element: HTMLElement) {
  await act(async () => {
    element.click();
  });
}
async function input(label: string, value: string) {
  const el = Array.from(container.querySelectorAll<HTMLLabelElement>("label"))
    .find(l => l.querySelector("span")?.textContent === label)
    ?.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function select(label: string, value: string) {
  const el = Array.from(container.querySelectorAll<HTMLLabelElement>("label"))
    .find(l => l.querySelector("span")?.textContent === label)
    ?.querySelector("select")!;
  await act(async () => {
    el.value = value;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.session.data = session();
  mocks.list.data = [];
  mocks.get.data = undefined;
  mocks.routeId = "";
  mocks.theme = "light";
  mocks.setTheme.mockReset();
  for (const fn of [
    mocks.save,
    mocks.create,
    mocks.complete,
    mocks.signIn,
    mocks.activate,
    mocks.connectSender,
    mocks.disconnectSender,
    mocks.decodeVin,
    mocks.uploadSupport,
    mocks.session.refetch,
    mocks.navigate,
  ])
    fn.mockReset();
  mocks.save.mockResolvedValue({ revision: 2 });
  window.history.replaceState({}, "", "/rental-handoff");
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("Standalone MetroCars rental interface", () => {
  it.each(["admin", "claims", "shop"])(
    "removes demo entry points and preserves real rental views for %s",
    async role => {
      mocks.session.data = session(role);
      await mount(React.createElement(RentalHandoff));
      const navigation = [
        ...container.querySelectorAll(
          "nav[aria-label='Rental navigation'] button"
        ),
      ].map(item => item.textContent);
      expect(navigation).toEqual(
        role === "admin"
          ? ["Rentals", "Vehicles", "Documents", "Settings"]
          : ["Rentals", "Vehicles", "Documents"]
      );
      expect(container.textContent).not.toMatch(
        /Demo rentals|Review demo rentals|Two fictional rentals|Avery Demo|Jordan Taylor/
      );
      expect(container.querySelector("h1")?.textContent).toBe("Rentals");
      await click(button("Documents"));
      expect(container.querySelector("h1")?.textContent).toBe(
        "Rental documents"
      );
      expect(container.textContent).toContain("No completed packets yet");
      await click(button("Vehicles"));
      expect(container.querySelector("h1")?.textContent).toBe(
        "Rental vehicles"
      );
      await click(button("Rentals"));
      expect(container.querySelector("h1")?.textContent).toBe("Rentals");
      expect(
        container
          .querySelector('.rental-frame header a[href="/"]')
          ?.getAttribute("href")
      ).toBe("/");
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
    }
  );
  it.each(["admin", "claims", "shop"])(
    "offers a same-tab dashboard return link for %s without changing authentication or records",
    async role => {
      mocks.session.data = session(role);
      await mount(React.createElement(RentalHandoff));
      const link = container.querySelector<HTMLAnchorElement>(
        '.rental-frame header a[href="/"]'
      )!;
      expect(link.textContent).toBe("Back to IVR Dashboard");
      expect(link.getAttribute("href")).toBe("/");
      expect(link.getAttribute("target")).toBeNull();
      expect(mocks.signIn).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
    }
  );
  it("keeps dashboard navigation available on the rental sign-in screen", async () => {
    mocks.session.data = { actor: null };
    await mount(React.createElement(RentalHandoff));
    expect(
      container
        .querySelector('.rental-frame header a[href="/"]')
        ?.getAttribute("href")
    ).toBe("/");
  });
  it("shows shared email setup guidance without personal sender controls", async () => {
    await mount(React.createElement(RentalHandoff));
    expect(container.querySelector(".r-sender-status")?.textContent).toContain(
      "Shared email is not configured."
    );
    expect(container.querySelector(".r-sender-status")?.textContent).toContain(
      "Ask your rental administrator"
    );
    expect(container.textContent).not.toMatch(
      /Gmail|OAuth|callback|client secret/
    );
    expect(button("Disconnect shared Gmail")).toBeUndefined();
    expect(mocks.connectSender).not.toHaveBeenCalled();
    expect(mocks.disconnectSender).not.toHaveBeenCalled();
  });
  it("uses the shared ready sender for a shop without exposing a personal email", async () => {
    mocks.session.data = {
      ...session("shop"),
      sender: {
        configured: true,
        connected: true,
        email: "shared@example.test",
        provider: "mailgun",
      },
    };
    await mount(React.createElement(RentalHandoff));
    expect(container.querySelector(".r-sender-status")?.textContent).toBe(
      "Packet copies go to renter + claim email"
    );
    expect(container.textContent).not.toContain("shared@example.test");
    expect(container.querySelector(".r-sender-status button")).toBeNull();
  });
  it("gives administrators setup guidance rather than developer OAuth details", async () => {
    mocks.session.data = {
      ...session("admin"),
      sender: { configured: false, connected: false },
    };
    await mount(React.createElement(RentalHandoff));
    expect(container.querySelector(".r-sender-status")?.textContent).toContain(
      "Administrator: arrange shared sender setup"
    );
    expect(container.textContent).not.toMatch(
      /OAuth|Google Cloud|callback|client secret/
    );
  });
  it("opens Gmail callback administration for an admin but never for shop staff", async () => {
    mocks.routeId = "admin";
    mocks.session.data = session("admin");
    await mount(React.createElement(RentalHandoff));
    expect(container.textContent).toContain("Shared rental Gmail");
    expect(button("Connect shared Gmail")).toBeDefined();
    mocks.session.data = session("shop");
    await mount(React.createElement(RentalHandoff));
    expect(container.textContent).not.toContain("Shared rental Gmail");
    expect(button("Connect shared Gmail")).toBeUndefined();
  });
  it("exposes real administrative configuration only to an admin", async () => {
    mocks.session.data = session("admin");
    await mount(React.createElement(RentalHandoff));
    await click(button("Settings"));
    expect(container.textContent).toContain("No shop accounts yet");
    expect(button("Add location")).toBeDefined();
    expect(button("Add vehicle")).toBeDefined();
    expect(button("Create private invitation")).toBeDefined();
    expect(container.textContent).toContain("no automatic deletion");
    expect(container.textContent).not.toMatch(/Mailgun|API key/);
    const sender = [...container.querySelectorAll("label")]
      .find(label =>
        label.textContent?.includes("Connected shared Gmail sender")
      )
      ?.querySelector<HTMLInputElement>("input");
    expect(sender?.readOnly).toBe(true);
  });
  it("opens an existing packet without issuing a replacement and blocks uncertain delivery retries", async () => {
    mocks.routeId = "7";
    mocks.get.data = {
      id: 7,
      status: "Out",
      revision: 2,
      activePacketId: 11,
      draft: emptyRentalDraft(),
      rates: DEFAULT_RENTAL_RATES,
      assets: [],
      packets: [
        {
          id: 11,
          kind: "pickup",
          version: 1,
          createdAt: Date.now(),
          url: "/api/rental-handoff/files/packet/11",
        },
      ],
      emails: [{ status: "uncertain", error: "Reconcile before resend" }],
      audit: [],
      returnData: null,
    };
    await mount(React.createElement(RentalHandoff));
    expect(button("Resend email").disabled).toBe(true);
    const pdf = Array.from(
      container.querySelectorAll<HTMLAnchorElement>("a")
    ).find(a => a.textContent?.includes("View PDF"))!;
    expect(pdf.getAttribute("href")).toBe(
      "/api/rental-handoff/files/packet/11"
    );
    expect(pdf.target).toBe("_blank");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("shows an honest empty state and pending launch requirements without seeded records", async () => {
    await mount(React.createElement(RentalHandoff));
    const logos = container.querySelectorAll<HTMLImageElement>(
      'img[alt="MetroCars Leasing"]'
    );
    expect(logos).toHaveLength(1);
    expect(
      [...logos].every(
        image =>
          image.getAttribute("src") ===
          "/manus-storage/metrocars-leasing-original_0b89b3d7.webp"
      )
    ).toBe(true);
    expect(container.textContent).toContain("No rentals yet");
    expect(container.textContent).toContain("Launch approval pending");
    expect(button("New rental")).toBeDefined();
    expect(container.querySelector(".r-main")?.textContent).not.toMatch(
      /Klutch|Whip|self.insurance|risk retention/i
    );
  });
  it("lets Claims schedule without choosing a rental vehicle", async () => {
    await mount(React.createElement(RentalHandoff));
    await click(button("New rental"));
    expect(button("Schedule & continue").disabled).toBe(true);
    expect(container.querySelector('input[type="datetime-local"]')).toBeNull();
    expect(button("Assign at pickup").getAttribute("aria-pressed")).toBe(
      "true"
    );
    expect(container.textContent).toContain(
      "No rental vehicle is required to continue"
    );
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("schedules a directly entered vehicle and refreshes inventory before opening its record", async () => {
    mocks.session.data = {
      ...session(),
      locations: [
        {
          id: 1,
          name: "Actual shop",
          active: true,
          timezone: "America/New_York",
        },
      ],
    };
    mocks.create.mockResolvedValue({ id: 8 });
    mocks.decodeVin.mockResolvedValue({
      year: "2025",
      make: "Honda",
      model: "Accord",
    });
    await mount(React.createElement(RentalHandoff));
    await click(button("New rental"));
    await click(button("Enter rental vehicle"));
    expect(button("Enter rental vehicle").getAttribute("aria-pressed")).toBe(
      "true"
    );
    await input("Renter full name", "Actual renter");
    await select("Pickup location", "1");
    await input("Rental VIN", "1HGCM82633A004352");
    await click(button("Decode VIN"));
    expect(mocks.decodeVin).toHaveBeenCalledWith({ vin: "1HGCM82633A004352" });
    expect(button("Schedule & continue").disabled).toBe(false);
    await input("Rental license plate (optional)", "REAL123");
    expect(button("Schedule & continue").disabled).toBe(false);
    await click(button("Schedule & continue"));
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ vehicleId: 0, locationId: 1 }),
        vehicle: {
          ymm: "2025 Honda Accord",
          vin: "1HGCM82633A004352",
          plate: "REAL123",
          lastOdometer: 0,
        },
      })
    );
    expect(mocks.session.refetch).toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith("/rental-handoff/8");
    expect(mocks.session.refetch.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.navigate.mock.invocationCallOrder.at(-1)!
    );
  });
  it("decodes the renter's own VIN before editable year, make and model", async () => {
    mocks.decodeVin.mockResolvedValue({
      year: "2020",
      make: "Toyota",
      model: "Camry",
    });
    const update = vi.fn();
    await mount(
      React.createElement(Details, {
        draft: { ...emptyRentalDraft(), renterVehicleVin: "1HGCM82633A004352" },
        update,
        locations: [],
        vehicles: [],
      })
    );
    const own = [...container.querySelectorAll(".r-card")].find(
      card => card.querySelector("h2")?.textContent === "Renter’s own vehicle"
    )!;
    expect(own.querySelector("label > span")?.textContent).toBe("VIN");
    await click(button("Decode VIN"));
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ renterVehicleYmm: "2020 Toyota Camry" })
    );
    expect(
      [...own.querySelectorAll<HTMLInputElement>("input")].find(
        el => el.value === ""
      )?.readOnly
    ).toBe(false);
  });
  it("saves estimate PDFs and claimant photos to the rental as originals, not packet evidence", async () => {
    const uploadSupport = vi.fn().mockResolvedValue({});
    await mount(
      React.createElement(Details, {
        draft: emptyRentalDraft(),
        update: vi.fn(),
        locations: [],
        vehicles: [],
        supportAssets: [
          {
            id: 30,
            kind: "claimEstimate",
            url: "/api/rental-handoff/files/asset/30",
          },
        ],
        uploadSupport,
      })
    );
    const support = [...container.querySelectorAll(".r-card")].find(
      card =>
        card.querySelector("h2")?.textContent ===
        "Renter vehicle estimate & photos"
    )!;
    const file = new File(["%PDF-1.7\noriginal"], "estimate.pdf", {
      type: "application/pdf",
    });
    const photo = new File(["original photo"], "claim.jpg", {
      type: "image/jpeg",
    });
    const fileInput =
      support.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(fileInput, "files", {
      value: [file, photo],
      configurable: true,
    });
    await act(async () => {
      fileInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 50));
    });
    expect(uploadSupport).toHaveBeenCalledTimes(2);
    expect(uploadSupport.mock.calls[0]).toEqual([
      "claimEstimate",
      expect.stringContaining("data:application/pdf;base64,"),
      "estimate.pdf",
    ]);
    expect(uploadSupport.mock.calls[1]).toEqual([
      "claimEstimate",
      expect.stringContaining("data:image/jpeg;base64,"),
      "claim.jpg",
    ]);
    expect(support.querySelector("a[download]")?.getAttribute("href")).toBe(
      "/api/rental-handoff/files/asset/30"
    );
    expect(support.textContent).toContain(
      "No automatic analysis or packet inclusion"
    );
  });
  it("hides create and settings from shop staff", async () => {
    mocks.session.data = session("shop");
    await mount(React.createElement(RentalHandoff));
    expect(button("New rental")).toBeUndefined();
    expect(button("Settings")).toBeUndefined();
    expect(container.textContent).toContain(
      "Only your location’s records are shown"
    );
  });
  it("offers invited-shop password sign-in and functional Claims sign-in", async () => {
    mocks.session.data = { actor: null };
    await mount(React.createElement(RentalHandoff));
    expect(button("Claims sign-in")).toBeDefined();
    await input("Work email", "individual@example.test");
    await input("Password", "secure-personal-password");
    mocks.signIn.mockResolvedValue({});
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true })
        );
    });
    expect(mocks.signIn).toHaveBeenCalledWith({
      email: "individual@example.test",
      password: "secure-personal-password",
    });
  });
  it("reads a private activation token from the URL and checks matching passwords", async () => {
    mocks.session.data = { actor: null };
    window.history.replaceState(
      {},
      "",
      "/rental-handoff?activate=private-token"
    );
    await mount(React.createElement(RentalHandoff));
    await input("Password", "different-password-a");
    await input("Confirm password", "different-password-b");
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true })
        );
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "do not match"
    );
    expect(mocks.activate).not.toHaveBeenCalled();
  });
  it("keeps Details read-only for a shop handoff and exposes actual read-only VIN", async () => {
    const d = {
      ...emptyRentalDraft(),
      renterName: "Actual renter",
      locationId: 1,
      vehicleId: 1,
    };
    await mount(
      React.createElement(Details, {
        draft: d,
        update: vi.fn(),
        disabled: true,
        locations: [
          {
            id: 1,
            name: "Real location",
            address: "Real address",
            phone: "5551234567",
            timezone: "America/New_York",
            active: true,
          },
        ],
        vehicles: [
          {
            id: 1,
            locationId: 1,
            ymm: "2025 Vehicle",
            vin: "1HGCM82633A004352",
            plate: "ACTUAL",
            lastOdometer: 100,
            status: "Available",
          },
        ],
      })
    );
    expect(container.querySelector("fieldset")?.disabled).toBe(true);
    expect(container.textContent).toContain("1HGCM82633A004352");
  });
  it("keeps Complete disabled with missing evidence and links requirements to steps", async () => {
    mocks.routeId = "7";
    mocks.get.data = {
      id: 7,
      status: "Scheduled",
      revision: 1,
      activePacketId: null,
      draft: { ...emptyRentalDraft(), renterName: "Actual renter" },
      rates: DEFAULT_RENTAL_RATES,
      assets: [],
      packets: [],
      emails: [],
      audit: [],
      returnData: null,
    };
    await mount(React.createElement(RentalHandoff));
    await click(button("Packet"));
    expect(button("Complete handoff & email packet").disabled).toBe(true);
    expect(container.textContent).toContain("front condition photo");
    await click(button("Step 2"));
    expect(container.querySelector("h1")?.textContent).toBe("Rental handoff");
    expect(
      container.querySelector(".r-mobile-progress")?.textContent
    ).toContain("Step 2 of 5 • Vehicle & pickup");
    expect(container.querySelector(".r-pickup-card h2")?.textContent).toBe(
      "Vehicle & pickup"
    );
    expect(container.querySelector(".r-summary h2")?.textContent).toBe(
      "Summary"
    );
    expect(container.textContent).toContain("Pickup condition photos");
    expect(container.querySelectorAll(".r-condition")).toHaveLength(12);
    expect(container.querySelectorAll(".r-pickup-card .r-photo")).toHaveLength(
      PICKUP_EVIDENCE_KINDS.length + 1
    );
    expect(container.querySelector(".r-sticky-footer")?.textContent).toContain(
      "Continue"
    );
    expect(container.querySelector(".r-sticky-footer")?.textContent).toContain(
      "Back"
    );
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("clears all 11 old pickup images after vehicle assignment while retaining DL and fresh photos", async () => {
    mocks.routeId = "7";
    mocks.session.data = session("shop");
    const old = [...PICKUP_EVIDENCE_KINDS, "extra"].map((kind, i) => ({
      id: i + 1,
      kind,
      url: `/api/rental-handoff/files/asset/${i + 1}`,
    }));
    mocks.get.data = {
      id: 7,
      status: "Scheduled",
      revision: 2,
      activePacketId: null,
      draft: {
        ...emptyRentalDraft(),
        renterName: "Actual renter",
        vehicleId: 1,
        locationId: 1,
      },
      rates: DEFAULT_RENTAL_RATES,
      assets: [
        ...old,
        {
          id: 13,
          kind: "licenseFront",
          url: "/api/rental-handoff/files/asset/13",
        },
        {
          id: 14,
          kind: "licenseBack",
          url: "/api/rental-handoff/files/asset/14",
        },
        {
          id: 15,
          kind: "windshield",
          url: "/api/rental-handoff/files/asset/15",
        },
      ],
      packets: [],
      emails: [],
      returnData: null,
      audit: [
        { id: 1, action: "vehicle.assign", detail: { assetCutoffId: 14 } },
      ],
    };
    await mount(React.createElement(RentalHandoff));
    const images = [
      ...container.querySelectorAll<HTMLImageElement>(".r-pickup-photos img"),
    ];
    expect(images.map(image => image.getAttribute("src"))).toEqual([
      "/api/rental-handoff/files/asset/15",
    ]);
    await click(button("Protection"));
    expect(
      container
        .querySelector('img[alt="Driver\'s license — front"]')
        ?.getAttribute("src")
    ).toBe("/api/rental-handoff/files/asset/13");
    expect(
      container
        .querySelector('img[alt="Driver\'s license — back"]')
        ?.getAttribute("src")
    ).toBe("/api/rental-handoff/files/asset/14");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});
describe("Location wall-clock time defaults", () => {
  const zone = "America/New_York";
  it("round-trips date/time without depending on the device timezone", () => {
    expect(rentalInstant("2026-11-10T10:00", zone)).toBe(
      "2026-11-10T15:00:00.000Z"
    );
    expect(rentalWallClock("2026-11-10T15:00:00Z", zone)).toBe(
      "2026-11-10T10:00"
    );
    expect(rentalInstant("2026-07-10T10:00", zone)).toBe(
      "2026-07-10T14:00:00.000Z"
    );
    expect(rentalInstant("2026-03-08T02:30", zone)).toBe("");
  });
  it("copies pickup clock time but keeps the return date and its daylight-saving offset", () => {
    const draft = {
      ...emptyRentalDraft(),
      scheduledPickup: "2026-10-30T14:00:00Z",
      expectedReturn: "2026-11-03T15:00:00Z",
    };
    expect(hasExplicitReturnTime(draft, zone)).toBe(false);
    const next = withPickupTime(
      draft,
      "scheduledPickup",
      "2026-10-30T17:15:00Z",
      zone,
      false
    );
    expect(next.expectedReturn).toBe("2026-11-03T18:15:00.000Z");
    expect(rentalWallClock(next.expectedReturn, zone)).toBe("2026-11-03T13:15");
  });
  it("preserves a saved explicit return time or a user-edited time", () => {
    const draft = {
      ...emptyRentalDraft(),
      scheduledPickup: "2026-11-10T15:00:00Z",
      expectedReturn: "2026-11-13T19:00:00Z",
    };
    expect(hasExplicitReturnTime(draft, zone)).toBe(true);
    const next = withPickupTime(
      draft,
      "pickupAt",
      "2026-11-10T16:15:00Z",
      zone,
      true
    );
    expect(next.expectedReturn).toBe(draft.expectedReturn);
  });
});
describe("Protection and payment guardrails", () => {
  it("shows separate camera and file controls for both sides of the renter's driver's license", async () => {
    await mount(
      React.createElement(Protection, {
        draft: emptyRentalDraft(),
        update: vi.fn(),
        assets: [],
        upload: vi.fn(),
        locations: [],
        vehicles: [],
      })
    );
    const card = [...container.querySelectorAll(".r-card")].find(
      node =>
        node.querySelector("h2")?.textContent ===
        "Driver's license & coverage documents"
    )!;
    expect(card.textContent).toContain(
      "Both are required before completing the rental"
    );
    for (const side of ["front", "back"]) {
      const control = [...card.querySelectorAll(".r-photo")].find(
        node =>
          node.querySelector("strong")?.textContent ===
          `Driver's license — ${side}`
      )!;
      expect(control.querySelectorAll('input[type="file"]')).toHaveLength(2);
      expect(
        control.querySelector('input[capture="environment"]')
      ).not.toBeNull();
      expect(control.textContent).toContain("Choose file");
    }
  });
  it("renders all source agreement sections and the accessible coverage table", async () => {
    await mount(
      React.createElement(Protection, {
        draft: emptyRentalDraft(),
        update: vi.fn(),
        assets: [],
        upload: vi.fn(),
        locations: [],
        vehicles: [],
      })
    );
    expect(container.querySelectorAll(".r-agreement-section")).toHaveLength(13);
    expect(container.querySelectorAll("table tbody tr")).toHaveLength(7);
    expect(container.textContent).toContain(
      "Return of the Rental Vehicle and general terms"
    );
  });
  it("permits the approved renter/cardholder electronic path but requires ink evidence for someone else or forced ink", async () => {
    const d = emptyRentalDraft();
    const props = {
      draft: d,
      update: vi.fn(),
      assets: [],
      upload: vi.fn(),
      locations: [],
      vehicles: [],
    };
    await mount(React.createElement(Signatures, props));
    expect(container.textContent).toContain(
      "electronic authorization is permitted"
    );
    expect(container.textContent).not.toContain(
      "Signed paper payment authorization scan"
    );
    await mount(
      React.createElement(Signatures, {
        ...props,
        draft: { ...d, payment: { ...d.payment, isRenter: false } },
      })
    );
    expect(container.textContent).toContain(
      "Signed paper payment authorization scan"
    );
    expect(container.textContent).toContain("Witness — full staff name");
    expect(container.textContent).toContain("may never sign electronically");
    await mount(
      React.createElement(Signatures, { ...props, forceInkForRenter: true })
    );
    expect(container.textContent).toContain(
      "Signed paper payment authorization scan"
    );
  });
  it("only enables Option B with no insurance AND no other liability", async () => {
    const d = emptyRentalDraft();
    const update = vi.fn();
    const props = {
      draft: d,
      update,
      assets: [],
      upload: vi.fn(),
      locations: [],
      vehicles: [],
    };
    await mount(React.createElement(Protection, props));
    let radios = container.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]'
    );
    expect([...radios].every(r => r.disabled)).toBe(true);
    await mount(
      React.createElement(Protection, {
        ...props,
        draft: { ...d, insurance: { ...d.insurance, noOtherLiability: true } },
      })
    );
    radios = container.querySelectorAll<HTMLInputElement>(
      'input[type="radio"]'
    );
    expect(radios[0].disabled).toBe(true);
    expect(radios[1].disabled).toBe(false);
    expect(radios[2].disabled).toBe(true);
    expect(
      container.querySelector<HTMLAnchorElement>('a[href*="DRAFTv7"]')
    ).not.toBeNull();
  });
  it("rejects full card-number entry and strips non-digits from last four", async () => {
    const update = vi.fn();
    await mount(
      React.createElement(Signatures, {
        draft: emptyRentalDraft(),
        update,
        assets: [],
        upload: vi.fn(),
        locations: [],
        vehicles: [],
      })
    );
    const field = Array.from(container.querySelectorAll("label"))
      .find(l => l.textContent?.includes("Last four digits only"))!
      .querySelector("input")!;
    expect(field.maxLength).toBe(4);
    expect(field.pattern).toBe("[0-9]{4}");
    await input("Last four digits only", "12a34567890");
    expect(update.mock.calls.at(-1)?.[0].payment.lastFour).toBe("1234");
    expect(
      container.querySelector('input[autocomplete="cc-number"]')
    ).toBeNull();
    expect(container.querySelector('input[autocomplete="cc-csc"]')).toBeNull();
  });
});
function SaveHarness({ initial }: { initial: RentalDraft }) {
  const save = useRentalAutosave({
    id: 9,
    initialDraft: initial,
    initialRevision: 1,
    locked: false,
    save: mocks.save,
  });
  return React.createElement(
    "div",
    null,
    React.createElement("input", {
      "aria-label": "Draft name",
      value: save.draft.renterName,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
        save.update({ ...save.draft, renterName: e.target.value }),
    }),
    React.createElement("span", { role: "status" }, save.state),
    React.createElement(
      "button",
      { onClick: () => void save.retry().catch(() => {}) },
      "Retry"
    ),
    React.createElement("p", null, save.error)
  );
}
async function changeDraft(value: string) {
  await act(async () => {
    const el = container.querySelector("input")!;
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
describe("Revision-aware autosave", () => {
  it("debounces every change for 600ms and sends the latest revision", async () => {
    vi.useFakeTimers();
    mocks.save
      .mockResolvedValueOnce({ revision: 2 })
      .mockResolvedValueOnce({ revision: 3 });
    await mount(
      React.createElement(SaveHarness, { initial: emptyRentalDraft() })
    );
    await changeDraft("First name");
    await act(async () => {
      vi.advanceTimersByTime(599);
    });
    expect(mocks.save).not.toHaveBeenCalled();
    await changeDraft("Updated name");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 9,
        revision: 1,
        draft: expect.objectContaining({ renterName: "Updated name" }),
      })
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "saved"
    );
    await changeDraft("Final name");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mocks.save.mock.calls.at(-1)?.[0].revision).toBe(2);
  });
  it("stops autosaving on revision conflict rather than overwriting someone else", async () => {
    vi.useFakeTimers();
    mocks.save.mockRejectedValueOnce(
      Object.assign(Error("Revision conflict: another user saved"), {
        data: { code: "CONFLICT" },
      })
    );
    await mount(
      React.createElement(SaveHarness, { initial: emptyRentalDraft() })
    );
    await changeDraft("Local edit");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "conflict"
    );
    await changeDraft("Another local edit");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(container.textContent).toContain("another user saved");
  });
  it("retains local edits after network failure and retries the same revision", async () => {
    vi.useFakeTimers();
    mocks.save
      .mockRejectedValueOnce(Error("Network unavailable"))
      .mockResolvedValueOnce({ revision: 2 });
    await mount(
      React.createElement(SaveHarness, { initial: emptyRentalDraft() })
    );
    await changeDraft("Keep this name");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "error"
    );
    expect(container.querySelector("input")?.value).toBe("Keep this name");
    await click(button("Retry"));
    expect(mocks.save.mock.calls[1][0].revision).toBe(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "saved"
    );
  });
});

describe("Read-only FLEET inventory and app-only demo", () => {
  const fleetVehicle = (extra: Record<string, unknown> = {}) => ({
    id: 91,
    locationId: 0,
    ymm: "2026 Fictional Sedan",
    vin: "1HGCM82633A004352",
    plate: "TEST ONLY",
    lastOdometer: 0,
    status: "Available" as const,
    source: "sheet" as const,
    sourceAvailable: true,
    pickupEligible: true,
    assigned: false,
    ...extra,
  });
  it("renders source counts, UNASSIGNED inventory and honest stale errors", async () => {
    mocks.session.data = {
      ...session("admin"),
      vehicles: [fleetVehicle()],
      inventorySource: {
        enabled: true,
        pending: false,
        updatedAt: 1795125600000,
        available: 38,
        excluded: 132,
        error: "Fleet refresh failed. Displayed sheet inventory is stale.",
      },
    };
    await mount(React.createElement(RentalHandoff));
    await click(button("Vehicles"));
    expect(container.textContent).toContain("38 source Available vehicles");
    expect(container.textContent).toContain("UNASSIGNED");
    expect(container.textContent).toContain("Fleet refresh failed");
    expect(container.textContent).toContain("Sheet linked");
    expect(button("Refresh fleet inventory")).toBeTruthy();
  });
  it("offers unassigned vehicles but hides reserved, stale and other-branch selections", async () => {
    const d = { ...emptyRentalDraft(), locationId: 1 };
    await mount(
      React.createElement(Details, {
        draft: d,
        update: vi.fn(),
        locations: [
          {
            id: 1,
            name: "Rockville",
            address: "Test",
            phone: "555",
            timezone: "America/New_York",
            active: true,
          },
        ],
        vehicles: [
          fleetVehicle(),
          fleetVehicle({ id: 92, assigned: true }),
          fleetVehicle({ id: 93, pickupEligible: false }),
          fleetVehicle({ id: 94, locationId: 2 }),
        ] as any,
      })
    );
    const options = Array.from(container.querySelectorAll("option"));
    expect(
      options.some(
        o =>
          o.value === "91" &&
          o.textContent?.includes("UNASSIGNED — assign here")
      )
    ).toBe(true);
    expect(options.some(o => ["92", "93", "94"].includes(o.value))).toBe(false);
  });
  it("labels demo inventory and draft records without restoring Demo rentals", async () => {
    mocks.session.data = {
      ...session(),
      vehicles: [
        fleetVehicle({
          source: "demo",
          isDemo: true,
          ymm: "2026 Fictional Demo Sedan",
          vin: "1DEMV0009TA000000",
        }),
      ],
    };
    mocks.list.data = [
      {
        id: 71,
        status: "Scheduled",
        revision: 1,
        locationId: 1,
        vehicleId: 91,
        draft: { ...emptyRentalDraft(), renterName: "Draft walkthrough" },
        updatedAt: 1795125600000,
      },
    ];
    await mount(React.createElement(RentalHandoff));
    expect(container.textContent).toContain(
      "DEMO ONLY · 2026 Fictional Demo Sedan"
    );
    await click(button("Vehicles"));
    expect(container.textContent).toContain("Fictional app-only vehicle");
    expect(container.textContent).toContain(
      "final pickup and packet email disabled"
    );
    expect(container.textContent).not.toContain("Demo rentals");
  });
});

function scheduledRecord(
  draft: RentalDraft = {
    ...emptyRentalDraft(),
    renterName: "Fixture renter",
    vehicleId: 1,
    locationId: 1,
  }
) {
  return {
    id: 7,
    status: "Scheduled",
    revision: 1,
    activePacketId: null,
    draft,
    rates: DEFAULT_RENTAL_RATES,
    assets: [],
    packets: [],
    emails: [],
    audit: [],
    returnData: null,
  };
}
function stepButton(step: number) {
  return container.querySelector<HTMLButtonElement>(
    `.r-stepper button[aria-label^="Step ${step} ·"]`
  )!;
}
describe("Rental workspace usability and preservation", () => {
  it.each(["claims", "admin", "shop"])(
    "uses one resource frame and keeps existing %s access paths",
    async role => {
      mocks.session.data = session(role);
      await mount(React.createElement(RentalHandoff));
      expect(container.querySelectorAll(".rental-frame")).toHaveLength(1);
      expect(
        container.querySelectorAll('[data-testid="whip-shell"]')
      ).toHaveLength(role === "shop" ? 0 : 1);
      expect(container.querySelector(".r-sidebar")).toBeNull();
      expect(container.querySelector(".r-workspace")).toBeNull();
      expect(container.querySelectorAll("h1")).toHaveLength(1);
      expect(
        container.querySelector(
          'nav[aria-label="Rental navigation"] button[aria-pressed="true"]'
        )?.textContent
      ).toBe("Rentals");
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    }
  );
  it("keeps invited shop login outside the platform-auth shell", async () => {
    mocks.session.data = { actor: null };
    await mount(React.createElement(RentalHandoff));
    expect(container.querySelector('[data-testid="whip-shell"]')).toBeNull();
    expect(button("Claims sign-in")).toBeDefined();
    expect(
      container.querySelector('input[autocomplete="username"]')
    ).not.toBeNull();
  });
  it("explains scheduling blockers and unlocks only after the existing renter/location prerequisites", async () => {
    mocks.session.data = {
      ...session(),
      locations: [
        {
          id: 1,
          name: "Fixture shop",
          active: true,
          timezone: "America/New_York",
        },
      ],
    };
    await mount(React.createElement(RentalHandoff));
    await click(button("New rental"));
    const action = button("Schedule & continue");
    expect(action.getAttribute("aria-describedby")).toBe(
      "rental-scheduling-prerequisites"
    );
    expect(
      container.querySelector("#rental-scheduling-prerequisites")?.textContent
    ).toContain("full name");
    expect(
      container.querySelector("#rental-scheduling-prerequisites")?.textContent
    ).toContain("pickup location");
    expect(stepButton(2).disabled).toBe(true);
    await input("Renter full name", "Fixture renter");
    expect(action.disabled).toBe(true);
    await select("Pickup location", "1");
    expect(action.disabled).toBe(false);
    expect(
      container.querySelector("#rental-scheduling-prerequisites")?.textContent
    ).toContain("Ready to schedule");
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("clears a status filter without writing any records", async () => {
    await mount(React.createElement(RentalHandoff));
    await click(button("Scheduled"));
    expect(button("Scheduled").getAttribute("aria-pressed")).toBe("true");
    await click(button("Clear search & filters"));
    expect(button("All statuses").getAttribute("aria-pressed")).toBe("true");
    expect(button("Clear search & filters")).toBeUndefined();
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it("provides all five step buttons, meaningful requirement counts and focus after navigation", async () => {
    mocks.routeId = "7";
    mocks.get.data = scheduledRecord();
    await mount(React.createElement(RentalHandoff));
    expect(container.querySelectorAll(".r-stepper button")).toHaveLength(5);
    expect(stepButton(1).getAttribute("aria-label")).toContain("to resolve");
    await click(stepButton(5));
    expect(stepButton(5).getAttribute("aria-current")).toBe("step");
    expect(document.activeElement).toBe(
      container.querySelector(".rental-step-heading")
    );
    expect(document.activeElement?.textContent).toBe("Step 5 of 5 · Packet");
    expect(container.querySelector(".r-step-done")).toBeNull();
    expect(stepButton(1).textContent).toContain("to resolve");
    expect(stepButton(1).getAttribute("aria-controls")).toBe(
      "rental-step-content"
    );
    expect(button("Complete handoff & email packet").disabled).toBe(true);
    expect(
      button("Complete handoff & email packet").getAttribute("aria-describedby")
    ).toBe("rental-completion-guidance");
    expect(
      container.querySelector("#rental-completion-guidance")?.textContent
    ).toContain("required items listed above");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("waits for a mocked draft save and prevents overlapping step clicks", async () => {
    mocks.routeId = "7";
    mocks.get.data = scheduledRecord();
    let resolveSave!: (result: { revision: number }) => void;
    mocks.save.mockImplementation(
      () =>
        new Promise(resolve => {
          resolveSave = resolve;
        })
    );
    await mount(React.createElement(RentalHandoff));
    await input("Renter full name", "Updated fixture renter");
    await click(stepButton(2));
    expect(mocks.save).toHaveBeenCalledOnce();
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({
        revision: 1,
        draft: expect.objectContaining({
          renterName: "Updated fixture renter",
        }),
      })
    );
    expect(stepButton(1).getAttribute("aria-current")).toBe("step");
    expect(
      [
        ...container.querySelectorAll<HTMLButtonElement>(".r-stepper button"),
      ].every(item => item.disabled)
    ).toBe(true);
    await click(stepButton(4));
    expect(mocks.save).toHaveBeenCalledOnce();
    await act(async () => {
      resolveSave({ revision: 2 });
    });
    expect(stepButton(2).getAttribute("aria-current")).toBe("step");
    expect(document.activeElement?.textContent).toBe(
      "Step 2 of 5 · Vehicle & pickup"
    );
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("stays on the current step after a mocked save failure with a working retry", async () => {
    mocks.routeId = "7";
    mocks.get.data = scheduledRecord();
    mocks.save
      .mockRejectedValueOnce(Error("Fixture network unavailable"))
      .mockResolvedValueOnce({ revision: 2 });
    await mount(React.createElement(RentalHandoff));
    await input("Renter full name", "Retain fixture edit");
    await click(stepButton(2));
    expect(stepButton(1).getAttribute("aria-current")).toBe("step");
    expect(container.textContent).toContain("Fixture network unavailable");
    expect(button("Continue to Vehicle & pickup").disabled).toBe(true);
    await click(button("Retry saving draft"));
    await click(stepButton(2));
    expect(stepButton(2).getAttribute("aria-current")).toBe("step");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("opens vehicle assignment in pickup and explains Claims-only detail corrections to shops", async () => {
    mocks.routeId = "7";
    mocks.session.data = session("shop");
    mocks.get.data = scheduledRecord({
      ...emptyRentalDraft(),
      renterName: "Fixture renter",
      locationId: 1,
    });
    await mount(React.createElement(RentalHandoff));
    await click(stepButton(5));
    expect(container.textContent).toContain(
      "Ask Claims to correct these read-only details"
    );
    await click(button("Assign a rental vehicle."));
    expect(stepButton(2).getAttribute("aria-current")).toBe("step");
    expect(container.textContent).toContain("Assign the pickup rental vehicle");
    await click(stepButton(1));
    expect(container.textContent).toContain(
      "Details are read-only for shop staff"
    );
    expect(container.querySelector("fieldset")?.disabled).toBe(true);
    expect(mocks.complete).not.toHaveBeenCalled();
  });
  it("preserves demo and administrator launch blockers in the final action", async () => {
    mocks.routeId = "7";
    mocks.session.data = {
      ...session(),
      vehicles: [
        {
          id: 1,
          locationId: 1,
          ymm: "2026 Fictional Demo Sedan",
          vin: "1DEMV0009TA000000",
          plate: "DEMO",
          lastOdometer: 0,
          status: "Available",
          isDemo: true,
        },
      ],
    };
    mocks.get.data = scheduledRecord();
    await mount(React.createElement(RentalHandoff));
    await click(stepButton(5));
    expect(button("Complete handoff & email packet").disabled).toBe(true);
    expect(
      container.querySelector("#rental-completion-guidance")?.textContent
    ).toContain("Demo vehicles cannot be released or emailed");
    expect(
      container.querySelector("#rental-completion-guidance")?.textContent
    ).toContain("Administrator launch requirements");
    expect(mocks.complete).not.toHaveBeenCalled();
  });
});

describe("Rental theme controls", () => {
  it.each(["light", "dark", "high-contrast"])(
    "offers explicit %s mode without record mutations",
    async theme => {
      mocks.session.data = session("shop");
      mocks.theme = theme;
      await mount(React.createElement(RentalHandoff));
      const control = container.querySelector<HTMLSelectElement>(
        'select[aria-label="Rental workspace theme"]'
      )!;
      expect(control.value).toBe(theme);
      expect([...control.options].map(option => option.value)).toEqual([
        "light",
        "dark",
        "high-contrast",
      ]);
      await act(async () => {
        control.value = "high-contrast";
        control.dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(mocks.setTheme).toHaveBeenCalledWith("high-contrast");
      expect(mocks.save).not.toHaveBeenCalled();
      expect(mocks.create).not.toHaveBeenCalled();
      expect(mocks.complete).not.toHaveBeenCalled();
    }
  );
});
