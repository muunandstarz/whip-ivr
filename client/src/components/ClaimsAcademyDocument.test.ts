import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACADEMY_MODULES } from "@shared/trainingAcademy";
import {
  ACADEMY_CONTENT_SECURITY_POLICY,
  ACADEMY_IMAGE_CDN_ORIGIN,
  academyEmbeddedDocument,
  academyModuleContentSecurityPolicy,
} from "@shared/trainingAcademySecurity";
import { fetchAcademyDocument } from "./ClaimsAcademyDocument";

const origin = "https://academy.example.test:444";
const html =
  '<!DOCTYPE html><html lang="en"><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter"><style>body{color:red}</style></head><body><img src="/manus-storage/public/example.png"><script>const SINGLE={"id":"o-welcome"};const p={source:\'whip-claims-academy\'};function boot(){emit(\'ready\',{slides:beatsEl().length})}</script></body></html>';
const response = (
  body = html,
  headers = { "content-type": "text/html; charset=utf-8" }
) => new Response(body, { status: 200, headers });
afterEach(() => vi.unstubAllGlobals());

describe("academy embedded document security", () => {
  it("keeps the protected endpoint response policy byte-for-byte unchanged", () => {
    expect(ACADEMY_CONTENT_SECURITY_POLICY).toBe(
      "default-src 'none'; sandbox allow-scripts; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' https://d36hbw14aib5lz.cloudfront.net; connect-src 'none'; frame-src 'none'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
    );
  });
  it("inserts escaped policy first in head, with referrer and exact app-owned host origin", () => {
    const wrapped = academyEmbeddedDocument(html, origin);
    expect(wrapped).toContain(
      '<head><meta http-equiv="Content-Security-Policy"'
    );
    const policy =
      /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(
        wrapped
      )![1];
    expect(policy).toContain("default-src &#39;none&#39;");
    expect(policy).toContain("script-src &#39;unsafe-inline&#39;");
    expect(policy).toContain(
      "style-src &#39;unsafe-inline&#39; https://fonts.googleapis.com"
    );
    expect(policy).toContain("font-src https://fonts.gstatic.com");
    expect(policy).toContain(`img-src ${origin} ${ACADEMY_IMAGE_CDN_ORIGIN}`);
    for (const directive of [
      "connect-src",
      "frame-src",
      "object-src",
      "base-uri",
      "form-action",
      "worker-src",
    ])
      expect(policy).toContain(`${directive} &#39;none&#39;`);
    expect(policy).not.toMatch(
      /frame-ancestors|sandbox|\*|data:|blob:|unsafe-eval/
    );
    expect(wrapped).toContain('<meta name="referrer" content="no-referrer">');
    expect(wrapped).toContain(
      `<meta name="whip-academy-host-origin" content="${origin}">`
    );
    expect(wrapped).not.toMatch(/<base\b/i);
    expect(wrapped).toContain('src="/manus-storage/public/example.png"');
    expect(wrapped.replace(/<meta[^>]*>/g, "")).toBe(html);
  });
  it.each([
    "null",
    "file:///tmp/lesson",
    "javascript:alert(1)",
    "data:text/html,test",
    "https://academy.test/",
    "https://academy.test/path",
    "https://academy.test?x=1",
    "https://academy.test#x",
    "https://user:pass@academy.test",
    "https://ACADEMY.test",
    "https://academy.test:443",
    "https://academy.test;script-src",
    "https://academy.test'",
    'https://academy.test\"><script>alert(1)</script>',
    "https://academy.test\n",
    "https://academy.test https://evil.test",
    "https://academy.test\\evil.test",
  ])("rejects non-exact or unsafe origin %s", value => {
    expect(() => academyEmbeddedDocument(html, value)).toThrow();
  });
  it("allows exact localhost, IPv6, and HTTPS origins without adding resources", () => {
    for (const value of [
      "http://localhost:3000",
      "http://127.0.0.1:1234",
      "http://[::1]:3000",
      "https://academy.test",
    ])
      expect(academyEmbeddedDocument(html, value)).toContain(
        `content="${value}"`
      );
  });
  it.each([
    "<html><body>Missing head</body></html>",
    "<script>alert(1)</script><html><head></head></html>",
    "<html><link href='/early'><head></head></html>",
    "Sign in",
  ])(
    "rejects missing/late head instead of loading resources before policy",
    value => {
      expect(() => academyEmbeddedDocument(value, origin)).toThrow();
    }
  );
});

