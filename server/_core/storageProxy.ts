import type { Express } from "express";
import { ENV } from "./env";

// A narrow new-namespace guard; existing public namespaces retain their behavior.
// Decode repeatedly to catch encoded separators/dot components and normalize both
// Windows and URL separators before checking the effective namespace. Deny even
// when a private segment would later be removed by '..' normalization.
export function isAvowPrivateStorageKey(input: string): boolean {
  let decoded = input;
  for (let pass = 0; pass < 12; pass++) {
    let next: string;
    try { next = decodeURIComponent(decoded); } catch { break; }
    if (next === decoded) break;
    decoded = next;
  }
  const parts = decoded.replace(/\\/g, "/").split("/");
  const normalized: string[] = [];
  for (const part of parts) {
    if (part.toLowerCase() === "avowprint-private") return true;
    if (!part || part === ".") continue;
    if (part === "..") normalized.pop(); else normalized.push(part);
  }
  return normalized[0]?.toLowerCase() === "avowprint-private";
}

// Header-swap files are released only by their owner-authorized open services,
// never by this generic proxy. Decode until stable (without an encoding-depth
// bypass); decoding escapes individually also tolerates malformed residual '%'
// sequences. Check as components arrive so later '..' cannot erase a denial.
function isHeaderSwapPrivateStorageKey(input: string): boolean {
  let decoded = input;
  for (;;) {
    const next = decoded.replace(/%([0-9a-f]{2})/gi, (_match, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
    if (next === decoded) break;
    decoded = next;
  }

  const normalized: string[] = [];
  for (const part of decoded.replace(/\\/g, "/").toLowerCase().split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      normalized.pop();
      continue;
    }
    if (part === "docgen-header-swap" && normalized.at(-1) === "private") return true;
    normalized.push(part);
  }
  return false;
}

export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", async (req, res) => {
    const key = (req.params as unknown as Record<string, string>)[0];
    const paths = [key ?? "", req.originalUrl.split("?")[0]];
    if (paths.some(path => isAvowPrivateStorageKey(path) || isHeaderSwapPrivateStorageKey(path))) {
      res.set("Cache-Control", "no-store").status(404).send("Storage object not found");
      return;
    }
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }

    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }

    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/",
      );
      forgeUrl.searchParams.set("path", key);

      const forgeResp = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` },
      });

      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }

      const { url } = (await forgeResp.json()) as { url: string };
      if (!url) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }

      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}
