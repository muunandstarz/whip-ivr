// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AvowField } from "@shared/avowprint";
import { parseAvowDrawnSignature } from "@shared/avowprintSignature";
import {
  AVOW_CONSENT,
  nativeSubmitSchema,
  type AvowPublicRequest,
} from "@shared/avowprintNative";

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  check: vi.fn(),
  submit: vi.fn(),
  decline: vi.fn(),
  fetch: vi.fn(),
  options: vi.fn(),
  autoRender: true,
  rendered: undefined as undefined | (() => void),
  previewError: undefined as undefined | (() => void),
  renderedPages: [1, 2, 3],
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    avowprintSigning: {
      open: {
        useMutation: (options: unknown) => {
          mocks.options(options);
          return { mutateAsync: mocks.open };
        },
      },
      check: {
        useMutation: (options: unknown) => {
          mocks.options(options);
          return { mutateAsync: mocks.check };
        },
      },
      submit: {
        useMutation: (options: unknown) => {
          mocks.options(options);
          return { mutateAsync: mocks.submit };
        },
      },
      decline: {
        useMutation: (options: unknown) => {
          mocks.options(options);
          return { mutateAsync: mocks.decline };
        },
      },
    },
  },
}));
vi.mock("@/components/DocgenPdfPreview", () => ({
  default: (props: {
    src: string;
    allowDownload: boolean;
    onFirstPageRendered?: () => void;
    onPreviewError?: () => void;
    renderPageOverlay?: (page: {
      pageNumber: number;
      pageCount: number;
      width: number;
      height: number;
    }) => React.ReactNode;
  }) => {
    React.useEffect(() => {
      mocks.rendered = props.onFirstPageRendered;
      mocks.previewError = props.onPreviewError;
      if (mocks.autoRender) props.onFirstPageRendered?.();
    }, [props.src, props.onFirstPageRendered]);
    return React.createElement(
      "div",
      {
        "data-pdf-preview": props.src,
        "data-download-enabled": String(props.allowDownload),
      },
      "Synthetic actual PDF renderer",
      ...[1, 2, 3].map(pageNumber =>
        React.createElement(
          "div",
          { key: pageNumber, "data-pdf-page-host": pageNumber },
          mocks.renderedPages.includes(pageNumber)
            ? props.renderPageOverlay?.({
                pageNumber,
                pageCount: 3,
                width: 600,
                height: 800,
              })
            : null
        )
      )
    );
  },
}));
import AvowSign, {
  assignedSigningFields,
  fetchSigningPdf,
  signingValues,
  takeSigningToken,
  validateSigningEntries,
  signingSubmissionError,
} from "./AvowSign";

const TOKEN_A = "A".repeat(43);
const TOKEN_B = "B".repeat(43);
const SHA = "a".repeat(64);
const field = (
  id: string,
  type: AvowField["type"],
  required = true,
  recipientId = "synthetic-signer"
): AvowField => ({
  id,
  recipientId,
  type,
  page: 1,
  x: 1,
  y: 1,
  width: 35,
  height: 10,
  required,
  label: `Synthetic ${id}`,
});
function request(patch: Partial<AvowPublicRequest> = {}): AvowPublicRequest {
  return {
    id: "synthetic-request",
    avowId: "AVOW-SYNTHETIC-1",
    title: "Synthetic agreement — no customer data",
    sourceSha256: SHA,
    status: "active",
    recipient: {
      id: "synthetic-signer",
      name: "Synthetic Signer",
      email: "synthetic@example.invalid",
      status: "viewed",
    },
    fields: [
      field("signature", "signature"),
      field("name", "name"),
      field("date", "date"),
    ],
    canSign: true,
    waitingFor: [],
    expiresAt: Date.now() + 3_600_000,
    completed: false,
    consentText: AVOW_CONSENT,
    trust: "self-issued",
    ...patch,
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
const bytes = new Uint8Array([
  37, 80, 68, 70, 45, 83, 89, 78, 84, 72, 69, 84, 73, 67,
]);
const pdfResponse = () => ({
  ok: true,
  headers: new Headers({ "content-type": "application/pdf" }),
  blob: async () => new Blob([bytes], { type: "application/pdf" }),
});
let host: HTMLDivElement;
let root: Root;
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
async function mount(token = TOKEN_A, strict = false) {
  window.history.replaceState({}, "", `/avowprint/sign#token=${token}`);
  await act(async () =>
    root.render(
      strict
        ? React.createElement(
            React.StrictMode,
            null,
            React.createElement(AvowSign)
          )
        : React.createElement(AvowSign)
    )
  );
  await flush();
}
function button(text: string) {
  const found = Array.from(host.querySelectorAll("button")).find(
    node => node.textContent?.trim() === text
  );
  if (!found) throw new Error(`Missing synthetic test control: ${text}`);
  return found;
}
async function click(node: HTMLElement) {
  await act(async () => node.click());
  await flush();
}
async function enter(
  node: HTMLInputElement | HTMLTextAreaElement,
  value: string
) {
  const prototype =
    node instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
    node.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function selectField(id: string) {
  const node = host.querySelector<HTMLElement>(
    `[data-avow-field-target="${id}"]`
  );
  if (!node) throw new Error(`Missing synthetic PDF target: ${id}`);
  await click(node);
}
async function fillSignature() {
  await selectField("signature");
  await click(button("Type signature"));
  await enter(
    host.querySelector<HTMLInputElement>("#avow-field-0")!,
    "Synthetic Typed Signature"
  );
  await click(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
  await click(button("Apply field"));
}
async function expectSavedConsent() {
  // Signature creation already accepted the exact disclosure and named-signer intent.
  expect(button("Submit signature").disabled).toBe(false);
  expect(host.textContent).not.toContain("Review your entries");
}
async function createTemplate(
  value = "Synthetic Reusable Signature",
  adopt = true,
  certify = true,
  initials = "SY"
) {
  await click(button("Create signature"));
  await click(button("Type signature"));
  await enter(
    host.querySelector<HTMLInputElement>("#avow-signature-template")!,
    value
  );
  const initialsInput = host.querySelector<HTMLInputElement>(
    "#avow-initials-template"
  );
  if (initialsInput) await enter(initialsInput, initials);
  if (adopt)
    await click(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
    );
  if (certify)
    await click(
      button(
        initialsInput ? "Certify signature and initials" : "Certify signature"
      )
    );
}
function fieldAdoption() {
  return host.querySelector<HTMLInputElement>(
    '[role="dialog"] input[type="checkbox"]'
  )!;
}
function target(id: string) {
  return host.querySelector<HTMLElement>(`[data-avow-field-target="${id}"]`)!;
}
async function rotate(token = TOKEN_B) {
  await act(async () => {
    window.history.replaceState({}, "", `/avowprint/sign#token=${token}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  await flush();
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.open.mockReset().mockImplementation(async () => request());
  mocks.check.mockReset().mockImplementation(async () => request());
  mocks.submit.mockReset().mockImplementation(async () =>
    request({
      recipient: {
        ...request().recipient,
        status: "signed",
        signedAt: 1_800_000_000_000,
      },
      canSign: false,
    })
  );
  mocks.decline
    .mockReset()
    .mockImplementation(async () =>
      request({ status: "declined", canSign: false })
    );
  mocks.options.mockReset();
  mocks.fetch.mockReset().mockImplementation(async () => pdfResponse());
  mocks.autoRender = true;
  mocks.rendered = undefined;
  mocks.previewError = undefined;
  mocks.renderedPages = [1, 2, 3];
  vi.stubGlobal("fetch", mocks.fetch);
  let url = 0;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {},
  } as unknown as CanvasRenderingContext2D);
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect"
  ).mockReturnValue({ left: 0, top: 0, width: 600, height: 180 } as DOMRect);
  vi.spyOn(URL, "createObjectURL").mockImplementation(
    () => `blob:synthetic-${++url}`
  );
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("native public invitation privacy", () => {
  it("captures only an exact fragment capability and strips it without reading query parameters", () => {
    const replaceState = vi.fn();
    const history = { state: { harmless: true }, replaceState };
    expect(
      takeSigningToken(
        { hash: `#token=${TOKEN_A}`, pathname: "/avowprint/sign", search: "" },
        history
      )
    ).toBe(TOKEN_A);
    expect(replaceState).toHaveBeenCalledWith(
      { harmless: true },
      "",
      "/avowprint/sign"
    );
    for (const hash of [
      "",
      "#token=short",
      `#token=${TOKEN_A}&extra=1`,
      `#token=${TOKEN_A}=`,
      "#token=%41".repeat(43),
    ]) {
      expect(
        takeSigningToken(
          { hash, pathname: "/avowprint/sign", search: `?token=${TOKEN_A}` },
          history
        )
      ).toBeNull();
    }
  });
  it("uses only a public mutation to open, removes the address token, and never persists or renders it", async () => {
    const local = vi.spyOn(Storage.prototype, "setItem");
    const consoleError = vi.spyOn(console, "error");
    const consoleLog = vi.spyOn(console, "log");
    await mount();
    expect(window.location.hash).toBe("");
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(mocks.open).toHaveBeenCalledWith({ token: TOKEN_A });
    expect(mocks.options).toHaveBeenCalledWith({ retry: false, gcTime: 0 });
    expect(local).not.toHaveBeenCalled();
    expect(host.innerHTML).not.toContain(TOKEN_A);
    expect(host.querySelector('a[href*="token="]')).toBeNull();
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleLog).not.toHaveBeenCalled();
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.decline).not.toHaveBeenCalled();
  });
  it("requires the invitation after a token-free reload and never opens a query token", async () => {
    window.history.replaceState({}, "", `/avowprint/sign?token=${TOKEN_A}`);
    await act(async () => root.render(React.createElement(AvowSign)));
    expect(host.textContent).toContain("Open your original signing link");
    expect(mocks.open).not.toHaveBeenCalled();
  });
  it("survives StrictMode effect replay without losing the captured capability", async () => {
    await mount(TOKEN_A, true);
    expect(host.textContent).toContain("Synthetic agreement");
    expect(window.location.hash).toBe("");
  });
  it("enforces no-referrer for the public page and restores the prior meta on cleanup", async () => {
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "same-origin";
    document.head.append(meta);
    await mount();
    expect(meta.content).toBe("no-referrer");
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(meta.content).toBe("same-origin");
    meta.remove();
    await mount();
    expect(
      document.querySelector<HTMLMetaElement>('meta[name="referrer"]')?.content
    ).toBe("no-referrer");
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(document.querySelector('meta[name="referrer"]')).toBeNull();
  });
  it("keeps raw server errors out of the page and permits an explicit open retry", async () => {
    mocks.open.mockRejectedValueOnce(new Error(`sensitive ${TOKEN_A}`));
    mocks.check.mockRejectedValueOnce(new Error(`sensitive ${TOKEN_A}`));
    await mount();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 800));
    });
    expect(host.textContent).toContain("Could not open your invitation");
    expect(host.textContent).toContain("does not mean the invitation expired");
    expect(host.textContent).not.toContain(TOKEN_A);
    await click(button("Try opening again"));
    expect(host.textContent).toContain("Synthetic agreement");
  });
  it("recovers a lost opening response with one read-only check and no repeated open or submit", async () => {
    mocks.open.mockRejectedValueOnce(
      new Error("synthetic interrupted connection")
    );
    await mount();
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 800));
    });
    expect(host.textContent).toContain("Synthetic agreement");
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(mocks.check).toHaveBeenCalledOnce();
    expect(mocks.check).toHaveBeenCalledWith({ token: TOKEN_A });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.decline).not.toHaveBeenCalled();
    expect(host.innerHTML).not.toContain(TOKEN_A);
  });
  it.each(["FORBIDDEN", "TOO_MANY_REQUESTS"])(
    "does not automatically recheck %s or mislabel rate limits",
    async code => {
      mocks.open.mockRejectedValueOnce({
        data: { code },
        message: "This private invitation is invalid, expired or revoked.",
      });
      await mount();
      expect(host.textContent).toContain(
        code === "FORBIDDEN" ? "Invitation unavailable" : "Wait a minute"
      );
      expect(mocks.open).toHaveBeenCalledOnce();
      expect(mocks.check).not.toHaveBeenCalled();
      expect(mocks.submit).not.toHaveBeenCalled();
    }
  );
});

