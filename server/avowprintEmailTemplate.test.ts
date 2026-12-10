import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  AVOWPRINT_EMAIL_HERO_URL,
  AVOWPRINT_EMAIL_WORDMARK_URL,
  WHIP_EMAIL_LOGO_URL,
  buildAvowprintEmail,
  type AvowprintEmailInput,
} from "./avowprintEmailTemplate";

// Explicitly isolated before module evaluation: no database, network, transport,
// live recipients, or mail provider is involved in this renderer-only suite.
vi.hoisted(() => {
  process.env.DATABASE_URL = "";
});
const network = vi.fn(() => {
  throw new Error("Network forbidden in email renderer tests");
});
beforeAll(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubGlobal("fetch", network);
});
afterAll(() => {
  expect(network).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const input = (
  extra: Partial<AvowprintEmailInput> = {}
): AvowprintEmailInput => ({
  kind: "invitation",
  documentKind: "tl_packet",
  title: "Synthetic settlement packet",
  avowId: "AVOW-SYNTHETIC-123",
  recipientName: "Synthetic Recipient",
  claimNumber: "CLAIM-SYNTHETIC-456",
  actionUrl: "https://example.test/avowprint/sign#token=synthetic-token",
  expiresAt: Date.parse("2026-12-15T20:05:09Z"),
  handlerEmail: "synthetic.handler@example.test",
  ...extra,
});
const decode = (text: string) =>
  text.replace(
    /&(amp|lt|gt|quot|#39);/g,
    (_, entity: string) =>
      ({
        amp: "&",
        lt: "<",
        gt: ">",
        quot: '"',
        "#39": "'",
      })[entity]!
  );
const hrefs = (html: string) =>
  Array.from(html.matchAll(/\bhref="([^"]*)"/g), match => decode(match[1]));
const imageSources = (html: string) =>
  Array.from(html.matchAll(/<img\b[^>]*\bsrc="([^"]*)"/g), match => match[1]);
const visible = (html: string) =>
  decode(
    html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<head>[\s\S]*?<\/head>/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
  );
const containsBoth = (
  message: ReturnType<typeof buildAvowprintEmail>,
  value: string
) => {
  expect(message.text).toContain(value);
  expect(visible(message.html)).toContain(value);
};

describe("pure native email presentation", () => {
  it("renders a real branded TL invitation with selectable copy and actual actions", () => {
    const message = buildAvowprintEmail(input());
    containsBoth(message, "Total Loss settlement packet");
    containsBoth(message, "Hello Synthetic Recipient,");
    containsBoth(message, "Synthetic settlement packet");
    expect(message.text).not.toContain(input().avowId);
    expect(message.html).not.toContain(input().avowId);
    containsBoth(message, "Claim number: CLAIM-SYNTHETIC-456");
    containsBoth(message, "Click here to review and sign");
    containsBoth(message, "Questions? Contact your requesting handler:");
    containsBoth(message, "synthetic.handler@example.test");
    expect(hrefs(message.html).filter(url => url.startsWith("https:"))).toEqual(
      [input().actionUrl, input().actionUrl]
    );
    expect(
      message.text.split("\n").filter(line => line === input().actionUrl)
    ).toHaveLength(1);
    expect(visible(message.html)).not.toContain(input().actionUrl);
    expect(visible(message.html)).not.toContain("synthetic-token");
    expect(visible(message.html)).toContain("Open your document");
  });

  it("is deterministic, preserves inputs, and needs no clock, DB or network", () => {
    const frozen = Object.freeze(input());
    const first = buildAvowprintEmail(frozen);
    expect(buildAvowprintEmail(frozen)).toEqual(first);
    expect(process.env.DATABASE_URL).toBe("");
    expect(network).not.toHaveBeenCalled();
    const source = readFileSync(
      new URL("./avowprintEmailTemplate.ts", import.meta.url),
      "utf8"
    );
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(
      /\b(?:require|fetch|sendEmail|sendAvowNotification|createConnection|getDb)\s*\(/
    );
    expect(source).not.toMatch(/Date\.now\s*\(/);
  });

  it("covers native reminders/resends by rendering the same invitation URL and copy", () => {
    const data = input();
    const invitation = buildAvowprintEmail(data);
    const reminderOrResend = buildAvowprintEmail({ ...data });
    expect(reminderOrResend).toEqual(invitation);
    expect(hrefs(reminderOrResend.html)).toContain(data.actionUrl);
  });

  it("labels standalone invitations without any Total Loss promise", () => {
    const message = buildAvowprintEmail(
      input({ documentKind: "standalone", claimNumber: undefined })
    );
    containsBoth(message, "Document ready for your signature");
    containsBoth(message, "Click here to review and sign");
    expect(message.text).not.toContain("Total Loss");
    expect(visible(message.html)).not.toContain("Total Loss");
    expect(message.text).not.toContain("Claim number:");
  });

  it.each(["tl_packet", "standalone"] as const)(
    "CC %s invitation is an honest viewing copy, not a premature completion",
    documentKind => {
      const message = buildAvowprintEmail(
        input({ documentKind, copyOnly: true })
      );
      containsBoth(message, "Copy for your records");
      containsBoth(message, "You are not being asked to sign.");
      containsBoth(
        message,
        documentKind === "tl_packet" ? "View packet" : "View document"
      );
      expect(message.text).not.toMatch(
        /Signing complete|Review and sign|ready for your signature|complete the required signature/
      );
      expect(visible(message.html)).not.toMatch(
        /Signing complete|Review and sign|ready for your signature|complete the required signature/
      );
    }
  );

  it.each([
    ["tl_packet", false],
    ["standalone", false],
    ["tl_packet", true],
    ["standalone", true],
  ] as const)(
    "%s completion (CC=%s) never asks for a signature",
    (documentKind, copyOnly) => {
      const message = buildAvowprintEmail(
        input({ kind: "completion", documentKind, copyOnly })
      );
      containsBoth(message, "Signing complete");
      containsBoth(message, "No action is required.");
      containsBoth(
        message,
        "The final signed PDF, including the Certificate of Completion and document seal, is attached."
      );
      containsBoth(
        message,
        documentKind === "tl_packet"
          ? "View completed packet"
          : "View completed document"
      );
      if (copyOnly)
        containsBoth(message, "You're receiving a copy for your records.");
      expect(message.text).not.toMatch(
        /Review and sign|ready for your signature|complete the required signature|Please review/
      );
      expect(visible(message.html)).not.toMatch(
        /Review and sign|ready for your signature|complete the required signature|Please review/
      );
      expect(message.text).not.toMatch(
        /Adobe trust|public trust|identity verified/i
      );
    }
  );

  it.each(["tl_packet", "standalone"] as const)(
    "requester %s completion uses the authenticated internal action without expiry",
    documentKind => {
      const actionUrl =
        "https://example.test/avowprint?request=synthetic-completed";
      const message = buildAvowprintEmail(
        input({
          kind: "sender_completion",
          documentKind,
          recipientName: undefined,
          actionUrl,
          expiresAt: undefined,
          handlerEmail: "requester@example.test",
        })
      );
      containsBoth(message, "Signing complete");
      containsBoth(message, "Sign in with your authorized account");
      containsBoth(message, "retained completed file and audit history");
      containsBoth(
        message,
        "The final signed PDF, including the Certificate of Completion and document seal, is attached."
      );
      containsBoth(message, "Open AvowPrint");
      containsBoth(message, "Access requires your authorized account.");
      expect(
        hrefs(message.html).filter(url => url.startsWith("https:"))
      ).toEqual([actionUrl, actionUrl]);
      expect(message.text).not.toMatch(
        /expires|expiry|Review and sign|ready for your signature|Hello Synthetic Recipient/
      );
      expect(visible(message.html)).not.toMatch(
        /expires|expiry|Review and sign|ready for your signature|Hello Synthetic Recipient/
      );
    }
  );

  it("does not invent requester expiry even if irrelevant stale metadata is supplied", () => {
    const message = buildAvowprintEmail(
      input({ kind: "sender_completion", expiresAt: Number.NaN })
    );
    expect(message.text).not.toContain("expires");
    expect(visible(message.html)).not.toContain("expires");
  });

  it("keeps the required compact security caveat and private-link note in both alternatives", () => {
    for (const kind of [
      "invitation",
      "completion",
      "sender_completion",
    ] as const) {
      const message = buildAvowprintEmail(input({ kind }));
      containsBoth(
        message,
        "Email-link access is not independent identity verification."
      );
      containsBoth(message, "AvowPrint's seal is self-issued.");
      containsBoth(message, "Do not forward it");
    }
  });
});

describe("strict action URL and HTML escaping", () => {
  it.each([
    "",
    "//example.test/sign",
    "/sign",
    "http://example.test/sign",
    "javascript:alert(1)",
    "mailto:synthetic@example.test",
    "data:text/html,test",
    "https:example.test/sign",
    "https:/example.test/sign",
    "https:///example.test/sign",
    "https:////example.test/sign",
    "https://",
    "https://user:password@example.test/sign",
    "https://user@example.test/sign",
    "https://@example.test/sign",
    "https://example.test\\@evil.test/sign",
    " https://example.test/sign",
    "https://example.test/sign ",
    "https://exam\tple.test/sign",
    "https://example.test/sign\r\nBcc:evil@example.test",
    "https://example.test/sign\u0000",
    "https://example.test/sign\u007f",
    "https://example.test/sign\u0085",
    "https://example.test/sign%0D%0Aevil",
    "https://example.test/sign%00",
    "https://example.test/sign%1f",
  ])(
    "rejects unsafe action %j instead of emitting a misleading button",
    actionUrl => {
      expect(() => buildAvowprintEmail(input({ actionUrl }))).toThrow(
        /absolute HTTPS action URL/
      );
    }
  );

  it("rejects nonstring and over-limit URL payloads", () => {
    for (const actionUrl of [
      null,
      undefined,
      123,
      {},
      "https://example.test/" + "x".repeat(8192),
    ]) {
      expect(() => buildAvowprintEmail(input({ actionUrl } as any))).toThrow(
        /absolute HTTPS action URL/
      );
    }
  });

  it("escapes all hostile dynamic display strings without creating HTML or attributes", () => {
    const hostile = `<img src="https://evil.test/track" onerror='alert(1)'> & <script>attack</script>`;
    const message = buildAvowprintEmail(
      input({
        recipientName: hostile,
        title: hostile,
        avowId: hostile,
        claimNumber: hostile,
        handlerName: hostile,
        handlerEmail: hostile,
        handlerPhone: hostile,
      })
    );
    expect(message.html).not.toContain(hostile);
    expect(message.html).toContain(
      "&lt;img src=&quot;https://evil.test/track&quot; onerror=&#39;alert(1)&#39;&gt; &amp; &lt;script&gt;attack&lt;/script&gt;"
    );
    expect(imageSources(message.html)).toEqual([
      WHIP_EMAIL_LOGO_URL,
      AVOWPRINT_EMAIL_WORDMARK_URL,
      AVOWPRINT_EMAIL_HERO_URL,
    ]);
    expect(message.html).not.toMatch(/<script|<[^>]*\sonerror=|href="mailto:/);
    expect(message.text).toContain(hostile);
    expect(visible(message.html)).toContain(hostile);
  });

  it("preserves the exact action and safely escapes href attributes without displaying the URL", () => {
    const actionUrl = `https://example.test/sign?doc=synthetic&note="quoted"&apostrophe='value'#token=abc&state=<synthetic>`;
    const message = buildAvowprintEmail(input({ actionUrl }));
    expect(hrefs(message.html).filter(url => url.startsWith("https:"))).toEqual(
      [actionUrl, actionUrl]
    );
    expect(
      message.text.split("\n").filter(line => line === actionUrl)
    ).toHaveLength(1);
    expect(message.html).toContain("&amp;note=&quot;quoted&quot;");
    expect(message.html).toContain("&lt;synthetic&gt;");
    expect(visible(message.html)).not.toContain(actionUrl);
    expect(visible(message.html)).not.toContain("token=abc");
    expect(visible(message.html)).toContain("Open your document");
  });

  it("does not authorize or rewrite a different HTTPS origin; caller owns that authorization", () => {
    const actionUrl =
      "https://authorized-origin.example.test/sign#token=synthetic";
    expect(hrefs(buildAvowprintEmail(input({ actionUrl })).html)).toContain(
      actionUrl
    );
  });

  it("normalizes controls in display fields into single-line text", () => {
    const message = buildAvowprintEmail(
      input({
        recipientName: "Synthetic\nRecipient",
        title: "Title\r\nBcc: display only",
        claimNumber: "CLAIM\u0000VALUE",
        handlerName: "Handler\tName",
      })
    );
    containsBoth(message, "Hello Synthetic Recipient,");
    expect(message.text).not.toMatch(/\r|\u0000|\t|\nBcc:/);
    containsBoth(message, "CLAIM VALUE");
  });

  it.each([
    { kind: "reminder" },
    { documentKind: "total_loss" },
    { copyOnly: "true" },
    { title: "" },
    { avowId: "" },
    { title: "x".repeat(1001) },
    { avowId: "x".repeat(257) },
  ])("fails closed on malformed required renderer input %j", extra => {
    expect(() => buildAvowprintEmail(input(extra as any))).toThrow();
  });
});

describe("optional authorized snapshot facts and safe contact links", () => {
  it("omits missing claim/contact instead of inventing a handler, claim, or support address", () => {
    const message = buildAvowprintEmail(
      input({
        recipientName: undefined,
        claimNumber: undefined,
        handlerName: undefined,
        handlerEmail: undefined,
        handlerPhone: undefined,
      })
    );
    containsBoth(message, "Hello,");
    expect(message.text).not.toMatch(
      /Claim number:|Questions\?|Contact your|Giovanni|support@|claims@|Unknown|N\/A/
    );
    expect(visible(message.html)).not.toMatch(
      /Claim number:|Questions\?|Contact your|Giovanni|support@|claims@|Unknown|N\/A/
    );
    expect(hrefs(message.html).some(url => url.startsWith("mailto:"))).toBe(
      false
    );
  });

  it("omits null/blank optional display facts and overlong claim values", () => {
    for (const claimNumber of [null, "", " \t ", "x".repeat(257)]) {
      const message = buildAvowprintEmail(
        input({
          claimNumber,
          handlerName: null,
          handlerEmail: "",
          handlerPhone: " ",
          recipientName: null,
        })
      );
      expect(message.text).not.toContain("Claim number:");
      expect(message.text).not.toContain("Questions?");
    }
  });

  it.each([
    "not-an-email",
    "mailto:handler@example.test",
    "Display <handler@example.test>",
    "a@example.test,b@example.test",
    "a@example.test;b@example.test",
    "handler@example.test?subject=evil",
    "handler@example.test\r\nBcc:evil@example.test",
    "handler@example.test\n",
    "handler@example.test\u0000",
    "a..b@example.test",
    ".a@example.test",
    "a.@example.test",
    "a@-bad.example.test",
    "a@bad-.example.test",
    "a@localhost",
    "a@domain..test",
    "a".repeat(65) + "@example.test",
    `<img src='evil'>@example.test`,
  ])(
    "omits unsafe supplied handler email %j and never invents a replacement",
    handlerEmail => {
      const message = buildAvowprintEmail(
        input({ handlerEmail, handlerName: undefined, handlerPhone: undefined })
      );
      expect(hrefs(message.html).some(url => url.startsWith("mailto:"))).toBe(
        false
      );
      expect(message.text).not.toContain("Questions?");
      expect(message.text).not.toContain(handlerEmail);
    }
  );

  it("encodes a valid single-mailbox mailto, escaping visible address characters separately", () => {
    const handlerEmail = "synthetic.o'neil+packet&test@example.test";
    const message = buildAvowprintEmail(input({ handlerEmail }));
    expect(hrefs(message.html)).toContain(
      `mailto:${encodeURIComponent(handlerEmail)}`
    );
    containsBoth(message, handlerEmail);
    expect(message.html).toContain(
      "synthetic.o&#39;neil+packet&amp;test@example.test"
    );
    expect(
      decodeURIComponent(
        hrefs(message.html)
          .find(url => url.startsWith("mailto:"))!
          .slice(7)
      )
    ).toBe(handlerEmail);
  });

  it("displays actual supplied handler phone as text only", () => {
    const message = buildAvowprintEmail(
      input({
        handlerName: "Synthetic Handler",
        handlerPhone: "+1 (202) 555-0104 ext. 42",
      })
    );
    containsBoth(message, "Synthetic Handler");
    containsBoth(message, "+1 (202) 555-0104 ext. 42");
    expect(hrefs(message.html).some(url => url.startsWith("tel:"))).toBe(false);
  });

  it.each([
    "javascript:alert(1)",
    "https://evil.test",
    "tel:+12025550104",
    "call me",
    "123",
    "1".repeat(16),
    "202-555-0104\nBcc:evil@example.test",
    `<img onerror='attack'>`,
  ])("omits fake/unsafe handler phone %j", handlerPhone => {
    const message = buildAvowprintEmail(
      input({ handlerEmail: undefined, handlerPhone })
    );
    expect(message.text).not.toContain("Questions?");
    expect(hrefs(message.html).some(url => url.startsWith("tel:"))).toBe(false);
  });
});

describe("real bounded expiry in America/New_York", () => {
  it.each([
    [
      "2026-12-15T20:05:09Z",
      "December 15, 2026 at 3:05:09 PM EST (America/New_York)",
    ],
    [
      "2026-07-15T20:05:09Z",
      "July 15, 2026 at 4:05:09 PM EDT (America/New_York)",
    ],
    [
      "2026-03-08T06:59:59Z",
      "March 8, 2026 at 1:59:59 AM EST (America/New_York)",
    ],
    [
      "2026-03-08T07:00:00Z",
      "March 8, 2026 at 3:00:00 AM EDT (America/New_York)",
    ],
    [
      "2026-11-01T05:30:00Z",
      "November 1, 2026 at 1:30:00 AM EDT (America/New_York)",
    ],
    [
      "2026-11-01T06:30:00Z",
      "November 1, 2026 at 1:30:00 AM EST (America/New_York)",
    ],
    [
      "2026-12-15T02:05:09Z",
      "December 14, 2026 at 9:05:09 PM EST (America/New_York)",
    ],
  ])(
    "formats the actual %s instant with explicit unambiguous local zone",
    (instant, expected) => {
      containsBoth(
        buildAvowprintEmail(input({ expiresAt: Date.parse(instant) })),
        expected
      );
    }
  );

  it.each([
    undefined,
    null,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    0,
    -1,
    1.5,
    "2026-12-15",
    253_402_300_800_000,
    Number.MAX_SAFE_INTEGER,
  ])(
    "rejects missing or invalid public expiry %j for invitations, CC copies and completions",
    expiresAt => {
      for (const kind of ["invitation", "completion"] as const) {
        for (const copyOnly of [false, true]) {
          expect(() =>
            buildAvowprintEmail(input({ kind, copyOnly, expiresAt } as any))
          ).toThrow(/bounded expiresAt/);
        }
      }
    }
  );

  it("does not invent a rolling lifetime or generic evergreen expiry", () => {
    const message = buildAvowprintEmail(input());
    expect(message.text).not.toMatch(
      /expires in|30 days|never expires|no expiry/i
    );
    expect(message.text.match(/This private link expires/g)).toHaveLength(1);
  });
});

describe("fixed public PNG assets and email-safe fallback layout", () => {
  it("uses exactly the parent-verified fixed public PNGs with no CID or user asset overrides", () => {
    expect(WHIP_EMAIL_LOGO_URL).toBe(
      "https://whipclaimsivr.com/manus-storage/public/whip-official-email_e2c32253.png"
    );
    expect(AVOWPRINT_EMAIL_WORDMARK_URL).toBe(
      "https://whipclaimsivr.com/manus-storage/public/avowprint-official-wordmark_49d55a0f.png"
    );
    expect(AVOWPRINT_EMAIL_HERO_URL).toBe(
      "https://whipclaimsivr.com/manus-storage/public/email-document-pen-320_f6534914.png"
    );
    const message = buildAvowprintEmail(
      input({
        imageUrl: "https://evil.test/tracking.png",
        logoUrl: "https://evil.test/logo.png",
        assets: { hero: "https://evil.test/hero.png" },
      } as any)
    );
    expect(imageSources(message.html)).toEqual([
      WHIP_EMAIL_LOGO_URL,
      AVOWPRINT_EMAIL_WORDMARK_URL,
      AVOWPRINT_EMAIL_HERO_URL,
    ]);
    expect(message.html).not.toContain("evil.test");
    for (const source of imageSources(message.html)) {
      const url = new URL(source);
      expect(url.protocol).toBe("https:");
      expect(url.search).toBe("");
      expect(url.hash).toBe("");
      expect(url.pathname).toMatch(/\.png$/);
    }
  });

  it("preserves image aspect ratios and useful brand alt text without hiding live content", () => {
    const message = buildAvowprintEmail(input());
    const images = Array.from(
      message.html.matchAll(/<img\b[^>]*>/g),
      match => match[0]
    );
    expect(images).toHaveLength(3);
    for (const image of images) {
      expect(image).toContain("height:auto");
      expect(image).not.toMatch(/\bheight="|width="[01]"|display:none/);
    }
    expect(images[0]).toContain('alt="Whip"');
    expect(images[1]).toContain('alt="AvowPrint"');
    expect(images[2]).toContain('alt=""');
    const withoutImages = message.html.replace(/<img\b[^>]*>/g, "");
    expect(visible(withoutImages)).toContain("Total Loss settlement packet");
    expect(visible(withoutImages)).toContain("Click here to review and sign");
    expect(visible(withoutImages)).toContain("Open your document");
    expect(visible(withoutImages)).not.toContain(input().actionUrl);
    expect(hrefs(withoutImages)).toContain(input().actionUrl);
    expect(visible(withoutImages)).toContain("AvowPrint by Whip");
  });

  it("uses a fluid 600px white rounded table card, navy action and pale-blue hero", () => {
    const { html } = buildAvowprintEmail(input());
    expect(html).toContain('role="presentation"');
    expect(html).toContain('width="100%"');
    expect(html).toContain("max-width:600px");
    expect(html).toContain("border-radius:18px");
    expect(html).toContain('bgcolor="#ffffff"');
    expect(html).toContain('bgcolor="#eaf3fc"');
    expect(html).toContain('bgcolor="#142d4e"');
    expect(html).toContain("@media only screen and (max-width:620px)");
    expect(html).toContain("<!--[if mso]>");
    expect(html).not.toMatch(
      /<script|<iframe|<form|<input|<button|<video|<svg|<canvas|<object|<link\b/i
    );
    expect(html).not.toMatch(
      /display\s*:\s*(?:flex|grid)|\bcid:|\bdata:|tracking|pixel|@import|url\s*\(/i
    );
  });

  it("keeps expiry, claim and contact facts readable while keeping private URLs behind short link text", () => {
    const message = buildAvowprintEmail(
      input({
        handlerName: "Synthetic Requester",
        handlerPhone: "202-555-0104",
      })
    );
    const stripped = visible(message.html);
    for (const fact of [
      input().title,
      input().claimNumber!,
      "Synthetic Requester",
      "202-555-0104",
      input().handlerEmail!,
      "EST (America/New_York)",
    ]) {
      expect(message.text).toContain(fact);
      expect(stripped).toContain(fact);
    }
    expect(message.text).toContain(input().actionUrl);
    expect(stripped).not.toContain(input().actionUrl);
    expect(hrefs(message.html)).toContain(input().actionUrl);
    expect(message.text).not.toContain(input().avowId);
    expect(message.html).not.toContain(input().avowId);
  });

  it.each(["invitation", "completion", "sender_completion"] as const)(
    "omits the reference and displayed URL for %s without changing the secure destination",
    kind => {
      for (const documentKind of ["tl_packet", "standalone"] as const) {
        for (const copyOnly of [false, true]) {
          const message = buildAvowprintEmail(input({ kind, documentKind, copyOnly }));
          expect(message.text).not.toContain(input().avowId);
          expect(message.html).not.toContain(input().avowId);
          expect(message.text).not.toContain("AvowPrint reference:");
          expect(visible(message.html)).not.toContain(input().actionUrl);
          expect(hrefs(message.html).filter(url => url.startsWith("https:"))).toEqual([input().actionUrl, input().actionUrl]);
          expect(message.text.split("\n").filter(line => line === input().actionUrl)).toHaveLength(1);
        }
      }
    }
  );

  it("never displays an internal reference even when its value is valid HTML-sensitive text", () => {
    const avowId = "INTERNAL-ONLY<&>REF";
    const message = buildAvowprintEmail(input({ avowId }));
    expect(message.text).not.toContain(avowId);
    expect(visible(message.html)).not.toContain(avowId);
    expect(hrefs(message.html)).toContain(input().actionUrl);
  });
});

describe("company email image isolation and legacy byte preservation", () => {
  const companyOrigin = "https://avowprint.drivewhip.com";
  const legacyAssets = [WHIP_EMAIL_LOGO_URL, AVOWPRINT_EMAIL_WORDMARK_URL, AVOWPRINT_EMAIL_HERO_URL];
  const companyAssets = legacyAssets.map(url => url.replace("https://whipclaimsivr.com", companyOrigin));

  it.each([
    ["invitation", "tl_packet", "687bcc91e06c76ae6ce610b9a67cd2fa181d42bd26cbfacbc4f82517c86eb13d"],
    ["invitation", "standalone", "543126948fc36083baff217f23471212b2cd878669d73b58f02f5a25734065ef"],
    ["completion", "tl_packet", "0b7f314cee484b1f409561349c55128a263074a938890793252d6140e92d8e4d"],
    ["completion", "standalone", "7549f89ade27e56fd545dc0fb373bc8bb022a1d10e255ba9ec5da164fcc5689f"],
    ["sender_completion", "tl_packet", "215f27ecf2acacf70266020fbc45cfbfb2c3f0000c039f3c8d05ff34b84b884c"],
    ["sender_completion", "standalone", "27b572f0f7e728411ce0ed33f52f07951da4b106910050fe5b9b8293b4e7388c"],
  ] as const)("preserves exact captured legacy %s %s email bytes", (kind, documentKind, expected) => {
    const message = buildAvowprintEmail(input({ kind, documentKind }));
    expect(createHash("sha256").update(JSON.stringify(message)).digest("hex")).toBe(expected);
    expect(imageSources(message.html)).toEqual(legacyAssets);
  });

  it.each(["invitation", "completion", "sender_completion"] as const)("uses only fixed company images for %s without changing message facts", kind => {
    const path = kind === "sender_completion" ? "/avowprint/workspace/synthetic-id" : "/avowprint/sign#token=synthetic-token";
    const actionUrl = `${companyOrigin}${path}`;
    const data = Object.freeze(input({ kind, documentKind: "standalone", actionUrl, claimNumber: undefined }));
    const message = buildAvowprintEmail(data);
    const legacyActionUrl = `https://example.test${path}`;
    const legacy = buildAvowprintEmail({ ...data, actionUrl: legacyActionUrl });
    expect(imageSources(message.html)).toEqual(companyAssets);
    expect(message.html).not.toContain("whipclaimsivr.com");
    expect(hrefs(message.html).filter(url => url.startsWith("https:"))).toEqual([actionUrl, actionUrl]);
    expect(message.text.replaceAll(actionUrl, legacyActionUrl)).toBe(legacy.text);
    let normalized = message.html.replaceAll(actionUrl, legacyActionUrl);
    for (let index = 0; index < companyAssets.length; index++) normalized = normalized.replaceAll(companyAssets[index], legacyAssets[index]);
    expect(normalized).toBe(legacy.html);
    expect(buildAvowprintEmail(data)).toEqual(message);
    expect(network).not.toHaveBeenCalled();
  });

  it.each([
    "https://whipclaimsivr.com/avowprint/sign#token=synthetic-token",
    "https://authorized-origin.example.test/avowprint/sign#token=synthetic-token",
    "https://avowprint.drivewhip.com.attacker.invalid/avowprint/sign#token=synthetic-token",
    "https://www.avowprint.drivewhip.com/avowprint/sign#token=synthetic-token",
    "https://avowprint.drivewhip.com:8443/avowprint/sign#token=synthetic-token",
    "https://avowprint.drivewhip.com./avowprint/sign#token=synthetic-token",
    "https://avowprint.drivewhip.page/avowprint/sign#token=synthetic-token",
    "https://attacker.invalid/?origin=https://avowprint.drivewhip.com",
    "https://attacker.invalid/#https://avowprint.drivewhip.com/avowprint/sign",
  ])("never takes image origins from noncompany action %s or user overrides", actionUrl => {
    const message = buildAvowprintEmail(input({ actionUrl, imageUrl: "https://attacker.invalid/image.png", logoUrl: companyAssets[0], origin: companyOrigin } as any));
    expect(imageSources(message.html)).toEqual(legacyAssets);
    expect(hrefs(message.html)).toContain(actionUrl);
  });

  it.each([
    "https://user@avowprint.drivewhip.com/avowprint/sign#token=synthetic-token",
    "https://avowprint.drivewhip.com@attacker.invalid/avowprint/sign#token=synthetic-token",
  ])("validates the complete action before selecting company images for %s", actionUrl => {
    expect(() => buildAvowprintEmail(input({ actionUrl }))).toThrow(/absolute HTTPS action URL/);
  });
});
