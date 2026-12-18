import express from "express";
import { request as httpRequest, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerStorageProxy } from "./storageProxy";

vi.mock("./env", () => ({
  ENV: {
    forgeApiUrl: "https://storage-api.example.invalid/",
    forgeApiKey: "synthetic-offline-only",
  },
}));

const admittedOwner = 7;
const otherOwner = 42;
const run = "12345678-1234-1234-1234-123456789abc";
const foreignPrefix = `private/docgen-header-swap/${otherOwner}/${run}`;
const foreignKey = `${foreignPrefix}/output-0.pdf`;
const signedUrl = "https://objects.example.invalid/public-file.pdf?signature=synthetic";
const presign = vi.fn(async () => new Response(JSON.stringify({ url: signedUrl }), {
  status: 200,
  headers: { "content-type": "application/json" },
}));
let server: Server;
let port: number;

beforeAll(async () => {
  const app = express();
  // Model an already-admitted Claims user, without loading auth/index or a DB.
  app.use((req, _res, next) => {
    Object.assign(req, { user: { id: admittedOwner, role: "user" } });
    next();
  });
  registerStorageProxy(app);
  server = await new Promise<Server>(resolve => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  port = (server.address() as AddressInfo).port;
});
beforeEach(() => {
  presign.mockClear();
  vi.stubGlobal("fetch", presign);
});
afterEach(() => { vi.unstubAllGlobals(); });
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

function request(path: string): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    // node:http preserves literal dot components, backslashes and encoded paths;
    // fetch/WHATWG URL normalization would erase some of the attack variants.
    const req = httpRequest({ hostname: "127.0.0.1", port, path, headers: { Connection: "close" } }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(Buffer.from(chunk)));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks).toString() }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });
}

function repeatedlyEncode(value: string, passes: number) {
  for (let pass = 0; pass < passes; pass++) value = encodeURIComponent(value);
  return value;
}

async function expectDenied(key: string) {
  const response = await request(`/manus-storage/${key}`);
  expect(response.status).toBe(404);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.headers.location).toBeUndefined();
  expect(response.body).toBe("Storage object not found");
  // This is the production proxy's actual presigning boundary, not a mock guard.
  expect(presign).not.toHaveBeenCalled();
}

describe("generic storage proxy private header-swap route denial", () => {
  it.each(["original-0.pdf", "original-1.pdf", "estimate.pdf", "imageReport.pdf", "output-0.pdf", "output-5.pdf"])(
    "never signs another owner's raw header-swap %s", async filename => {
      await expectDenied(`${foreignPrefix}/${filename}`);
    },
  );

  it("also denies the admitted owner's private key; only authorized open may release it", async () => {
    await expectDenied(`private/docgen-header-swap/${admittedOwner}/${run}/estimate.pdf`);
  });

  it.each([
    ["encoded separators", foreignKey.replaceAll("/", "%2F")],
    ["encoded namespace letters", foreignKey.replace("private/docgen-header-swap", "%70rivate/%64ocgen-header-swap")],
    ["double-encoded key", repeatedlyEncode(foreignKey, 2)],
    ["triple-encoded key", repeatedlyEncode(foreignKey, 3)],
    ["encoding beyond the old 12-pass bound", repeatedlyEncode(foreignKey, 20)],
    ["raw Windows separators", foreignKey.replaceAll("/", "\\")],
    ["encoded Windows separators", foreignKey.replaceAll("/", "%5c")],
    ["mixed separators", foreignKey.replace("private/", "private%5C").replace("docgen-header-swap/", "docgen-header-swap%2f")],
    ["case variant", foreignKey.replace("private/docgen-header-swap", "PRIVATE/Docgen-Header-Swap")],
    ["leading/repeated separators", `//private///docgen-header-swap//${otherOwner}/${run}/output-0.pdf`],
    ["literal dot component", `private/./docgen-header-swap/${otherOwner}/${run}/output-0.pdf`],
    ["encoded dot component", `private/%2e/docgen-header-swap/${otherOwner}/${run}/output-0.pdf`],
    ["normalized leading traversal", `public/../${foreignKey}`],
    ["normalized middle traversal", `private/public/../docgen-header-swap/${otherOwner}/${run}/output-0.pdf`],
    ["encoded middle traversal", `private/public/%2e%2e%2fdocgen-header-swap/${otherOwner}/${run}/output-0.pdf`],
    ["double-encoded middle traversal", `private/public/%252e%252e%252fdocgen-header-swap/${otherOwner}/${run}/output-0.pdf`],
    ["removed private namespace", `${foreignPrefix}/../../../../public/output.pdf`],
    ["nested private namespace", `public/${foreignKey}`],
    ["decoded malformed residual escape", `${foreignKey.replace("private/", "%70rivate%2f")}%25broken`],
    ["query cannot override key", `${foreignKey}?path=public/output.pdf`],
  ])("denies %s before presigning", async (_label, key) => { await expectDenied(key); });
});

describe("generic storage proxy existing behavior", () => {
  it.each([
    "avowprint-private/42/source.pdf",
    "%61vowprint-private%2f42%2fsource.pdf",
    "avowprint-private%252f42%252fsource.pdf",
    "public/../avowprint-private/42/source.pdf",
    "avowprint-private/../public/source.pdf",
    "AVOWPRINT-PRIVATE%5C42%5Csource.pdf",
  ])("retains the Avow block for %s", async key => { await expectDenied(key); });

  it.each([
    ["public/report.pdf", "public/report.pdf"],
    ["documents/claim%20report.pdf", "documents/claim report.pdf"],
    ["private/docgen-header-swap-public/report.pdf", "private/docgen-header-swap-public/report.pdf"],
    ["private-other/docgen-header-swap/report.pdf", "private-other/docgen-header-swap/report.pdf"],
    ["docgen-header-swap/report.pdf", "docgen-header-swap/report.pdf"],
    ["public/private-docgen-header-swap.pdf", "public/private-docgen-header-swap.pdf"],
    ["public/report.pdf?path=private/docgen-header-swap/42/file.pdf", "public/report.pdf"],
  ])("preserves public proxy signing/redirect for %s", async (path, expectedKey) => {
    const response = await request(`/manus-storage/${path}`);
    expect(response.status).toBe(307);
    expect(response.headers.location).toBe(signedUrl);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(presign).toHaveBeenCalledOnce();
    const [url, options] = presign.mock.calls[0] as unknown as [URL, RequestInit];
    expect(url.origin).toBe("https://storage-api.example.invalid");
    expect(url.pathname).toBe("/v1/storage/presign/get");
    expect(url.searchParams.get("path")).toBe(expectedKey);
    expect(options).toEqual({ headers: { Authorization: "Bearer synthetic-offline-only" } });
  });
});