describe("assigned fields and intentional native signing", () => {
  it("filters foreign assignments and serializes only writable assigned values, leaving automatic name/date to the server", () => {
    const req = request({
      fields: [
        field("sig", "signature"),
        field("name", "name"),
        field("date", "date"),
        field("other", "text", true, "other-recipient"),
      ],
    });
    const assigned = assignedSigningFields(req);
    expect(assigned.map(item => item.id)).toEqual(["sig", "name", "date"]);
    expect(
      signingValues(assigned, {
        sig: "Typed",
        name: "ATTACK",
        date: "1900-01-01",
        other: "PRIVATE",
      })
    ).toEqual({ sig: "Typed" });
    expect(
      assignedSigningFields({
        ...req,
        recipient: { ...req.recipient, status: "cc" },
      })
    ).toEqual([]);
  });
  it("requires explicit signature adoption and validates every required writable field type", () => {
    const fields = [
      field("sig", "signature"),
      field("init", "initials"),
      field("text", "text"),
      field("check", "checkbox"),
      field("name", "name"),
      field("date", "date"),
      field("optional", "signature", false),
    ];
    expect(Object.keys(validateSigningEntries(fields, {}, {}))).toEqual([
      "sig",
      "init",
      "text",
      "check",
    ]);
    expect(
      validateSigningEntries(
        fields,
        { sig: "Typed", init: "TS", text: "Answer", check: true },
        {}
      )
    ).toHaveProperty("sig");
    expect(
      validateSigningEntries(
        fields,
        { sig: "Typed", init: "TS", text: "Answer", check: true },
        { sig: true }
      )
    ).toEqual({});
    expect(
      validateSigningEntries(
        [field("optional", "signature", false)],
        { optional: "Typed" },
        {}
      )
    ).toHaveProperty("optional");
  });
  it("shows server-only name/date and foreign fields never appear", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          ...request().fields,
          field("foreign-secret", "text", true, "other-recipient"),
        ],
      })
    );
    await mount();
    expect(host.textContent).not.toContain("foreign-secret");
    const name = host.querySelector<HTMLElement>(
      '[data-avow-field-preview="name"]'
    )!;
    expect(name.tagName).toBe("DIV");
    expect(name.className).toContain("pointer-events-none");
    expect(name.textContent).toBe("Synthetic Signer");
    const date = host.querySelector<HTMLElement>(
      '[data-avow-field-preview="date"]'
    )!;
    expect(date.tagName).toBe("DIV");
    expect(date.className).toContain("pointer-events-none");
    expect(date.textContent).toBe("Date at final signing");
    expect(
      host.querySelector(
        '[data-avow-field-target="name"], [data-avow-field-target="date"]'
      )
    ).toBeNull();
    expect(
      host.querySelector(
        'button[aria-label="Go to Synthetic name on page 1"], button[aria-label="Go to Synthetic date on page 1"]'
      )
    ).toBeNull();
    await click(name);
    await click(date);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await selectField("signature");
    expect(button("Next field").disabled).toBe(true);
    expect(host.querySelector("#avow-field-1, #avow-field-2")).toBeNull();
    await click(button("Back to document"));
    await createTemplate();
    await click(button("Submit signature"));
    expect(host.textContent).toContain("Complete this required field");
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("accepts exact disclosure and named signer intent during creation, then submits once without another review", async () => {
    await mount();
    expect(host.textContent).not.toContain("Complete your assigned fields");
    expect(button("Submit signature").disabled).toBe(true);
    await selectField("signature");
    expect(host.textContent).toContain(AVOW_CONSENT);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic Signer"
    );
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Synthetic Typed Signature"
    );
    expect(button("Submit signature").disabled).toBe(true);
    await click(fieldAdoption());
    await click(button("Apply field"));
    expect(button("Submit signature").disabled).toBe(false);
    expect(host.textContent).not.toContain("Review your entries");
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(nativeSubmitSchema.parse(mocks.submit.mock.calls[0][0])).toEqual({
      token: TOKEN_A,
      sourceSha256: SHA,
      consent: true,
      values: { signature: "Synthetic Typed Signature" },
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    expect(host.textContent).toContain("Your signature is recorded");
    expect(host.textContent).not.toContain("Not submitted yet");
    expect(host.querySelector("time")?.getAttribute("datetime")).toBe(
      new Date(1_800_000_000_000).toISOString()
    );
    expect(host.textContent).toContain("completed PDF is not yet available");
  });

  it("defaults to Draw and displays handwritten strokes before explicit adoption and exact consent submission", async () => {
    await mount();
    await selectField("signature");
    expect(host.querySelector("#avow-field-0")?.tagName).toBe("CANVAS");
    const pad = host.querySelector<HTMLCanvasElement>("#avow-field-0")!;
    for (const [type, x, y] of [
      ["pointerdown", 30, 100],
      ["pointermove", 100, 30],
      ["pointermove", 200, 120],
      ["pointermove", 300, 40],
      ["pointerup", 500, 110],
    ] as const) {
      await act(async () =>
        pad.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 1,
            pointerType: "pen",
            clientX: x,
            clientY: y,
            button: 0,
          })
        )
      );
    }
    await click(button("Apply field"));
    expect(host.textContent).toContain("Confirm that you adopt this drawing");
    await click(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    await click(button("Apply field"));
    expect(host.textContent).not.toContain("Review your entries");
    expect(
      host.querySelector(
        'svg[aria-label="Your drawn signature on the document"]'
      )
    ).not.toBeNull();
    expect(host.textContent).not.toContain("avow-draw:");
    await expectSavedConsent();
    await click(button("Submit signature"));
    const payload = mocks.submit.mock.calls[0][0];
    expect(nativeSubmitSchema.parse(payload)).toEqual(payload);
    expect(parseAvowDrawnSignature(payload.values.signature).points).toBe(5);
    expect(payload.sourceSha256).toBe(SHA);
    expect(mocks.submit).toHaveBeenCalledOnce();
  });
  it("locks rapid double clicks, retains values on errors, and never surfaces raw mutation errors", async () => {
    const pending = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValue(pending.promise);
    await mount();
    await fillSignature();
    await expectSavedConsent();
    const sign = button("Submit signature");
    await act(async () => {
      sign.click();
      sign.click();
    });
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(button("Submitting signature…").disabled).toBe(true);
    await act(async () => pending.reject(new Error(`private ${TOKEN_A}`)));
    expect(host.textContent).toContain("Your signature was not confirmed");
    expect(host.textContent).not.toContain(TOKEN_A);
    expect(host.querySelector("dl")).toBeNull();
    await selectField("signature");
    expect(host.querySelector<HTMLInputElement>("#avow-field-0")!.value).toBe(
      "Synthetic Typed Signature"
    );
    expect(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked
    ).toBe(true);
  });
  it("resets field-specific signature adoption when the typed signature changes", async () => {
    await mount();
    await selectField("signature");
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "First Name"
    );
    await click(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Different Name"
    );
    expect(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked
    ).toBe(false);
    await click(button("Apply field"));
    expect(host.textContent).toContain("Confirm that you adopt");
  });
  it("never enables signing when server consent does not match the shared exact terms", async () => {
    mocks.open.mockResolvedValue(request({ consentText: "Unexpected terms" }));
    await mount();
    expect(host.textContent).toContain("consent terms could not be verified");
    expect(button("Submit signature").disabled).toBe(true);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("requires an explicit decline confirmation, retains a failed reason, then applies the confirmed server state", async () => {
    mocks.decline
      .mockRejectedValueOnce(new Error(TOKEN_A))
      .mockResolvedValueOnce(request({ status: "declined", canSign: false }));
    await mount();
    await click(button("I do not want to sign"));
    expect(mocks.decline).not.toHaveBeenCalled();
    await enter(
      host.querySelector<HTMLTextAreaElement>("#avow-decline-reason")!,
      "Synthetic reason"
    );
    await click(button("Decline document"));
    expect(
      host.querySelector<HTMLTextAreaElement>("#avow-decline-reason")!.value
    ).toBe("Synthetic reason");
    expect(host.textContent).not.toContain(TOKEN_A);
    await click(button("Decline document"));
    expect(mocks.decline).toHaveBeenLastCalledWith({
      token: TOKEN_A,
      reason: "Synthetic reason",
    });
    expect(host.textContent).toContain("This request was declined");
    expect(host.querySelector("form")).toBeNull();
  });
  it.each([
    [
      "waiting",
      request({
        canSign: false,
        recipient: { ...request().recipient, status: "waiting" },
        waitingFor: ["Earlier Synthetic Signer"],
      }),
      "Waiting for your turn",
    ],
    [
      "cc",
      request({
        canSign: false,
        recipient: { ...request().recipient, status: "cc" },
      }),
      "A copy for your records",
    ],
    [
      "voided",
      request({ canSign: false, status: "voided" }),
      "This request was voided",
    ],
    [
      "declined",
      request({ canSign: false, status: "declined" }),
      "This request was declined",
    ],
    [
      "expired",
      request({ expiresAt: Date.now() - 1000 }),
      "This invitation has expired",
    ],
    [
      "completing",
      request({ canSign: false, status: "completing" }),
      "Finalizing document",
    ],
  ])(
    "renders honest %s state with no input fields or signing button",
    async (_kind, req, message) => {
      mocks.open.mockResolvedValue(req);
      await mount();
      expect(host.textContent).toContain(message);
      expect(host.querySelector("form")).toBeNull();
      expect(
        Array.from(host.querySelectorAll("button")).some(
          item => item.textContent?.trim() === "Submit signature"
        )
      ).toBe(false);
      if (["voided", "declined", "expired"].includes(String(_kind)))
        expect(mocks.fetch).not.toHaveBeenCalled();
    }
  );
});