describe("protected academy document loader", () => {
  it("uses only the exact catalog route with credentials, no cache/redirect and abort signal", async () => {
    const fetcher = vi.fn().mockResolvedValue(response());
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const document = await fetchAcademyDocument("o-welcome", origin, signal);
    expect(fetcher).toHaveBeenCalledWith(
      `${origin}/api/training-academy/modules/o-welcome`,
      {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal,
      }
    );
    expect(document).toContain("Content-Security-Policy");
  });
  it.each([
    "unknown",
    "__proto__",
    "https://evil.test",
    "../o-welcome",
    "o-welcome?x=1",
    "o-welcome.html",
    "%6f-welcome",
  ])("never fetches an unlisted id %s", async id => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      fetchAcademyDocument(id, origin, new AbortController().signal)
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("never fetches with an invalid application origin", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      fetchAcademyDocument("o-welcome", "null", new AbortController().signal)
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([401, 403, 404, 503, 204, 302])(
    "fails closed on status %s before reading a body",
    async status => {
      const body = vi.fn();
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({ status, ok: status < 300, text: body })
      );
      await expect(
        fetchAcademyDocument("o-welcome", origin, new AbortController().signal)
      ).rejects.toThrow();
      expect(body).not.toHaveBeenCalled();
    }
  );
  it.each([
    "application/json",
    "text/plain",
    "application/xhtml+xml",
    "text/html-evil",
    "",
  ])("rejects content-type %s", async type => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(response(html, { "content-type": type }))
    );
    await expect(
      fetchAcademyDocument("o-welcome", origin, new AbortController().signal)
    ).rejects.toThrow();
  });
  it.each([
    "<!doctype html><html><head></head><body>Sign in</body></html>",
    html.replace('"o-welcome"', '"o-members"'),
    html.replace("whip-claims-academy", "other-protocol"),
    html.replace("emit('ready',{slides:beatsEl().length})", ""),
  ])(
    "rejects HTML without the exact native lesson identity/signature",
    async body => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(body)));
      await expect(
        fetchAcademyDocument("o-welcome", origin, new AbortController().signal)
      ).rejects.toThrow();
    }
  );
  it("rejects redirects and any non-exact response URL", async () => {
    for (const extra of [
      { redirected: true },
      { url: `${origin}/login` },
      { url: "https://evil.test/api/training-academy/modules/o-welcome" },
    ]) {
      const r = response();
      Object.defineProperties(
        r,
        Object.fromEntries(
          Object.entries(extra).map(([key, value]) => [key, { value }])
        )
      );
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(r));
      await expect(
        fetchAcademyDocument("o-welcome", origin, new AbortController().signal)
      ).rejects.toThrow();
    }
  });
  it("rejects network failures and aborts before/after reading a late body", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(
      fetchAcademyDocument("o-welcome", origin, new AbortController().signal)
    ).rejects.toThrow("offline");
    const controller = new AbortController();
    let release!: (html: string) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "text/html" }),
        text: () =>
          new Promise<string>(resolve => {
            release = resolve;
          }),
      })
    );
    const pending = fetchAcademyDocument(
      "o-welcome",
      origin,
      controller.signal
    );
    await Promise.resolve();
    controller.abort();
    release(html);
    await expect(pending).rejects.toThrow();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      fetchAcademyDocument("o-welcome", origin, controller.signal)
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("wraps all 36 unchanged native lessons without pacing rollout or source rewriting", async () => {
    for (const module of ACADEMY_MODULES) {
      const original = readFileSync(
        path.join(process.cwd(), "server/trainingAcademy/modules", module.file),
        "utf8"
      );
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(original)));
      const wrapped = await fetchAcademyDocument(
        module.id,
        origin,
        new AbortController().signal
      );
      const injected = wrapped.slice(
        original.indexOf("<head>") + 6,
        wrapped.indexOf("<meta charset=")
      );
      expect(wrapped.replace(injected, "")).toBe(original);
      expect(wrapped).toContain(
        `<meta name="whip-academy-host-origin" content="${origin}">`
      );
    }
  });
});


describe("Pulse-only inline PNG permission", () => {
  const pulse = html.replace('"o-welcome"', '"o-pulse"');
  it("permits data only for the verified catalog-selected native Pulse identity; every other directive stays exact", () => {
    const prior = academyEmbeddedDocument(pulse, origin);
    const selected = academyEmbeddedDocument(pulse, origin, "o-pulse");
    expect(selected.replace(`${ACADEMY_IMAGE_CDN_ORIGIN} data:`, ACADEMY_IMAGE_CDN_ORIGIN)).toBe(prior);
    expect(selected).toContain(`img-src ${origin} ${ACADEMY_IMAGE_CDN_ORIGIN} data:`);
    expect(academyModuleContentSecurityPolicy("o-pulse").replace(`${ACADEMY_IMAGE_CDN_ORIGIN} data:`, ACADEMY_IMAGE_CDN_ORIGIN)).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
  });
  it("denies data by default, for non-Pulse selections, and for spoofed/malformed/duplicate native identities", () => {
    for (const id of [undefined, "o-welcome", "o-pulse?x=1", "__proto__", "unknown"]) {
      expect(academyEmbeddedDocument(pulse, origin, id)).not.toContain(" data:");
      expect(academyModuleContentSecurityPolicy(id)).toBe(ACADEMY_CONTENT_SECURITY_POLICY);
    }
    for (const body of [html, pulse.replace("const SINGLE=", "const OTHER="), pulse.replace('"id":"o-pulse"', '"id":invalid'), pulse + '<script>const SINGLE={"id":"o-pulse"};</script>', pulse.replace("whip-claims-academy", "spoof")])
      expect(academyEmbeddedDocument(body, origin, "o-pulse")).not.toContain(" data:");
  });
  it("the loader passes selected identity only after the existing response/catalog/native checks", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(pulse)));
    expect(await fetchAcademyDocument("o-pulse", origin, new AbortController().signal)).toContain(" data:");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(html)));
    await expect(fetchAcademyDocument("o-pulse", origin, new AbortController().signal)).rejects.toThrow("identity mismatch");
  });
});