describe("secure binary PDF lifecycle and generation fences", () => {
  it("retains agreements but fences same-tick submit on a PDF error until this source renders again", async () => {
    await mount();
    await fillSignature();
    const staleSubmit = button("Submit signature");
    await act(async () => {
      mocks.previewError?.();
      staleSubmit.click();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Document unavailable");
    expect(button("Submit signature").disabled).toBe(true);
    await click(button("Retry PDF"));
    expect(target("signature").textContent).toBe("Synthetic Typed Signature");
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it("does not offer signing until the actual PDF renderer reports its first page rendered", async () => {
    mocks.autoRender = false;
    await mount();
    expect(host.querySelector("[data-pdf-preview]")).not.toBeNull();
    expect(button("Submit signature").disabled).toBe(true);
    await act(async () => mocks.rendered?.());
    expect(button("Create signature").disabled).toBe(false);
    expect(button("Submit signature").disabled).toBe(true);
  });
  it("fetches bytes only via authenticated POST, no-store, no-referrer, without a token URL", async () => {
    const controller = new AbortController();
    const blob = await fetchSigningPdf(TOKEN_A, false, controller.signal);
    expect(mocks.fetch).toHaveBeenCalledWith("/api/avowprint/sign/document", {
      method: "POST",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: expect.objectContaining({ aborted: true }),
      headers: {
        Authorization: `Bearer ${TOKEN_A}`,
        "Content-Type": "application/json",
        Accept: "application/pdf",
      },
      body: JSON.stringify({ completed: false }),
    });
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
  });
  it("rejects non-PDF success responses and uses an honest retry state with no signing", async () => {
    mocks.fetch.mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "text/html" }),
      blob: vi.fn(),
    });
    await mount();
    expect(host.textContent).toContain("Document unavailable");
    expect(button("Submit signature").disabled).toBe(true);
    await click(button("Retry PDF"));
    expect(host.querySelector("[data-pdf-preview]")).not.toBeNull();
    expect(
      host
        .querySelector("[data-pdf-preview]")
        ?.getAttribute("data-download-enabled")
    ).toBe("false");
  });
  it("downloads the exact completed binary using a fresh authenticated POST and blob URL, never an external provider URL", async () => {
    mocks.open.mockResolvedValue(
      request({
        completed: true,
        status: "completed",
        canSign: false,
        recipient: {
          ...request().recipient,
          status: "signed",
          signedAt: 1_800_000_000_000,
        },
      })
    );
    const clicks: string[] = [];
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function () {
        clicks.push(this.href);
      });
    await mount();
    expect(mocks.fetch.mock.calls[0][1].body).toBe('{"completed":true}');
    await click(button("Download completed PDF"));
    expect(mocks.fetch).toHaveBeenCalledTimes(2);
    expect(mocks.fetch.mock.calls[1][1].method).toBe("POST");
    expect(mocks.fetch.mock.calls[1][1].headers.Authorization).toBe(
      `Bearer ${TOKEN_A}`
    );
    expect(clicks).toEqual(["blob:synthetic-2"]);
    expect(clickSpy).toHaveBeenCalledOnce();
    const downloaded = vi.mocked(URL.createObjectURL).mock.calls[1][0] as Blob;
    expect(new Uint8Array(await downloaded.arrayBuffer())).toEqual(bytes);
    expect(host.querySelector('a[href^="http"]')).toBeNull();
  });
  it("retires a late open when the invitation identity changes", async () => {
    const old = deferred<AvowPublicRequest>();
    mocks.open
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(request({ title: "New synthetic identity" }));
    await mount();
    await rotate();
    await act(async () => old.resolve(request({ title: "RETIRED IDENTITY" })));
    expect(host.textContent).toContain("New synthetic identity");
    expect(host.textContent).not.toContain("RETIRED IDENTITY");
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(mocks.fetch.mock.calls[0][1].headers.Authorization).toBe(
      `Bearer ${TOKEN_B}`
    );
  });
  it("aborts a replaced PDF request and never creates a blob for retired bytes", async () => {
    const old = deferred<ReturnType<typeof pdfResponse>>();
    mocks.fetch.mockReturnValueOnce(old.promise);
    await mount();
    const oldSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    await rotate();
    expect(oldSignal.aborted).toBe(true);
    await act(async () => old.resolve(pdfResponse()));
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
    expect(
      host.querySelector("[data-pdf-preview]")?.getAttribute("data-pdf-preview")
    ).toBe("blob:synthetic-1");
  });
  it("never applies a retired-token submit completion to a new signer identity", async () => {
    const old = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValue(old.promise);
    await mount();
    await fillSignature();
    await expectSavedConsent();
    await click(button("Submit signature"));
    mocks.open.mockResolvedValueOnce(
      request({
        title: "New synthetic invitation",
        recipient: {
          ...request().recipient,
          id: "new-signer",
          name: "New Synthetic Signer",
        },
        fields: [],
      })
    );
    await rotate();
    await act(async () =>
      old.resolve(
        request({
          completed: true,
          status: "completed",
          canSign: false,
          recipient: {
            ...request().recipient,
            status: "signed",
            signedAt: 1_800_000_000_000,
          },
        })
      )
    );
    expect(host.textContent).toContain("New synthetic invitation");
    expect(host.textContent).not.toContain(
      "Electronically signed via AvowPrint"
    );
    expect(
      mocks.fetch.mock.calls.every(
        call => call[1].body === '{"completed":false}'
      )
    ).toBe(true);
  });
  it("aborts network work and revokes owned blobs on unmount", async () => {
    await mount();
    const pdfSignal = mocks.fetch.mock.calls[0][1].signal as AbortSignal;
    const pending = deferred<ReturnType<typeof pdfResponse>>();
    mocks.fetch.mockReturnValueOnce(pending.promise);
    await click(button("Download original PDF"));
    const downloadSignal = mocks.fetch.mock.calls[1][1].signal as AbortSignal;
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(pdfSignal.aborted).toBe(true);
    expect(downloadSignal.aborted).toBe(true);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:synthetic-1");
    await act(async () => pending.resolve(pdfResponse()));
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });
});

describe("document-anchored signing editor", () => {
  it("offers top explicit electronic consent for a document with no signature fields and never invents a field", async () => {
    mocks.open.mockResolvedValue(request({ fields: [] }));
    await mount();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain(AVOW_CONSENT);
    expect(button("Submit signature").disabled).toBe(true);
    await click(host.querySelector<HTMLInputElement>("#avow-consent")!);
    expect(button("Submit signature").disabled).toBe(false);
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0]).toMatchObject({
      consent: true,
      values: {},
    });
  });

  it("keeps typed and drawn entries on the actual PDF during editing, submission, and the same signed session", async () => {
    await mount();
    await fillSignature();
    expect(
      host.querySelector('[data-avow-field-target="signature"]')?.textContent
    ).toBe("Synthetic Typed Signature");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(button("Submit signature").disabled).toBe(false);
    await expectSavedConsent();
    await click(button("Submit signature"));
    expect(
      host.querySelector('[data-avow-field-target="signature"]')
    ).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="signature"]')?.textContent
    ).toBe("Synthetic Typed Signature");
    expect(
      host.querySelector('[data-avow-field-preview="date"]')?.textContent
    ).toBe(new Date(1_800_000_000_000).toISOString().slice(0, 10));
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });
  it("retains consent during navigation but requires fresh combined adoption when the signature itself changes", async () => {
    await mount();
    await fillSignature();
    const staleSubmit = button("Submit signature");
    await act(async () => {
      target("signature").click();
      staleSubmit.click();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(fieldAdoption().checked).toBe(true);
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Changed Synthetic Signature"
    );
    expect(fieldAdoption().checked).toBe(false);
    expect(button("Submit signature").disabled).toBe(true);
    await click(button("Apply field"));
    expect(host.textContent).toContain("Confirm that you adopt");
    await click(fieldAdoption());
    await click(button("Apply field"));
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values.signature).toBe(
      "Changed Synthetic Signature"
    );
  });

  it("supports page-by-page navigation and text, initials and checkbox editing with only one active editor", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("signature", "signature"),
          { ...field("initials", "initials"), page: 2 },
          { ...field("text", "text"), page: 3 },
          { ...field("checkbox", "checkbox"), page: 3 },
        ],
      })
    );
    await mount();
    await selectField("signature");
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Synthetic Signature"
    );
    await click(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    );
    await click(button("Next field"));
    expect(host.querySelector("#avow-field-0")).toBeNull();
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    await enter(host.querySelector<HTMLInputElement>("#avow-field-1")!, "SS");
    await click(button("Next field"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-2")!,
      "Synthetic answer"
    );
    await click(button("Next field"));
    await click(host.querySelector<HTMLInputElement>("#avow-field-3")!);
    await click(button("Apply field"));
    expect(
      host.querySelector('[data-avow-field-target="initials"]')?.textContent
    ).toBe("SS");
    expect(
      host.querySelector('[data-avow-field-target="text"]')?.textContent
    ).toBe("Synthetic answer");
    expect(
      host.querySelector('[data-avow-field-target="checkbox"]')?.textContent
    ).toBe("✓");
    expect(host.textContent).not.toContain("Review your entries");
    expect(button("Submit signature").disabled).toBe(true);
    await click(host.querySelector<HTMLInputElement>("#avow-consent")!);
    await expectSavedConsent();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Signature",
      initials: "SS",
      text: "Synthetic answer",
      checkbox: true,
    });
  });
  it("does not open a field editor before its actual page has rendered", async () => {
    mocks.open.mockResolvedValue(
      request({ fields: [{ ...field("signature", "signature"), page: 3 }] })
    );
    mocks.renderedPages = [1];
    await mount();
    const nav = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Go to Synthetic signature on page 3"]'
    )!;
    await click(nav);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Loading the selected PDF page");
    mocks.renderedPages = [1, 3];
    await act(async () => root.render(React.createElement(AvowSign)));
    await new Promise(resolve => setTimeout(resolve, 0));
    await flush();
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(host.querySelector("#avow-field-0")).not.toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("has no implicit form submit or final signature action on Enter in the field editor", async () => {
    await mount();
    await selectField("signature");
    await click(button("Type signature"));
    const input = host.querySelector<HTMLInputElement>("#avow-field-0")!;
    await enter(input, "Synthetic Name");
    await act(async () =>
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
      )
    );
    expect(host.querySelector("form")).toBeNull();
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });
  it("does not overlay a completed PDF or invent submitted entries in a freshly opened signed invitation", async () => {
    mocks.open.mockResolvedValue(
      request({
        canSign: false,
        recipient: {
          ...request().recipient,
          status: "signed",
          signedAt: 1_800_000_000_000,
        },
      })
    );
    await mount();
    expect(
      host.querySelector('[data-avow-field-preview="signature"]')
    ).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="name"]')?.textContent
    ).toBe("Synthetic Signer");
    mocks.open.mockResolvedValue(
      request({
        completed: true,
        status: "completed",
        canSign: false,
        recipient: { ...request().recipient, status: "signed" },
      })
    );
    await rotate();
    expect(
      host.querySelector("[data-avow-field-preview], [data-avow-field-target]")
    ).toBeNull();
  });
});

describe("invitation-only reusable signature setup", () => {
  it("starts compact before the actual document grid, opens empty Draw only on Create, and never fills or stores on certification/navigation", async () => {
    const storage = vi.spyOn(Storage.prototype, "setItem");
    await mount();
    const toolbar = host.querySelector(
      'section[aria-label="Your signature toolbar"]'
    )!;
    const grid = host.querySelector("[data-avow-document-grid]")!;
    expect(toolbar.parentElement).toBe(grid.parentElement);
    expect(toolbar.nextElementSibling).toBe(grid);
    expect(
      toolbar.compareDocumentPosition(
        host.querySelector("[data-pdf-preview]")!
      ) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(toolbar.className).toContain("w-full");
    expect(host.querySelector("#avow-signature-template")).toBeNull();
    expect(toolbar.querySelectorAll("button")).toHaveLength(1);
    expect(button("Create signature").disabled).toBe(false);
    await click(button("Create signature"));
    expect(host.querySelector("#avow-signature-template")?.tagName).toBe(
      "CANVAS"
    );
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Certify signature"
    );
    await click(button("Cancel"));
    await createTemplate();
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Signature certified");
    expect(
      host.querySelector("[data-avow-template-preview]")?.className
    ).toContain("w-32");
    expect(target("signature").textContent).toBe("Click to sign");
    await click(button("Next signature"));
    expect(button("Apply signature")).not.toBeNull();
    expect(host.querySelector("#avow-field-0")).toBeNull();
    expect(fieldAdoption()).toBeNull();
    expect(
      host.querySelector('section[aria-label="Your signature toolbar"]')
    ).toBe(toolbar);
    await click(button("Back to document"));
    expect(target("signature").textContent).toBe("Click to sign");
    expect(storage).not.toHaveBeenCalled();
    expect(mocks.fetch).toHaveBeenCalledOnce();
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("navigates only remaining own signatures on real PDF pages, cycles blanks, skips ready fields, and never fills or submits from Next", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("name", "name"),
          field("signature", "signature"),
          field("date", "date"),
          field("text", "text"),
          { ...field("second", "signature"), page: 2 },
          field("initials", "initials"),
          {
            ...field("foreign", "signature", true, "synthetic-other"),
            page: 2,
          },
          { ...field("optional", "signature", false), page: 3 },
          field("checkbox", "checkbox"),
        ],
      })
    );
    await mount();
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    await createTemplate();
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic signature"
    );
    expect(target("signature").textContent).toBe("Click to sign");
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(
      scroll.mock.instances.some(
        node => (node as HTMLElement).dataset.pdfPageHost === "1"
      )
    ).toBe(true);
    await click(button("Apply signature"));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic second"
    );
    expect(
      scroll.mock.instances.some(
        node => (node as HTMLElement).dataset.pdfPageHost === "2"
      )
    ).toBe(true);
    await click(button("Back to document"));
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic optional"
    );
    expect(
      scroll.mock.instances.some(
        node => (node as HTMLElement).dataset.pdfPageHost === "3"
      )
    ).toBe(true);
    await click(button("Back to document"));
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic second"
    );
    expect(target("second").textContent).toBe("Click to sign");
    await click(button("Apply signature"));
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic optional"
    );
    await click(button("Apply signature"));
    expect(host.textContent).toContain(
      "All signature fields ready. Select Submit signature when ready."
    );
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Next signature"
      )
    ).toBe(false);
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(
      scroll.mock.instances.every(
        node =>
          !(node as HTMLElement).matches(
            'section[aria-label="Your signature toolbar"]'
          )
      )
    ).toBe(true);
    expect(
      host
        .querySelector('details:has(nav[aria-label="Your assigned fields"])')
        ?.hasAttribute("open")
    ).toBe(false);
    await click(button("Submit signature"));
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "Synthetic text"
    );
    expect(host.textContent).toContain("Complete this required field");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("waits for the actual lazy PDF target before opening Next signature, without scrolling the toolbar or placing ink", async () => {
    mocks.open.mockResolvedValue(
      request({ fields: [{ ...field("signature", "signature"), page: 3 }] })
    );
    mocks.renderedPages = [1];
    await mount();
    await createTemplate();
    const toolbar = host.querySelector(
      'section[aria-label="Your signature toolbar"]'
    );
    await click(button("Next signature"));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Loading the selected PDF page");
    expect(
      host.querySelector('section[aria-label="Your signature toolbar"]')
    ).toBe(toolbar);
    mocks.renderedPages = [1, 3];
    await act(async () => root.render(React.createElement(AvowSign)));
    await new Promise(resolve => setTimeout(resolve, 0));
    await flush();
    expect(button("Apply signature")).not.toBeNull();
    expect(host.querySelector("#avow-field-0")).toBeNull();
    expect(target("signature").textContent).toBe("Click to sign");
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("returns setup dialog focus to the single toolbar trigger after cancel and certification", async () => {
    await mount();
    const trigger = button("Create signature");
    trigger.focus();
    await click(trigger);
    const descriptionId = host
      .querySelector('[role="dialog"]')
      ?.getAttribute("aria-describedby");
    expect(document.getElementById(descriptionId!)?.textContent).toContain(
      "No fields are filled yet"
    );
    expect(host.querySelectorAll("button").length).toBeGreaterThan(1);
    await click(button("Cancel"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(trigger);
    await createTemplate();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(trigger);
    expect(trigger.textContent).toBe("Change signature");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(target("signature").textContent).toBe("Click to sign");
  });

  it("fences a stale apply-all handler immediately when signature certification is retired for changing ink", async () => {
    await mount();
    await createTemplate();
    const staleApply = button("Apply to all signature fields");
    await act(async () => {
      button("Change signature").click();
      staleApply.click();
    });
    expect(target("signature").textContent).toBe("Click to sign");
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    await click(button("Certify signature"));
    expect(host.textContent).toContain("Confirm that you adopt");
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("blocks empty, whitespace, malformed reserved ink and missing adoption at explicit certification, with no implicit fill", async () => {
    await mount();
    await click(button("Create signature"));
    await click(button("Certify signature"));
    expect(host.textContent).toContain("Create a signature before continuing");
    await click(button("Type signature"));
    for (const [value, message] of [
      ["   ", "Create a signature before continuing"],
      ["avow-draw:v1:[]", "Clear and redraw a complete signature"],
      [
        "Synthetic Not Yet Adopted",
        "Confirm that you adopt this as your electronic signature",
      ],
    ]) {
      await enter(
        host.querySelector<HTMLInputElement>("#avow-signature-template")!,
        value
      );
      await click(button("Certify signature"));
      expect(host.textContent).toContain(message);
      expect(host.textContent).not.toContain("Signature certified");
      expect(target("signature").textContent).toBe("Click to sign");
    }
    await click(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
    );
    expect(target("signature").textContent).toBe("Click to sign");
    await click(button("Certify signature"));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(target("signature").textContent).toBe("Click to sign");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("applies all required and optional own signatures only, explains replacement, and preserves all other entries and the frozen submission hash", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("signature", "signature"),
          field("name", "name"),
          field("date", "date"),
          field("second", "signature"),
          field("optional", "signature", false),
          field("initials", "initials"),
          field("text", "text"),
          field("checkbox", "checkbox"),
          field("foreign-signature", "signature", true, "synthetic-other"),
        ],
      })
    );
    await mount();
    await selectField("signature");
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Synthetic Previous Signature"
    );
    await click(fieldAdoption());
    await click(button("Apply field"));
    await selectField("initials");
    await enter(host.querySelector<HTMLInputElement>("#avow-field-5")!, "SY");
    await click(button("Apply field"));
    await selectField("text");
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-6")!,
      "Synthetic preserved answer"
    );
    await click(button("Apply field"));
    await selectField("checkbox");
    await click(host.querySelector<HTMLInputElement>("#avow-field-7")!);
    await click(button("Apply field"));
    await createTemplate();
    expect(host.textContent).toContain(
      "This replaces 1 of your already entered signatures"
    );
    await click(button("Apply to all signature fields"));
    for (const id of ["signature", "second", "optional"])
      expect(target(id).textContent).toBe("Synthetic Reusable Signature");
    expect(target("initials").textContent).toBe("SY");
    expect(target("text").textContent).toBe("Synthetic preserved answer");
    expect(target("checkbox").textContent).toBe("✓");
    expect(host.textContent).not.toContain("foreign-signature");
    expect(
      host.querySelector('[data-avow-field-preview="name"]')?.textContent
    ).toBe("Synthetic Signer");
    expect(
      host.querySelector('[data-avow-field-preview="date"]')?.textContent
    ).toBe("Date at final signing");
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(host.textContent).not.toContain("Review your entries");
    const review = host.querySelector("[data-pdf-preview]")!;
    expect(review.textContent).toContain("Synthetic Reusable Signature");
    expect(review.textContent).toContain("Synthetic Signer");
    expect(review.textContent).toContain("Date at final signing");
    expect(button("Submit signature").disabled).toBe(false);
    await expectSavedConsent();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0][0]).toMatchObject({
      sourceSha256: SHA,
      consent: true,
      values: {
        signature: "Synthetic Reusable Signature",
        second: "Synthetic Reusable Signature",
        optional: "Synthetic Reusable Signature",
        initials: "SY",
        text: "Synthetic preserved answer",
        checkbox: true,
      },
    });
    expect(Object.keys(mocks.submit.mock.calls[0][0].values)).toEqual([
      "signature",
      "second",
      "optional",
      "initials",
      "text",
      "checkbox",
    ]);
  });

  it("reuses an unchanged adopted template individually without redrawing or renewed adoption and still allows a distinct typed signature", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("signature", "signature"),
          field("second", "signature"),
          field("distinct", "signature"),
        ],
      })
    );
    await mount();
    await createTemplate();
    for (const id of ["signature", "second", "distinct"])
      expect(target(id).textContent).toBe("Click to sign");
    for (const id of ["signature", "second"]) {
      await selectField(id);
      expect(fieldAdoption()).toBeNull();
      expect(
        host.querySelector('canvas[aria-label="Signature drawing pad"]')
      ).toBeNull();
      await click(button("Apply signature"));
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(target(id).textContent).toBe("Synthetic Reusable Signature");
    }
    await selectField("distinct");
    await click(button("Use a different signature"));
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-2")!,
      "Synthetic Distinct Signature"
    );
    expect(fieldAdoption().checked).toBe(false);
    await click(button("Apply field"));
    expect(host.textContent).toContain("Confirm that you adopt");
    await click(fieldAdoption());
    await click(button("Apply field"));
    expect(host.textContent).not.toContain("Review your entries");
    expect(host.querySelector("[data-pdf-preview]")?.textContent).toContain(
      "Synthetic Distinct Signature"
    );
    await expectSavedConsent();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Reusable Signature",
      second: "Synthetic Reusable Signature",
      distinct: "Synthetic Distinct Signature",
    });
  });

  it("skips interleaved automatic name/date fields in Next navigation while retaining them on the PDF", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("name", "name"),
          field("signature", "signature"),
          field("date", "date"),
          field("text", "text"),
          field("name2", "name"),
        ],
      })
    );
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    await selectField("signature");
    await click(button("Next field"));
    expect(host.querySelector("#avow-field-1")).toBeNull();
    expect(host.querySelector("#avow-field-2")).toBeNull();
    expect(host.querySelector("#avow-field-3")).not.toBeNull();
    expect(button("Next field").disabled).toBe(true);
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-3")!,
      "Synthetic answer"
    );
    await click(button("Apply field"));
    const nav = host.querySelector('nav[aria-label="Your assigned fields"]')!;
    expect(nav.querySelectorAll("button")).toHaveLength(2);
    expect(host.textContent).not.toContain("Review your entries");
    expect(host.querySelector("[data-pdf-preview]")?.textContent).toContain(
      "Synthetic Signer"
    );
    expect(host.querySelector("[data-pdf-preview]")?.textContent).toContain(
      "Date at final signing"
    );
  });

  it("retains a single certification after apply/Next/text edits and fences same-tick stale submit without review", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [field("signature", "signature"), field("text", "text")],
      })
    );
    await mount();
    await createTemplate();
    await click(button("Next signature"));
    await click(button("Apply signature"));
    const staleSubmit = button("Submit signature");
    await act(async () => {
      button("Apply to all signature fields").click();
      staleSubmit.click();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(button("Submit signature").disabled).toBe(false);
    await selectField("text");
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-1")!,
      "Current answer"
    );
    await click(button("Apply field"));
    expect(button("Submit signature").disabled).toBe(false);
    expect(host.textContent).not.toContain("Review your entries");
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Reusable Signature",
      text: "Current answer",
    });
  });

  it("template changes require fresh adoption and electronic consent without silently replacing existing ink", async () => {
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    expect(host.textContent).not.toContain("Review your entries");
    await expectSavedConsent();
    const staleSign = button("Submit signature");
    await act(async () => {
      button("Change signature").click();
      staleSign.click();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(host.querySelector("#avow-consent")).toBeNull();
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    await enter(
      host.querySelector<HTMLInputElement>("#avow-signature-template")!,
      "Synthetic Revised Template"
    );
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    await click(button("Certify signature"));
    expect(host.textContent).toContain(
      "Confirm that you adopt this as your electronic signature"
    );
    await click(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
    );
    await click(button("Draw signature"));
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    expect(host.querySelector("#avow-signature-template")?.tagName).toBe(
      "CANVAS"
    );
    await click(button("Cancel"));
    await selectField("signature");
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Apply signature"
      )
    ).toBe(false);
    expect(host.querySelector<HTMLInputElement>("#avow-field-0")?.value).toBe(
      "Synthetic Reusable Signature"
    );
    expect(fieldAdoption().checked).toBe(false);
    expect(button("Submit signature").disabled).toBe(true);
  });

  it("can apply drawn template ink to all signatures and display the same visible canonical strokes", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [field("signature", "signature"), field("second", "signature")],
      })
    );
    await mount();
    await click(button("Create signature"));
    const pad = host.querySelector<HTMLCanvasElement>(
      "#avow-signature-template"
    )!;
    for (const [type, x, y] of [
      ["pointerdown", 30, 100],
      ["pointermove", 100, 30],
      ["pointermove", 200, 120],
      ["pointermove", 300, 40],
      ["pointerup", 500, 110],
    ] as const) {
      await act(async () =>
        pad.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 1,
            pointerType: "pen",
            clientX: x,
            clientY: y,
            button: 0,
          })
        )
      );
    }
    await click(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
    );
    await click(button("Certify signature"));
    await click(button("Apply to all signature fields"));
    for (const id of ["signature", "second"])
      expect(
        target(id).querySelector(
          'svg[aria-label="Your drawn signature on the document"]'
        )
      ).not.toBeNull();
    expect(host.textContent).not.toContain("Review your entries");
    expect(
      host.querySelectorAll(
        'svg[aria-label="Your drawn signature on the document"]'
      )
    ).toHaveLength(2);
    expect(host.textContent).not.toContain("avow-draw:");
    await expectSavedConsent();
    await click(button("Submit signature"));
    const values = mocks.submit.mock.calls[0][0].values;
    expect(values.signature).toBe(values.second);
    expect(parseAvowDrawnSignature(values.signature).points).toBe(5);
  });

  it.each(["recipient", "source", "request"])(
    "retires the reusable template and ink when refreshed %s identity changes",
    async kind => {
      await mount();
      await createTemplate();
      await click(button("Apply to all signature fields"));
      const next =
        kind === "recipient"
          ? request({
              recipient: { ...request().recipient, id: "synthetic-new-signer" },
              fields: [
                field(
                  "new-signature",
                  "signature",
                  true,
                  "synthetic-new-signer"
                ),
              ],
            })
          : kind === "source"
            ? request({ sourceSha256: "b".repeat(64) })
            : request({ id: "synthetic-new-request" });
      mocks.open.mockResolvedValueOnce(next);
      await click(button("Check request status"));
      expect(host.querySelector("#avow-signature-template")).toBeNull();
      expect(button("Create signature")).not.toBeNull();
      expect(
        host.querySelector<HTMLInputElement>(
          "#avow-signature-template-adoption"
        )
      ).toBeNull();
      expect(host.textContent).not.toContain("Synthetic Reusable Signature");
      expect(
        target(kind === "recipient" ? "new-signature" : "signature").textContent
      ).toBe("Click to sign");
      expect(mocks.fetch).toHaveBeenCalledTimes(2);
      expect(mocks.submit).not.toHaveBeenCalled();
    }
  );

  it("does not reuse a template after capability rotation or accept a same-tick retired apply click", async () => {
    await mount();
    await createTemplate();
    const oldApply = button("Apply to all signature fields");
    await act(async () => {
      window.history.replaceState({}, "", `/avowprint/sign#token=${TOKEN_B}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      oldApply.click();
    });
    await flush();
    expect(host.querySelector("#avow-signature-template")).toBeNull();
    expect(button("Create signature")).not.toBeNull();
    expect(target("signature").textContent).toBe("Click to sign");
    expect(host.textContent).not.toContain("Synthetic Reusable Signature");
    await selectField("signature");
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Apply signature"
      )
    ).toBe(false);
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("blocks setup before source render and after PDF errors, allowing reuse only after the original renders again", async () => {
    mocks.autoRender = false;
    await mount();
    expect(button("Create signature").disabled).toBe(true);
    expect(host.querySelector("#avow-signature-template")).toBeNull();
    await act(async () => mocks.rendered?.());
    await createTemplate();
    const staleApply = button("Apply to all signature fields");
    await act(async () => {
      mocks.previewError?.();
      staleApply.click();
    });
    expect(button("Apply to all signature fields").disabled).toBe(true);
    await click(button("Retry PDF"));
    expect(button("Apply to all signature fields").disabled).toBe(true);
    await act(async () => mocks.rendered?.());
    expect(target("signature").textContent).toBe("Click to sign");
    await click(button("Apply to all signature fields"));
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("fences template apply and field reuse immediately during declining and a pending status check", async () => {
    await mount();
    await createTemplate();
    const staleApply = button("Apply to all signature fields");
    await act(async () => {
      button("I do not want to sign").click();
      staleApply.click();
    });
    expect(target("signature")).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="signature"]')
    ).toBeNull();
    expect(button("Apply to all signature fields").disabled).toBe(true);
    await click(button("Keep reviewing"));
    expect(target("signature").textContent).toBe("Click to sign");
    await selectField("signature");
    const staleUse = button("Apply signature");
    const pending = deferred<AvowPublicRequest>();
    mocks.open.mockReturnValueOnce(pending.promise);
    await act(async () => {
      button("Check request status").click();
      staleUse.click();
    });
    await act(async () => pending.resolve(request()));
    expect(target("signature").textContent).toBe("Click to sign");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("blocks same-tick expired apply/reuse actions even before the expiry timer rerenders", async () => {
    await mount();
    await createTemplate();
    const staleApply = button("Apply to all signature fields");
    await selectField("signature");
    const staleUse = button("Apply signature");
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7_200_000);
    await act(async () => {
      staleApply.click();
      staleUse.click();
    });
    expect(target("signature").textContent).toBe("Click to sign");
    expect(fieldAdoption()).toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("blocks template and field actions while a final submission is action-locked", async () => {
    const pending = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValueOnce(pending.promise);
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    expect(host.textContent).not.toContain("Review your entries");
    await expectSavedConsent();
    const apply = button("Apply to all signature fields");
    const edit = button("Change signature");
    await act(async () => {
      button("Submit signature").click();
      apply.click();
      edit.click();
    });
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(host.querySelector("#avow-signature-template-adoption")).toBeNull();
    expect(button("Submitting signature…").disabled).toBe(true);
    expect(host.querySelector("[data-pdf-preview]")?.textContent).toContain(
      "Synthetic Reusable Signature"
    );
    await act(async () =>
      pending.reject(new Error("synthetic pending failure"))
    );
  });

  it.each([
    "signed",
    "waiting",
    "cc",
    "voided",
    "declined",
    "expired",
    "completing",
    "completed",
    "unavailable",
  ])(
    "offers no signature setup or reuse after refreshed %s state",
    async kind => {
      await mount();
      await createTemplate();
      const oldApply = button("Apply to all signature fields");
      const base = request();
      const next = ["signed", "waiting", "cc"].includes(kind)
        ? request({
            canSign: false,
            recipient: {
              ...base.recipient,
              status: kind as "signed" | "waiting" | "cc",
            },
          })
        : kind === "expired"
          ? request({ expiresAt: Date.now() - 1 })
          : kind === "unavailable"
            ? request({ canSign: false })
            : request({
                canSign: false,
                status: kind as
                  | "voided"
                  | "declined"
                  | "completing"
                  | "completed",
                completed: kind === "completed",
              });
      mocks.open.mockResolvedValueOnce(next);
      await click(button("Check request status"));
      await click(oldApply);
      expect(
        host.querySelector('section[aria-label="Your signature toolbar"]')
      ).toBeNull();
      expect(host.querySelector('[role="dialog"]')).toBeNull();
      expect(
        host.querySelector('[data-avow-field-target="signature"]')
      ).toBeNull();
      expect(host.textContent).not.toContain("Synthetic Reusable Signature");
      expect(mocks.submit).not.toHaveBeenCalled();
    }
  );
});

describe("signature template source and field appearance fences", () => {
  it("allows a distinct drawing after using a saved typed template without changing the template or another field", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [field("signature", "signature"), field("second", "signature")],
      })
    );
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    await selectField("second");
    await click(button("Use a different signature"));
    await click(button("Draw signature"));
    expect(fieldAdoption().checked).toBe(false);
    const pad = host.querySelector<HTMLCanvasElement>("#avow-field-1")!;
    for (const [type, x, y] of [
      ["pointerdown", 30, 100],
      ["pointermove", 100, 30],
      ["pointermove", 200, 120],
      ["pointermove", 300, 40],
      ["pointerup", 500, 110],
    ] as const) {
      await act(async () =>
        pad.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            pointerId: 2,
            pointerType: "pen",
            clientX: x,
            clientY: y,
            button: 0,
          })
        )
      );
    }
    await click(button("Apply field"));
    expect(host.textContent).toContain("Confirm that you adopt this drawing");
    await click(fieldAdoption());
    await click(button("Apply field"));
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    expect(
      target("second").querySelector(
        'svg[aria-label="Your drawn signature on the document"]'
      )
    ).not.toBeNull();
    expect(host.textContent).toContain("Signature certified");
    expect(host.textContent).not.toContain("Review your entries");
    await expectSavedConsent();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values.signature).toBe(
      "Synthetic Reusable Signature"
    );
    expect(
      parseAvowDrawnSignature(mocks.submit.mock.calls[0][0].values.second)
        .points
    ).toBe(5);
  });

  it("ignores retired same-source renderer callbacks until the new owned PDF URL renders", async () => {
    await mount();
    await createTemplate();
    const oldRendered = mocks.rendered;
    const oldError = mocks.previewError;
    await act(async () => oldError?.());
    mocks.autoRender = false;
    await click(button("Retry PDF"));
    expect(button("Apply to all signature fields").disabled).toBe(true);
    await act(async () => {
      oldRendered?.();
      oldError?.();
    });
    expect(button("Apply to all signature fields").disabled).toBe(true);
    expect(
      host.querySelector('[data-pdf-preview="blob:synthetic-2"]')
    ).not.toBeNull();
    await act(async () => mocks.rendered?.());
    expect(button("Apply to all signature fields").disabled).toBe(false);
    expect(target("signature").textContent).toBe("Click to sign");
    await click(button("Apply to all signature fields"));
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

function expectPdfFinal() {
  const documentSection = host.querySelector(
    'section[aria-label="Document review"]'
  )!;
  expect(documentSection).not.toBeNull();
  expect(documentSection.nextElementSibling).toBeNull();
  const preview = host.querySelector<HTMLElement>("[data-pdf-preview]");
  if (preview) {
    let node: HTMLElement = preview;
    while (node !== host) {
      expect(
        node.nextElementSibling,
        `Content after ${node.tagName}`
      ).toBeNull();
      node = node.parentElement!;
    }
    for (const selector of [
      'section[aria-label="Signing details"]',
      'section[aria-label="Your signature toolbar"]',
      "summary",
      "button",
    ]) {
      for (const control of host.querySelectorAll(selector)) {
        if (preview.contains(control)) continue; // Document-local overlay targets are intentional.
        expect(
          control.compareDocumentPosition(preview) &
            Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
      }
    }
  }
  expect(host.querySelector("footer, aside")).toBeNull();
  expect(host.querySelector("[data-avow-document-grid]")?.className).toContain(
    "flex-col"
  );
}

const appearanceFailure =
  "These entries cannot fit the frozen signing fields or use unsupported characters. Shorten the text/signature, or ask the sender to void and correct the field layout. No signature was recorded.";
const compactAppearanceFailure =
  "These entries cannot fit the frozen signing fields or use unsupported characters. Adopt a shorter supported signature mark, draw it, or ask the sender to void and provide a larger box. No signature was recorded.";

describe("top-only explicit submission", () => {
  it.each(["Total Loss packet", "Standalone document"])(
    "removes the oversized card and puts the sole Submit at the top right for %s",
    async kind => {
      mocks.open.mockResolvedValue(request({ title: `Synthetic ${kind}` }));
      await mount();
      const heading = host.querySelector<HTMLElement>(
        "[data-avow-signing-heading]"
      )!;
      const submit = button("Submit signature");
      expect(heading.contains(submit)).toBe(true);
      expect(submit.parentElement?.className).toContain("justify-between");
      expect(
        host.querySelectorAll("[data-avow-signing-heading] button")
      ).toHaveLength(1);
      const details = host.querySelector<HTMLElement>(
        'section[aria-label="Signing details"]'
      )!;
      expect(details.className).not.toMatch(/border|rounded|shadow|p-5|p-6/);
      expect(host.textContent).not.toContain("Complete your assigned fields");
      expect(host.textContent).not.toContain("Not submitted yet");
      expect(host.textContent).not.toContain("fields ready");
      expect(host.textContent).not.toContain(
        "Electronic consent and signature adoption saved"
      );
      expect(
        host.querySelector<HTMLDetailsElement>("[data-avow-signing-options]")
          ?.open
      ).toBe(false);
      expectPdfFinal();
      await createTemplate();
      await click(button("Apply to all signature fields"));
      expect(submit.disabled).toBe(false);
      expect(mocks.submit).not.toHaveBeenCalled();
      await click(submit);
      expect(mocks.submit).toHaveBeenCalledOnce();
      expect(mocks.submit.mock.calls[0][0]).toMatchObject({
        consent: true,
        sourceSha256: SHA,
        values: { signature: "Synthetic Reusable Signature" },
      });
      expect(host.textContent).toContain("Your signature is recorded");
      expect(
        host.querySelector("[data-avow-signing-heading] button")
      ).toBeNull();
      expectPdfFinal();
    }
  );

  it.each([320, 375, 768, 1280, 1920])(
    "keeps every signing/status/download/fingerprint control before the final PDF at width %i",
    async width => {
      vi.stubGlobal("innerWidth", width);
      await mount();
      expectPdfFinal();
      expect(
        button("Submit signature").getAttribute("aria-label") ??
          button("Submit signature").textContent
      ).toBe("Submit signature");
      await createTemplate();
      await click(button("Apply to all signature fields"));
      expectPdfFinal();
      await selectField("signature");
      expectPdfFinal();
      await click(button("Back to document"));
      await click(button("I do not want to sign"));
      expectPdfFinal();
      await click(button("Keep reviewing"));
      await click(button("Submit signature"));
      expect(host.textContent).toContain("Your signature is recorded");
      expectPdfFinal();
    }
  );

  it.each([
    "waiting",
    "cc",
    "signed",
    "completed",
    "voided",
    "declined",
    "expired",
    "pdf-error",
  ])(
    "keeps status and document information top-only in %s state",
    async kind => {
      const base = request();
      const req = ["waiting", "cc", "signed"].includes(kind)
        ? {
            ...base,
            canSign: false,
            recipient: {
              ...base.recipient,
              status: kind as "waiting" | "cc" | "signed",
            },
          }
        : kind === "completed"
          ? {
              ...base,
              completed: true,
              status: "completed" as const,
              canSign: false,
              recipient: { ...base.recipient, status: "signed" as const },
            }
          : kind === "expired"
            ? { ...base, expiresAt: Date.now() - 1 }
            : ["voided", "declined"].includes(kind)
              ? {
                  ...base,
                  status: kind as "voided" | "declined",
                  canSign: false,
                }
              : base;
      mocks.open.mockResolvedValue(req);
      if (kind === "pdf-error")
        mocks.fetch.mockRejectedValueOnce(new Error("synthetic offline"));
      await mount();
      expectPdfFinal();
      expect(mocks.submit).not.toHaveBeenCalled();
    }
  );

  it("shows the exact safe appearance rejection at the top, retains consent and entries, and allows an explicit corrected retry", async () => {
    mocks.submit.mockRejectedValueOnce({
      data: { code: "BAD_REQUEST" },
      message: appearanceFailure,
    });
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(host.textContent).toContain(appearanceFailure);
    expect(host.textContent).not.toContain("Complete your assigned fields");
    expect(button("Submit signature").disabled).toBe(false);
    expect(host.textContent).not.toContain(
      "consent terms could not be verified"
    );
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    expect(button("Submit signature").disabled).toBe(false);
    expectPdfFinal();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("Your signature is recorded");
  });

  it.each([appearanceFailure, compactAppearanceFailure])("retains combined mark adoption, consent and values after definitive fit rejection %s and permits only an explicit corrected retry", async message => {
    const base = request({ fields: [field("signature", "signature"), field("initials", "initials"), field("name", "name"), field("date", "date")] });
    mocks.open.mockResolvedValue(base);
    mocks.submit.mockRejectedValueOnce({ data: { code: "BAD_REQUEST" }, message });
    await mount();
    await createTemplate("Synthetic Reusable Signature", true, true, "SY");
    await click(button("Apply signature and initials"));
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(host.textContent).toContain(message);
    expect(host.textContent).not.toContain("Submission outcome unconfirmed");
    expect(host.textContent).toContain("Signature and initials certified");
    expect(target("signature").textContent).toBe("Synthetic Reusable Signature");
    expect(target("initials").textContent).toBe("SY");
    expect(button("Submit signature").disabled).toBe(false);
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(mocks.check).not.toHaveBeenCalled();
    await selectField("signature");
    await click(button("Use a different signature"));
    expect(fieldAdoption().checked).toBe(true);
    await enter(host.querySelector<HTMLInputElement>("#avow-field-0")!, "Short Mark");
    if (!fieldAdoption().checked) await click(fieldAdoption());
    await click(button("Apply field"));
    expect(target("signature").textContent).toBe("Short Mark");
    expect(target("initials").textContent).toBe("SY");
    expect(button("Submit signature").disabled).toBe(false);
    expect(mocks.submit).toHaveBeenCalledOnce();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledTimes(2);
    expect(mocks.submit.mock.calls[1][0]).toMatchObject({ sourceSha256: SHA, consent: true, values: { signature: "Short Mark", initials: "SY" } });
    expect(mocks.open).toHaveBeenCalledOnce();
    expect(mocks.check).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Your signature is recorded");
  });

  it("requires a successful explicit status check after an unknown outcome and retains the same invitation's agreements", async () => {
    const base = request();
    mocks.open.mockResolvedValue(base);
    mocks.submit.mockRejectedValueOnce(
      new Error(`private database ${TOKEN_A}`)
    );
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    const staleSubmit = button("Submit signature");
    await click(staleSubmit);
    expect(button("Submit signature").disabled).toBe(true);
    expect(host.textContent).toContain("Submission outcome unconfirmed");
    expect(host.textContent).not.toContain(TOKEN_A);
    expect(host.textContent).not.toContain("private database");
    await click(staleSubmit);
    expect(mocks.submit).toHaveBeenCalledOnce();
    mocks.open.mockRejectedValueOnce(new Error("private status error"));
    await click(button("Check request status"));
    expect(button("Submit signature").disabled).toBe(true);
    await click(button("Check request status"));
    expect(button("Submit signature").disabled).toBe(false);
    expect(host.textContent).not.toContain("Submission outcome unconfirmed");
    expect(button("Submit signature").disabled).toBe(false);
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    expect(mocks.submit).toHaveBeenCalledOnce();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledTimes(2);
  });

  it("never retries if the explicit status check confirms this signature already recorded", async () => {
    const base = request();
    mocks.open.mockResolvedValue(base);
    mocks.submit.mockRejectedValueOnce(
      new Error("synthetic uncertain outcome")
    );
    await mount();
    await fillSignature();
    const staleSubmit = button("Submit signature");
    await click(staleSubmit);
    mocks.open.mockResolvedValueOnce({
      ...base,
      canSign: false,
      recipient: { ...base.recipient, status: "signed" },
    });
    await click(button("Check request status"));
    expect(host.textContent).toContain("Your signature is recorded");
    expect(host.textContent).not.toContain("Not submitted yet");
    await click(staleSubmit);
    expect(mocks.submit).toHaveBeenCalledOnce();
    expectPdfFinal();
  });

  it("validates initials, text and checkbox-only documents without requiring a signature template or repeated consent", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("initials", "initials"),
          field("text", "text"),
          field("checkbox", "checkbox"),
          field("name", "name"),
          field("date", "date"),
          field("foreign", "text", true, "another-signer"),
        ],
      })
    );
    await mount();
    expect(
      host.querySelector('section[aria-label="Your initials toolbar"]')
    ).not.toBeNull();
    expect(host.querySelector("#avow-signature-template")).toBeNull();
    await click(host.querySelector<HTMLInputElement>("#avow-consent")!);
    await click(button("Submit signature"));
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Complete this required field");
    await enter(host.querySelector<HTMLInputElement>("#avow-field-0")!, "SS");
    await click(button("Next field"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-1")!,
      "Synthetic answer"
    );
    await click(button("Next field"));
    expect(host.textContent).toContain("This required box must be checked");
    await click(host.querySelector<HTMLInputElement>("#avow-field-2")!);
    await click(button("Apply field"));
    expect(host.querySelector<HTMLInputElement>("#avow-consent")?.checked).toBe(
      false
    );
    await click(host.querySelector<HTMLInputElement>("#avow-consent")!);
    expect(host.querySelector<HTMLInputElement>("#avow-consent")?.checked).toBe(
      true
    );
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0][0]).toMatchObject({
      consent: true,
      sourceSha256: SHA,
      values: { initials: "SS", text: "Synthetic answer", checkbox: true },
    });
  });

  it("fences an old submit closure after a same-tick text mutation then submits the latest entries without a review click", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [field("signature", "signature"), field("text", "text")],
      })
    );
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    await selectField("text");
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-1")!,
      "Old answer"
    );
    const submitNode = button("Submit signature");
    const propsKey = Object.keys(submitNode).find(key =>
      key.startsWith("__reactProps$")
    )!;
    const staleHandler = (
      submitNode as unknown as Record<string, { onClick: () => void }>
    )[propsKey].onClick;
    const text = host.querySelector<HTMLInputElement>("#avow-field-1")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(text, "Latest answer");
      text.dispatchEvent(new Event("input", { bubbles: true }));
      text.dispatchEvent(new Event("change", { bubbles: true }));
      staleHandler();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Apply field"));
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0][0].values.text).toBe("Latest answer");
  });

  it.each(["name", "email", "expiry", "consent"])(
    "requires fresh agreement when refreshed %s context changes",
    async kind => {
      const base = request();
      mocks.open.mockResolvedValue(base);
      await mount();
      await createTemplate();
      await click(button("Apply to all signature fields"));
      const next =
        kind === "name"
          ? {
              ...base,
              recipient: { ...base.recipient, name: "Changed Synthetic Name" },
            }
          : kind === "email"
            ? {
                ...base,
                recipient: {
                  ...base.recipient,
                  email: "changed@example.invalid",
                },
              }
            : kind === "expiry"
              ? { ...base, expiresAt: base.expiresAt + 1000 }
              : { ...base, consentText: "Changed terms" };
      mocks.open.mockResolvedValueOnce(next);
      await click(button("Check request status"));
      expect(button("Submit signature").disabled).toBe(true);
      expect(host.textContent).not.toContain("Signature certified");
      expect(button("Create signature").disabled).toBe(kind === "consent");
      expect(mocks.submit).not.toHaveBeenCalled();
    }
  );

  it("never treats arbitrary BAD_REQUEST, internal or network text as a safe validation message", () => {
    for (const error of [
      null,
      new Error(TOKEN_A),
      { data: { code: "BAD_REQUEST" }, message: `private ${TOKEN_A}` },
      { data: { code: "INTERNAL_SERVER_ERROR" }, message: appearanceFailure },
      { data: { code: "INTERNAL_SERVER_ERROR" }, message: compactAppearanceFailure },
      { data: { code: "BAD_REQUEST" }, message: `${compactAppearanceFailure} private ${TOKEN_A}` },
    ]) {
      expect(signingSubmissionError(error)).toContain(
        "Check the request status"
      );
      expect(signingSubmissionError(error)).not.toContain(TOKEN_A);
      expect(signingSubmissionError(error)).not.toContain(
        "No signature was recorded"
      );
    }
    expect(
      signingSubmissionError({
        data: { code: "BAD_REQUEST" },
        message: appearanceFailure,
      })
    ).toContain(appearanceFailure);
    expect(signingSubmissionError({ data: { code: "BAD_REQUEST" }, message: compactAppearanceFailure })).toContain(compactAppearanceFailure);
  });
});

describe("last field submission prompt", () => {
  it("scrolls the explicit top Submit into view only once after the last required entry and never submits automatically", async () => {
    const scroll = vi
      .spyOn(HTMLElement.prototype, "scrollIntoView")
      .mockImplementation(() => {});
    await mount();
    await createTemplate();
    const submit = button("Submit signature");
    await click(button("Apply to all signature fields"));
    expect(scroll.mock.instances.filter(node => node === submit)).toHaveLength(
      1
    );
    expect(host.textContent).not.toContain("Complete your assigned fields");
    expect(button("Submit signature").disabled).toBe(false);
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Apply to all signature fields"));
    expect(scroll.mock.instances.filter(node => node === submit)).toHaveLength(
      1
    );
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe("bounded submission response recovery", () => {
  it("confirms an already recorded signature after a lost response without submitting twice", async () => {
    const pending = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValueOnce(pending.promise);
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    mocks.open.mockResolvedValueOnce(
      request({
        recipient: {
          ...request().recipient,
          status: "signed",
          signedAt: Date.now(),
        },
        canSign: false,
      })
    );
    vi.useFakeTimers();
    await click(button("Submit signature"));
    expect(button("Submitting signature…").disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(host.textContent).toContain("Your signature is recorded");
    expect(host.textContent).not.toContain("Submitting signature");
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.open).toHaveBeenCalledTimes(2);
    await act(async () => pending.resolve(request()));
    expect(host.textContent).toContain("Your signature is recorded");
    expect(host.querySelector("[data-avow-signing-heading] button")).toBeNull();
  });

  it("bounds an inconclusive status check, retains entries and blocks replay until explicit confirmation", async () => {
    const pending = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValueOnce(pending.promise);
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    mocks.open.mockReturnValueOnce(new Promise<AvowPublicRequest>(() => {}));
    vi.useFakeTimers();
    await click(button("Submit signature"));
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(button("Checking signature status…").disabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(host.textContent).toContain("Submission outcome unconfirmed");
    expect(button("Submit signature").disabled).toBe(true);
    expect(button("Check request status").disabled).toBe(false);
    expect(target("signature").textContent).toBe(
      "Synthetic Reusable Signature"
    );
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    mocks.open.mockResolvedValueOnce(
      request({
        recipient: {
          ...request().recipient,
          status: "signed",
          signedAt: Date.now(),
        },
        canSign: false,
      })
    );
    await click(button("Check request status"));
    expect(host.textContent).toContain("Your signature is recorded");
    await act(async () => pending.reject(new Error("late network failure")));
    expect(host.textContent).toContain("Your signature is recorded");
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it("does not unlock a second submit from an active automatic status response while the first POST is unresolved", async () => {
    mocks.submit.mockReturnValueOnce(new Promise<AvowPublicRequest>(() => {}));
    await mount();
    await createTemplate();
    await click(button("Apply to all signature fields"));
    vi.useFakeTimers();
    await click(button("Submit signature"));
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(host.textContent).toContain("Submission outcome unconfirmed");
    expect(button("Submit signature").disabled).toBe(true);
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it("clears an endless original-download spinner and allows an explicit download retry", async () => {
    await mount();
    mocks.fetch.mockReturnValueOnce(new Promise<Response>(() => {}));
    vi.useFakeTimers();
    await click(button("Download original PDF"));
    expect(button("Downloading…").disabled).toBe(true);
    const signal = mocks.fetch.mock.calls.at(-1)![1].signal as AbortSignal;
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(signal.aborted).toBe(true);
    expect(button("Download original PDF").disabled).toBe(false);
    expect(host.textContent).toContain("The document could not be downloaded");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("bounds the full PDF response body, not only response headers", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    mocks.fetch.mockResolvedValueOnce({
      ok: true,
      headers: new Headers({ "content-type": "application/pdf" }),
      blob: () => new Promise<Blob>(() => {}),
    });
    const pending = fetchSigningPdf(TOKEN_A, false, controller.signal);
    const assertion = expect(pending).rejects.toMatchObject({
      name: "AvowSigningTimeoutError",
    });
    await vi.advanceTimersByTimeAsync(30_000);
    await assertion;
    expect((mocks.fetch.mock.calls[0][1].signal as AbortSignal).aborted).toBe(
      true
    );
  });
});

function clickHandler(node: HTMLElement): () => void {
  const key = Object.keys(node).find(key => key.startsWith("__reactProps$"))!;
  const handler = (
    node as unknown as Record<string, { onClick: (event: MouseEvent) => void }>
  )[key].onClick;
  return () => handler(new MouseEvent("click", { bubbles: true }));
}

async function createInitialsTemplate(value = "SY") {
  await click(button("Create initials"));
  await enter(
    host.querySelector<HTMLInputElement>("#avow-initials-template")!,
    value
  );
  await click(
    host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
  );
  await click(button("Certify initials"));
}

const combinedFields = () => [
  field("signature", "signature"),
  field("initials", "initials"),
  field("optional-initials", "initials", false),
  field("foreign-initials", "initials", true, "synthetic-other"),
  field("foreign-signature", "signature", true, "synthetic-other"),
  field("name", "name"),
  field("date", "date"),
];

describe("one invitation-local signature and initials certification", () => {
  it("creates both marks in one dialog with one named I affirm and exact disclosure, but certification never fills or submits", async () => {
    mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
    await mount();
    await createTemplate("Synthetic Combined Signature", false, false, "SC");
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Create your signature");
    expect(dialog.textContent).toContain("Create your initials here as well");
    expect(dialog.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    const affirmation = dialog.querySelector<HTMLInputElement>(
      "#avow-signature-template-adoption"
    )!;
    expect(affirmation.checked).toBe(false);
    expect(affirmation.closest("label")?.textContent).toContain("I affirm");
    expect(affirmation.closest("label")?.textContent).toContain(
      "Synthetic Signer"
    );
    expect(affirmation.closest("label")?.textContent).toContain(
      "Synthetic agreement — no customer data"
    );
    expect(
      dialog.querySelector("#avow-signature-records-disclosure")?.textContent
    ).toBe(AVOW_CONSENT);
    expect(
      dialog.querySelector('ul[aria-label="Your assigned initials fields"]')
        ?.textContent
    ).toContain("Synthetic optional-initials · page 1 · optional");
    expect(dialog.textContent).not.toContain("foreign-initials");
    await click(affirmation);
    await click(button("Certify signature and initials"));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Signature and initials certified");
    expect(target("signature").textContent).toBe("Click to sign");
    expect(target("initials").textContent).not.toBe("SC");
    expect(
      host.querySelector("[data-avow-template-preview]")?.textContent
    ).toContain("SC");
    expect(
      host
        .querySelector("[data-avow-template-preview] p")
        ?.getAttribute("style")
    ).toContain("Avow Allura");
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.decline).not.toHaveBeenCalled();
    await click(button("Apply signature and initials"));
    expect(target("signature").textContent).toBe(
      "Synthetic Combined Signature"
    );
    expect(target("initials").textContent).toBe("SC");
    expect(target("optional-initials").textContent).toBe("SC");
    expect(
      host.querySelector('[data-avow-field-target="foreign-initials"]')
    ).toBeNull();
    expect(
      host.querySelector('[data-avow-field-preview="name"]')?.textContent
    ).toBe("Synthetic Signer");
    expect(
      host.querySelector('[data-avow-field-preview="date"]')?.textContent
    ).toBe("Date at final signing");
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    const payload = mocks.submit.mock.calls[0][0];
    expect(nativeSubmitSchema.parse(payload)).toEqual(payload);
    expect(payload).toMatchObject({
      token: TOKEN_A,
      sourceSha256: SHA,
      consent: true,
      values: {
        signature: "Synthetic Combined Signature",
        initials: "SC",
        "optional-initials": "SC",
      },
    });
    expect(Object.keys(payload.values)).toEqual([
      "signature",
      "initials",
      "optional-initials",
    ]);
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it.each([
    "",
    "   ",
    "avow-draw:v1:[]",
    "AVOW-DRAW:v2:[]",
    "x".repeat(257),
    "S\u0000Y",
    "S\tY",
  ])(
    "blocks required/invalid typed initials %j at certification without any field fill",
    async initials => {
      mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
      await mount();
      await createTemplate("Synthetic Signature", true, true, initials);
      expect(host.querySelector('[role="dialog"]')).not.toBeNull();
      expect(
        host.querySelector('[role="dialog"] [role="alert"]')
      ).not.toBeNull();
      expect(host.textContent).not.toContain(
        "Signature and initials certified"
      );
      expect(target("signature").textContent).toBe("Click to sign");
      expect(target("initials").textContent).not.toBe("SY");
      expect(mocks.submit).not.toHaveBeenCalled();
      expect(
        Array.from(host.querySelectorAll("button")).some(
          node => node.textContent === "Apply signature and initials"
        )
      ).toBe(false);
    }
  );

  it("keeps all-optional own initials optional, ignores foreign required initials, and omits blank template initials from application and submission", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("signature", "signature"),
          field("optional-initials", "initials", false),
          field("foreign-initials", "initials", true, "synthetic-other"),
        ],
      })
    );
    await mount();
    await createTemplate("Synthetic Signature", true, true, "");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain("Signature certified");
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Apply to all initials fields"
      )
    ).toBe(false);
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Apply signature and initials"
      )
    ).toBe(false);
    await click(button("Apply to all signature fields"));
    expect(target("optional-initials").textContent).not.toBe("SY");
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Signature",
    });
  });

  it("supports initials-only certification and both individual/all reuse with no fake signature or repeated field affirmation", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("initials", "initials"),
          field("second-initials", "initials"),
          field("optional-initials", "initials", false),
          field("name", "name"),
        ],
      })
    );
    await mount();
    await createInitialsTemplate("IS");
    expect(host.textContent).toContain("Initials certified");
    expect(host.querySelector("#avow-signature-template")).toBeNull();
    expect(
      Array.from(host.querySelectorAll("button")).some(node =>
        node.textContent?.includes("Apply to all signature fields")
      )
    ).toBe(false);
    await selectField("initials");
    expect(fieldAdoption()).toBeNull();
    expect(host.querySelector('[role="dialog"] canvas')).toBeNull();
    await click(button("Apply initials"));
    expect(target("initials").textContent).toBe("IS");
    expect(target("second-initials").textContent).not.toBe("IS");
    await click(button("Apply to all initials fields"));
    expect(target("second-initials").textContent).toBe("IS");
    expect(target("optional-initials").textContent).toBe("IS");
    expect(host.querySelector<HTMLInputElement>("#avow-consent")?.checked).toBe(
      true
    );
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      initials: "IS",
      "second-initials": "IS",
      "optional-initials": "IS",
    });
    expect(nativeSubmitSchema.parse(mocks.submit.mock.calls[0][0])).toEqual(
      mocks.submit.mock.calls[0][0]
    );
  });

  it("lets an initials-only signer skip all optional initials without creating a fake signature or inventing initials", async () => {
    mocks.open.mockResolvedValue(
      request({ fields: [field("initials", "initials", false)] })
    );
    await mount();
    await createInitialsTemplate("");
    expect(host.textContent).toContain("Optional initials skipped");
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(
      Array.from(host.querySelectorAll("button")).some(
        node => node.textContent === "Apply to all initials fields"
      )
    ).toBe(false);
    expect(button("Submit signature").disabled).toBe(false);
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({});
  });

  it("keeps manual signatures/initials and unrelated values intact on combined and initials bulk application, but explains an explicit one-field replacement", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("signature", "signature"),
          field("second-signature", "signature"),
          field("initials", "initials"),
          field("second-initials", "initials"),
          field("text", "text"),
          field("checkbox", "checkbox"),
          field("foreign-initials", "initials", true, "synthetic-other"),
        ],
      })
    );
    await mount();
    await selectField("signature");
    await click(button("Type signature"));
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-0")!,
      "Manual Signature"
    );
    await click(fieldAdoption());
    await click(button("Apply field"));
    await selectField("initials");
    await enter(host.querySelector<HTMLInputElement>("#avow-field-2")!, "MI");
    await click(button("Apply field"));
    await selectField("text");
    await enter(
      host.querySelector<HTMLInputElement>("#avow-field-4")!,
      "Manual answer"
    );
    await click(button("Apply field"));
    await selectField("checkbox");
    await click(host.querySelector<HTMLInputElement>("#avow-field-5")!);
    await click(button("Apply field"));
    await createTemplate("Saved Signature", true, true, "SI");
    await click(button("Apply signature and initials"));
    expect(target("signature").textContent).toBe("Manual Signature");
    expect(target("initials").textContent).toBe("MI");
    expect(target("second-signature").textContent).toBe("Saved Signature");
    expect(target("second-initials").textContent).toBe("SI");
    await click(button("Apply to all initials fields"));
    expect(target("initials").textContent).toBe("MI");
    expect(target("text").textContent).toBe("Manual answer");
    expect(target("checkbox").textContent).toBe("✓");
    await selectField("initials");
    expect(fieldAdoption()).toBeNull();
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain(
      "replaces the 1 entered value in this field only"
    );
    await click(button("Apply initials"));
    expect(target("initials").textContent).toBe("SI");
    expect(target("signature").textContent).toBe("Manual Signature");
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Manual Signature",
      "second-signature": "Saved Signature",
      initials: "SI",
      "second-initials": "SI",
      text: "Manual answer",
      checkbox: true,
    });
  });

  it("preserves manual initials editing and global consent fallback while retiring saved certification on every manual initials change", async () => {
    mocks.open.mockResolvedValue(
      request({
        fields: [
          field("initials", "initials"),
          field("second-initials", "initials"),
        ],
      })
    );
    await mount();
    await createInitialsTemplate("SI");
    await click(button("Apply to all initials fields"));
    await selectField("initials");
    await click(button("Use different initials"));
    const input = host.querySelector<HTMLInputElement>("#avow-field-0")!;
    expect(input.style.fontFamily).toContain("Avow Allura");
    const staleApply = clickHandler(button("Apply to all initials fields"));
    const staleSubmit = clickHandler(button("Submit signature"));
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!.call(input, "MI");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      staleApply();
      staleSubmit();
    });
    expect(host.textContent).not.toContain("Initials certified");
    expect(target("initials").textContent).toBe("MI");
    expect(target("second-initials").textContent).toBe("SI");
    expect(fieldAdoption()).toBeNull();
    expect(host.querySelector<HTMLInputElement>("#avow-consent")?.checked).toBe(
      false
    );
    expect(button("Submit signature").disabled).toBe(true);
    await click(button("Apply field"));
    await click(host.querySelector<HTMLInputElement>("#avow-consent")!);
    expect(button("Submit signature").disabled).toBe(false);
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      initials: "MI",
      "second-initials": "SI",
    });
  });

  it.each(["avow-draw:v1:[]", "x".repeat(257), "S\u0000Y", "S\nY"])(
    "validates manual initials as plain text, never drawing format, before final submission: %j",
    async value => {
      const errors = validateSigningEntries(
        [field("initials", "initials")],
        { initials: value },
        {}
      );
      expect(errors.initials).toBeTruthy();
    }
  );
});

describe("combined initials template security fences", () => {
  it("retire-certifies every initials template edit and ignores same-tick old all/individual/submit callbacks", async () => {
    mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
    await mount();
    await createTemplate("Synthetic Signature", true, true, "OLD");
    await click(button("Apply signature and initials"));
    await selectField("initials");
    const staleUse = clickHandler(button("Apply initials"));
    const staleAll = clickHandler(button("Apply to all initials fields"));
    const staleCombined = clickHandler(button("Apply signature and initials"));
    const staleSubmit = clickHandler(button("Submit signature"));
    await act(async () => {
      button("Change signature and initials").click();
      staleUse();
      staleAll();
      staleCombined();
      staleSubmit();
    });
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(1);
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    expect(button("Submit signature").disabled).toBe(true);
    const initials = host.querySelector<HTMLInputElement>(
      "#avow-initials-template"
    )!;
    await enter(initials, "NEW");
    expect(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")
        ?.checked
    ).toBe(false);
    expect(target("initials").textContent).toBe("OLD");
    await click(button("Certify signature and initials"));
    expect(
      host.querySelector('[role="dialog"] [role="alert"]')?.textContent
    ).toContain("Confirm that you adopt");
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(
      host.querySelector<HTMLInputElement>("#avow-signature-template-adoption")!
    );
    await click(button("Certify signature and initials"));
    expect(target("initials").textContent).toBe("OLD");
    await selectField("initials");
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain("NEW");
    await click(button("Apply initials"));
    expect(target("initials").textContent).toBe("NEW");
    expect(target("optional-initials").textContent).toBe("OLD");
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Signature",
      initials: "NEW",
      "optional-initials": "OLD",
    });
  });

  it.each([
    "name",
    "email",
    "title",
    "expiry",
    "consent",
    "source",
    "recipient",
    "request",
  ])(
    "retires saved initials on refreshed %s identity/terms changes and blocks retained handlers",
    async kind => {
      const base = request({ fields: combinedFields() });
      mocks.open.mockResolvedValue(base);
      await mount();
      await createTemplate("Synthetic Signature", true, true, "OLD");
      const oldAll = clickHandler(button("Apply to all initials fields"));
      const next =
        kind === "name"
          ? {
              ...base,
              recipient: { ...base.recipient, name: "New Synthetic Signer" },
            }
          : kind === "email"
            ? {
                ...base,
                recipient: { ...base.recipient, email: "new@example.invalid" },
              }
            : kind === "title"
              ? { ...base, title: "New Synthetic Document Intent" }
              : kind === "expiry"
                ? { ...base, expiresAt: base.expiresAt + 1000 }
                : kind === "consent"
                  ? { ...base, consentText: "Changed terms" }
                  : kind === "source"
                    ? { ...base, sourceSha256: "b".repeat(64) }
                    : kind === "request"
                      ? { ...base, id: "new-synthetic-request" }
                      : {
                          ...base,
                          recipient: {
                            ...base.recipient,
                            id: "new-synthetic-signer",
                          },
                          fields: [
                            field(
                              "new-initials",
                              "initials",
                              true,
                              "new-synthetic-signer"
                            ),
                          ],
                        };
      mocks.open.mockResolvedValueOnce(next);
      await click(button("Check request status"));
      await act(async () => oldAll());
      expect(host.textContent).not.toContain(
        "Signature and initials certified"
      );
      expect(host.textContent).not.toContain("OLD");
      expect(button("Submit signature").disabled).toBe(true);
      expect(mocks.submit).not.toHaveBeenCalled();
      expect(
        target(kind === "recipient" ? "new-initials" : "initials").textContent
      ).not.toBe("OLD");
    }
  );

  it("fences all and individual initials immediately on capability rotation, including retained handlers", async () => {
    const base = request({ fields: combinedFields() });
    mocks.open.mockResolvedValue(base);
    await mount();
    await createTemplate("Synthetic Signature", true, true, "OLD");
    await selectField("initials");
    const all = clickHandler(button("Apply to all initials fields"));
    const use = clickHandler(button("Apply initials"));
    await act(async () => {
      window.history.replaceState({}, "", `/avowprint/sign#token=${TOKEN_B}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      all();
      use();
    });
    await flush();
    expect(target("initials").textContent).not.toBe("OLD");
    expect(host.textContent).not.toContain("OLD");
    expect(button("Create signature")).not.toBeNull();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("uses initials only after the current owned source renders, not stale PDF callbacks, and never auto-fills after retry", async () => {
    mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
    mocks.autoRender = false;
    await mount();
    expect(button("Create signature").disabled).toBe(true);
    await act(async () => mocks.rendered?.());
    await createTemplate("Synthetic Signature", true, true, "SI");
    const oldRendered = mocks.rendered;
    const oldError = mocks.previewError;
    const all = clickHandler(button("Apply to all initials fields"));
    await act(async () => {
      oldError?.();
      all();
    });
    await click(button("Retry PDF"));
    await act(async () => {
      oldRendered?.();
      oldError?.();
      all();
    });
    expect(button("Apply to all initials fields").disabled).toBe(true);
    expect(target("initials")).toBeNull();
    await act(async () => mocks.rendered?.());
    expect(target("initials").textContent).not.toBe("SI");
    await click(button("Apply to all initials fields"));
    expect(target("initials").textContent).toBe("SI");
    expect(target("signature").textContent).toBe("Click to sign");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("retires combined certification when declining and rejects stale all/use actions before rerender or after cancellation", async () => {
    mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
    await mount();
    await createTemplate("Synthetic Signature", true, true, "SI");
    await selectField("initials");
    const all = clickHandler(button("Apply to all initials fields"));
    const use = clickHandler(button("Apply initials"));
    await act(async () => {
      button("I do not want to sign").click();
      all();
      use();
    });
    expect(host.textContent).not.toContain("Signature and initials certified");
    await click(button("Keep reviewing"));
    await act(async () => {
      all();
      use();
    });
    expect(target("initials").textContent).not.toBe("SI");
    expect(button("Submit signature").disabled).toBe(true);
    expect(mocks.submit).not.toHaveBeenCalled();
    expect(mocks.decline).not.toHaveBeenCalled();
  });

  it("fences saved initials during a pending status check while retaining unchanged identity certification after a successful check", async () => {
    const base = request({ fields: combinedFields() });
    mocks.open.mockResolvedValue(base);
    await mount();
    await createTemplate("Synthetic Signature", true, true, "SI");
    await selectField("initials");
    const use = clickHandler(button("Apply initials"));
    const all = clickHandler(button("Apply to all initials fields"));
    const pending = deferred<AvowPublicRequest>();
    mocks.open.mockReturnValueOnce(pending.promise);
    await act(async () => {
      button("Check request status").click();
      use();
      all();
    });
    await act(async () => pending.resolve(base));
    expect(target("initials").textContent).not.toBe("SI");
    expect(host.textContent).toContain("Signature and initials certified");
    await click(button("Apply to all initials fields"));
    expect(target("initials").textContent).toBe("SI");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("checks real expiry before same-tick initials all/use actions even without an expiry rerender", async () => {
    const base = request({ fields: combinedFields() });
    mocks.open.mockResolvedValue(base);
    await mount();
    await createTemplate("Synthetic Signature", true, true, "SI");
    await selectField("initials");
    const use = clickHandler(button("Apply initials"));
    const all = clickHandler(button("Apply to all initials fields"));
    vi.spyOn(Date, "now").mockReturnValue(base.expiresAt + 1);
    await act(async () => {
      use();
      all();
    });
    expect(target("initials").textContent).not.toBe("SI");
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it("does not reuse old initials during an action-locked or uncertain final submission, or silently restore certification after status recovery", async () => {
    const base = request({ fields: combinedFields() });
    mocks.open.mockResolvedValue(base);
    const pending = deferred<AvowPublicRequest>();
    mocks.submit.mockReturnValueOnce(pending.promise);
    await mount();
    await createTemplate("Synthetic Signature", true, true, "SI");
    await click(button("Apply signature and initials"));
    const all = clickHandler(button("Apply to all initials fields"));
    const edit = clickHandler(button("Change signature and initials"));
    await act(async () => {
      button("Submit signature").click();
      all();
      edit();
    });
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(host.querySelector("#avow-initials-template")).toBeNull();
    await act(async () =>
      pending.reject(new Error("synthetic uncertain outcome"))
    );
    await act(async () => all());
    expect(button("Submit signature").disabled).toBe(true);
    expect(host.textContent).not.toContain("Signature and initials certified");
    expect(target("initials").textContent).toBe("SI");
    await click(button("Check request status"));
    await act(async () => all());
    expect(host.textContent).not.toContain("Signature and initials certified");
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(target("initials").textContent).toBe("SI");
    expect(button("Submit signature").disabled).toBe(false);
  });

  it("fences a stale submit closure after explicit individual initials application, then sends only the latest typed values", async () => {
    mocks.open.mockResolvedValue(request({ fields: combinedFields() }));
    await mount();
    await createTemplate("Synthetic Signature", true, true, "SI");
    await click(button("Apply to all signature fields"));
    await selectField("initials");
    const staleSubmit = clickHandler(button("Submit signature"));
    await act(async () => {
      button("Apply initials").click();
      staleSubmit();
    });
    expect(mocks.submit).not.toHaveBeenCalled();
    await click(button("Submit signature"));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(mocks.submit.mock.calls[0][0].values).toEqual({
      signature: "Synthetic Signature",
      initials: "SI",
    });
  });
});
