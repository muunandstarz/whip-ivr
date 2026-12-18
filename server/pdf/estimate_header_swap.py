#!/usr/bin/env python3
"""Native CCC header swap. JSON stdin -> one verified JSON result on stdout.
No rasterization, OCR, estimate reconstruction, network, application state, or disk I/O.
Supported profile: unrotated Letter CCC Final Bill + Image Report, with the specified
billing block and an optional verified warranty-only final page. Everything else fails closed.
"""
import base64
import collections
import hashlib
import inspect
import json
import os
import re
import resource
import sys
import traceback

# Bounds apply even when launched directly rather than through the Node service.
resource.setrlimit(resource.RLIMIT_CPU, (55, 60))
resource.setrlimit(resource.RLIMIT_AS, (1024 * 1024 * 1024, 1024 * 1024 * 1024))
MAX_PDF = 20 * 1024 * 1024
MAX_TOTAL = 30 * 1024 * 1024
MAX_JSON = 43 * 1024 * 1024
DIAGNOSTIC_SCHEMA = 1
DIAGNOSTIC_FRAME_LIMIT = 8
_DIAGNOSTIC_FUNCTIONS = frozenset({
    "main", "transform", "native_runtime", "validate_input", "fonts", "open_pdf",
    "estimate_plans", "compact_estimate_plans", "warranty_only", "image_plans",
    "apply", "finalize", "shift_native", "forbidden_check", "write_text",
    "require", "rect", "anchor", "baseline", "row", "wrapped_claim", "spans",
    "chars", "photos", "verify_chars", "verify_photos", "digest",
    "text_capacity", "image_text_plans", "estimate_text_plans",
})

import fitz


class Unsupported(ValueError):
    pass


def require(condition, message):
    if not condition:
        raise Unsupported(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def _safe_version(value):
    value = str(value or "")
    match = re.match(r"^(\d{1,3})\.(\d{1,3})(?:\.(\d{1,3}))?", value)
    return ".".join(part for part in match.groups() if part is not None) if match else "unknown"


def _unexpected_diagnostic(error):
    """Return only fixed-schema, non-document details for an unexpected failure."""
    frames = []
    try:
        filename = os.path.basename(__file__)
        for frame in traceback.extract_tb(error.__traceback__)[-DIAGNOSTIC_FRAME_LIMIT:]:
            if os.path.basename(frame.filename) == filename and frame.name in _DIAGNOSTIC_FUNCTIONS:
                frames.append({"function": frame.name, "line": int(frame.lineno)})
    except Exception:
        frames = []
    try:
        python_version = "%d.%d.%d" % sys.version_info[:3]
        pymupdf_version = _safe_version(getattr(fitz, "VersionBind", None))
        mupdf_version = _safe_version(fitz.TOOLS.mupdf_version())
    except Exception:
        python_version, pymupdf_version, mupdf_version = "unknown", "unknown", "unknown"
    return {
        "schema": DIAGNOSTIC_SCHEMA,
        "exceptionType": "native",
        "pythonVersion": python_version,
        "pymupdfVersion": pymupdf_version,
        "mupdfVersion": mupdf_version,
        "frames": frames,
    }


def _emit_unexpected_diagnostic(error):
    """Best-effort bounded diagnostic; never interferes with the generic error."""
    try:
        sys.stderr.write("HEADER_SWAP_DIAGNOSTIC: " + json.dumps(_unexpected_diagnostic(error), separators=(",", ":"), ensure_ascii=True) + "\n")
    except Exception:
        pass


def rect(value):
    return fitz.Rect(value)


def within(inner, outer, tolerance=0.2):
    a, b = rect(inner), rect(outer)
    return (a.x0 >= b.x0 - tolerance and a.y0 >= b.y0 - tolerance
            and a.x1 <= b.x1 + tolerance and a.y1 <= b.y1 + tolerance)


def spans(page):
    return [s for b in page.get_text("dict")["blocks"]
            for line in b.get("lines", []) for s in line["spans"] if s["text"].strip()]


def anchor(page, text, bounds):
    hits = page.search_for(text)
    require(bool(hits), "Missing %s anchor on page %d." % (text, page.number + 1))
    bounded = [hit for hit in hits if within(hit, bounds)]
    require(len(bounded) == 1, "Mismatched or ambiguous %s anchor geometry on page %d." % (text, page.number + 1))
    return bounded[0]


def baseline(page, hit):
    matches = [s for s in spans(page) if rect(s["bbox"]).intersects(hit)]
    require(bool(matches), "Anchor has no native text baseline.")
    ys = [s["origin"][1] for s in matches]
    require(max(ys) - min(ys) < 0.3, "Ambiguous native text baseline.")
    return ys[0]


def row(page, text, bounds, right, allow_empty=False):
    hit = anchor(page, text, bounds)
    y = baseline(page, hit)
    items = [s for s in spans(page) if abs(s["origin"][1] - y) < 0.25
             and s["bbox"][0] >= hit.x0 - 0.2 and s["bbox"][0] < right]
    require(bool(items) and all(within(s["bbox"], bounds) for s in items),
            "Unsupported %s row geometry." % text)
    joined = " ".join(s["text"].strip() for s in sorted(items, key=lambda s: s["bbox"][0]))
    require(joined.startswith(text), "Unsupported %s label." % text)
    value = joined[len(text):].strip()
    require(allow_empty or bool(value), "Missing %s value." % text)
    area = rect(items[0]["bbox"])
    for s in items[1:]:
        area |= rect(s["bbox"])
    # Tiny padding is derived from the actual text bbox, not arbitrary guessed placement.
    area = rect((area.x0 - 0.15, area.y0 - 0.15, area.x1 + 0.15, area.y1 + 0.15))
    return area, value, y


def chars(page, masks=()):
    result = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for char in span["chars"]:
                    if char["c"].isspace() or any(rect(char["bbox"]).intersects(m) for m in masks):
                        continue
                    result.append((char["c"], *char["bbox"]))
    return sorted(result, key=lambda c: (round(c[2], 1), c[1], c[0]))


def verify_chars(expected, actual, shift=0):
    require(len(expected) == len(actual), "Protected native text/number count changed; no output was released.")
    for a, b in zip(expected, actual):
        require(a[0] == b[0] and abs(a[1] + shift - b[1]) < 0.035
                and abs(a[3] + shift - b[3]) < 0.035
                and abs(a[2] - b[2]) < 0.035 and abs(a[4] - b[4]) < 0.035,
                "Protected native text, number, or geometry changed; no output was released.")
    # Independent numeric-token check includes prices, hours, rates, quantities,
    # totals, version numbers, dates, odometer and VIN digits outside designated edits.
    pattern = r"\d+(?:[.,/-]\d+)*"
    require(re.findall(pattern, "".join(c[0] for c in expected)) ==
            re.findall(pattern, "".join(c[0] for c in actual)), "Protected numeric values changed.")


def photos(page, masks=()):
    result = []
    # PyMuPDF caches image-info on Page objects across redaction and stream edits.
    # Discard that cache before every byte/occurrence verification.
    if hasattr(page, "_image_info"):
        page._image_info = None
    for image in page.get_image_info(xrefs=True):
        box = rect(image["bbox"])
        if any(box.intersects(m) for m in masks):
            require(any(within(box, m) for m in masks), "Redaction would partially alter a native image.")
            continue
        xref = image["xref"]
        require(xref > 0, "Inline/unsupported photo encoding cannot be verified byte-for-byte.")
        mask = page.parent.xref_get_key(xref, "SMask")
        mask_hash = None
        if mask[0] == "xref":
            mask_hash = digest(page.parent.xref_stream_raw(int(mask[1].split()[0])))
        result.append((digest(page.parent.xref_stream_raw(xref)), mask_hash,
                       image["width"], image["height"], *box))
    return sorted(result, key=lambda p: (round(p[5], 1), p[4], p[0]))


def verify_photos(expected, actual, shift=0):
    require(len(expected) == len(actual), "Native photo occurrence count changed.")
    for a, b in zip(expected, actual):
        require(a[:4] == b[:4] and abs(a[4] + shift - b[4]) < 0.035
                and abs(a[6] + shift - b[6]) < 0.035 and abs(a[5] - b[5]) < 0.035
                and abs(a[7] - b[7]) < 0.035, "Native photo bytes, size or placement changed.")


def native_runtime():
    version = tuple(int(n) for n in fitz.VersionBind.split(".")[:2])
    require(version >= (1, 21) and version < (2, 0), "Install native PyMuPDF 1.21 or newer (not the 2.2 shim).")
    require(hasattr(fitz, "TOOLS") and hasattr(fitz.Document, "xref_stream_raw"), "Native PyMuPDF API unavailable.")
    fitz.TOOLS.set_small_glyph_heights(True)


def open_pdf(data, max_pages):
    require(data.startswith(b"%PDF-"), "Input must contain an actual PDF.")
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception:
        raise Unsupported("Malformed or unsupported input PDF.") from None
    require(not doc.needs_pass and not doc.is_encrypted and not doc.is_repaired,
            "Encrypted or repaired PDFs are unsupported.")
    require(1 <= len(doc) <= max_pages, "PDF page count exceeds the supported bound.")
    require(not doc.embfile_count() and not doc.get_ocgs() and not doc.get_toc(),
            "Attachments, optional layers and outlines are unsupported.")
    require(doc.xref_length() <= 20000, "PDF object count exceeds the supported bound.")
    for page in doc:
        require(page.rotation == 0 and within(page.rect, (0, 0, 612, 792), 0.01)
                and abs(page.rect.width - 612) < 0.01 and abs(page.rect.height - 792) < 0.01
                and page.mediabox == page.cropbox, "Only unrotated, uncropped Letter CCC pages are supported.")
        require(not list(page.annots() or []) and not list(page.widgets() or []) and not page.get_links(),
                "Annotations, forms, signatures and links are unsupported.")
        require(bool(page.get_text().strip()), "Scanned/non-text PDFs are unsupported.")
    for xref in range(1, doc.xref_length()):
        obj = doc.xref_object(xref)
        require(not re.search(r"/(?:JavaScript|JS|OpenAction|AA|Launch|RichMedia|XFA|EmbeddedFiles|Filespec|AcroForm|ByteRange|Sig)\b", obj),
                "Active/embedded PDF payloads are unsupported.")
    return doc


WARRANTY_PARAGRAPHS = [
    "Total Recon guarantees the repairs made to your vehicle, as reflected in your final estimate, against any defects of workmanship for as long as you own your vehicle. Our warranty does not cover defects or damages related to rust, abuse, a subsequent collision or theft, stone chips, scratches, or improper care and/or maintenance.",
    "Manufacturer Special Policy Adjustment Programs Federal law requires manufacturers to furnish the National Highway Traffic Safety Administration (N.H.T.S.A.) with bulletins describing any defects in their vehicles. You may obtain copies of these bulletins either from the manufacturer or N.H.T.S.A. In addition, certain consumer publications or organizations publish this information, which may be available for a fee or for free.",
    "If this estimate has been prepared based on the use of aftermarket crash parts that are not manufactured by the original manufacturer of the vehicle or by a manufacturer authorized by the original manufacturer to use its name or trademark. The use of certain aftermarket crash parts may modify the original manufacturer's warranty on the crash parts being replaced. Upon request of the customer, the body shop shall provide, if available, a copy of any warranty for an aftermarket crash part used.\u201d",
    "If the repairs warrant a test drive of the vehicle, the customer can waive in writing the requirement to test drive this vehicle.",
    "_________________________ has test driven this vehicle post repairs and deem the work was performed satisfactorily.",
    "Total Recon charges per hour for its collision repair. All labor performed and parts replaced were necessary to perform repairs.",
]


def normalized(text):
    return re.sub(r"\s+", " ", text).strip()


def warranty_only(doc):
    page = doc[-1]
    anchor(page, "guarantees the repairs", (20, 125, 580, 320))
    total, _, _ = row(page, "Customer Total $:", (295, 72, 585, 98), 585)
    received, _, _ = row(page, "Received from Customer $:", (295, 90, 585, 110), 585)
    balance, _, _ = row(page, "Balance due from Customer $:", (295, 103, 585, 124), 585)
    require(not page.get_image_info(), "Final warranty page contains native images and cannot be deleted.")
    require(not any(term in page.get_text() for term in ["Estimate Totals", "Estimate Version", "Grand Total", "Net Total", "Supplement", "NOTE:"]),
            "Final page contains protected estimate material and cannot be deleted.")
    body = sorted([s for s in spans(page) if 125 <= s["bbox"][1] < 710], key=lambda s: (s["origin"][1], s["bbox"][0]))
    actual = normalized(" ".join(s["text"] for s in body))
    # Strict boilerplate whitelist: an unknown note or line item cannot be silently deleted.
    allowed = normalized(" ".join(WARRANTY_PARAGRAPHS))
    require(actual == allowed, "Last page is not the supported warranty-only boilerplate; refusing deletion.")
    # Text-only proof cannot authorize deleting arbitrary path-based artwork.
    # Permit only the native thin black horizontal billing/body separator rules.
    billing = rect((295, total.y0, 585, balance.y1))
    separator = rect((20, 124, 585, min(s["bbox"][1] for s in body)))
    for drawing in page.get_drawings():
        require(drawing["type"] == "s" and drawing.get("fill") is None
                and drawing.get("color") == (0., 0., 0.) and 0 < drawing["width"] <= 1
                and drawing.get("stroke_opacity", 1) == 1 and drawing.get("dashes") == "[] 0"
                and all(item[0] == "l" and abs(item[1].y - item[2].y) < .01 for item in drawing["items"])
                and drawing["rect"].height < .01
                and any(within(drawing["rect"], area) for area in (billing, separator)),
                "Unknown vector artwork on warranty page; refusing deletion.")
    # Outside the billing/warranty body only the repeated CCC title/vehicle/footer is allowed.
    outside = [s for s in spans(page) if not any(rect(s["bbox"]).intersects(r) for r in [total, received, balance])
               and not (125 <= s["bbox"][1] < 710)]
    for s in outside:
        text, box = s["text"], rect(s["bbox"])
        require((box.y1 < 22 and text == "Final Bill") or
                (30 < box.y0 and box.y1 < 47 and text.startswith("RO Number:")) or
                (50 < box.y0 and box.y1 < 65 and text == doc[1].get_text(clip=(20, 50, 590, 65)).strip()) or
                (box.y0 > 715 and (text.startswith(("T = Taxable Item", "Remanufactured, OEM", "Mechanical, Ref", "Page "))
                                  or re.fullmatch(r"\d{1,2}/\d{1,2}/\d{4} \d{1,2}:\d{2}:\d{2} [AP]M", text))),
                "Unexpected protected text on warranty page; refusing deletion.")
    return len(doc) - 1


def wrapped_claim(page, label, bounds, right, continuation_bottom):
    area, value, y = row(page, label, bounds, right)
    items = [s for s in spans(page) if s["bbox"][0] >= area.x0 and
             s["bbox"][0] < right and y + 1 < s["origin"][1] <= continuation_bottom]
    # Only a single aligned native continuation line is supported; arbitrary
    # neighboring labels/notes must never become an edited claim value.
    if items:
        first_value = [s for s in spans(page) if abs(s["origin"][1] - y) < .25
                       and s["text"].strip() == value]
        require(len(first_value) == 1 and len(items) == 1 and
                abs(items[0]["bbox"][0] - first_value[0]["bbox"][0]) < .3 and
                re.fullmatch(r"[A-Za-z0-9._/-]+", items[0]["text"].strip()),
                "Unsupported wrapped Claim geometry.")
        value += items[0]["text"].strip()
        area |= rect(items[0]["bbox"])
    require(bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}", value)), "Invalid native Claim value.")
    return area, value, y


def compact_estimate_plans(doc):
    """Compact CCC: preserve a final page that shares totals and warranty text.

    Profile selection is geometric, not customer-specific; every editable region
    is anchored and whitelisted before redaction. No page crop or reconstruction.
    """
    first = doc[0]
    shop_candidates = [s for s in spans(first) if within(s["bbox"], (190, 0, 420, 26))
                       and re.fullmatch(r"Total Recon[- ]+[A-Za-z .]+", s["text"])]
    require(len(shop_candidates) == 1, "Unsupported compact shop header; protected final page cannot be deleted.")
    shop = shop_candidates[0]
    title = anchor(first, "Final Bill", (250, 60, 360, 82))
    work, work_id, work_y = row(first, "Workfile ID:", (425, 4, 585, 20), 585)
    federal, federal_id, _ = row(first, "Federal ID:", (425, 17, 585, 31), 585)
    _, claim, _ = wrapped_claim(first, "Claim:", (280, 138, 420, 152), 420, 161)
    address = [s for s in spans(first) if within(s["bbox"], (180, 27, 430, 41))]
    phone = [s for s in spans(first) if within(s["bbox"], (220, 40, 410, 55))]
    require(len(address) == 1 and re.fullmatch(r"\d+ [A-Za-z0-9 .,/-]+, [A-Z]{2} \d{5}", address[0]["text"])
            and len(phone) == 1 and re.fullmatch(r"Phone: \(\d{3}\) \d{3}-\d{4}", phone[0]["text"]),
            "Unsupported compact shop address/phone.")
    header = rect((0, 0, 612, baseline(first, title) + 5.45))
    allowed = [shop["text"], address[0]["text"], phone[0]["text"], "Final Bill", "Workfile ID:", "Federal ID:", work_id, federal_id]
    require(all(s["text"] in allowed for s in spans(first) if rect(s["bbox"]).intersects(header)),
            "Unexpected protected text inside compact shop header.")
    require(not first.get_image_info(), "Unsupported compact estimate images; no image may be deleted.")
    plans, ro_values = [], []
    for i, page in enumerate(doc):
        t = anchor(page, "Final Bill", (250, 60, 360, 82) if i == 0 else (250, 4, 360, 22))
        ro_area, ro, ro_y = row(page, "RO Number:", (20, 92, 250, 108) if i == 0 else (20, 30, 250, 48), 250)
        require(bool(re.fullmatch(r"\d+", ro)), "Unsupported native RO value.")
        ro_values.append(ro)
        masks = [rect((t.x0 - .15, t.y0 - .15, t.x1 + .15, t.y1 + .15)), ro_area]
        plan = {"masks": masks, "title_y": baseline(page, t), "ro_y": ro_y, "ro_x": ro_area.x0 + .15,
                "document_title": page.get_textbox(t).strip(),
                "removed": ["Estimate page %d: Final Bill title and RO Number" % (i + 1)], "editable_rules": []}
        if i == 0:
            vehicle, _, _ = row(page, "Vehicle Out:", (460, 228, 585, 244), 585, allow_empty=True)
            job, _, _ = row(page, "Job #:", (460, 255, 585, 271), 585, allow_empty=True)
            masks[:] = [header, ro_area, vehicle, job]
            # This compact header has less vertical space. All inserted text stays
            # inside its verified native envelope, above the retained title rule.
            plan.update(work_id=work_id, work_y=work_y, company_y=14, header_line_y=28, header_line_step=12)
            plan["removed"] += ["Estimate page 1: compact shop name/address/phone and Federal ID", "Estimate page 1: Vehicle Out and Job #"]
        if i == len(doc) - 1:
            net = anchor(page, "Net Total", (80, 85, 140, 106))
            version = anchor(page, "Estimate Version", (295, 112, 430, 128))
            require(net.y1 < version.y0, "Unsupported compact totals/version ordering.")
            billing_rows = []
            for label, bounds in [("Insurance Total $:", (295, 150, 585, 166)),
                                  ("Received from Insurance $:", (295, 164, 585, 180)),
                                  ("Balance due from Insurance $:", (295, 178, 585, 194)),
                                  ("Customer Total $:", (295, 202, 585, 218)),
                                  ("Received from Customer $:", (295, 216, 585, 232)),
                                  ("Balance due from Customer $:", (295, 230, 585, 246))]:
                area, amount, _ = row(page, label, bounds, 585)
                require(bool(re.fullmatch(r"\d{1,3}(?:,\d{3})*(?:\.\d{2})|\d+\.\d{2}", amount)), "Unsupported compact billing amount.")
                billing_rows.append(area)
            billing = rect((298.65, billing_rows[0].y0, 576.15, billing_rows[-1].y1))
            native_billing = [s for s in spans(page) if rect(s["bbox"]).intersects(billing)]
            require(all(any(within(s["bbox"], r) for r in billing_rows) for s in native_billing),
                    "Unexpected protected text inside compact billing block.")
            billing_rules = [d for d in page.get_drawings() if within(d["rect"], billing)]
            for drawing in billing_rules:
                require(drawing["type"] == "s" and drawing["rect"].height < .01 and drawing.get("color") == (0., 0., 0.)
                        and 0 < drawing["width"] <= 1,
                        "Unsupported artwork in compact billing block.")
                box, pad = drawing["rect"], drawing["width"] / 2 + .15
                billing |= rect((box.x0 - pad, box.y0 - pad, box.x1 + pad, box.y1 + pad))
            require(within(billing, (295, 150, 577, 246)), "Unsupported compact billing rule envelope.")
            require(version.y1 < billing.y0, "Compact billing overlaps protected totals/version.")
            masks.append(billing)
            if "guarantees the repairs" in page.get_text():
                body = sorted([s for s in spans(page) if 250 <= s["bbox"][1] < 710], key=lambda s: (s["origin"][1], s["bbox"][0]))
                require(normalized(" ".join(s["text"] for s in body)) == normalized(" ".join(WARRANTY_PARAGRAPHS)),
                        "Mixed final page contains unknown/protected warranty text; refusing redaction.")
                require(bool(body), "Missing compact warranty boilerplate.")
                # Only this verified warranty block's native separator is editable.
                separators = [d for d in page.get_drawings() if d["type"] == "s" and d["rect"].height < .01
                              and 250 <= d["rect"].y0 < body[0]["bbox"][1] and d.get("color") == (0., 0., 0.)]
                require(len(separators) == 1 and within(separators[0]["rect"], (20, 250, 577, body[0]["bbox"][1])),
                        "Unsupported compact warranty separator.")
                separator = separators[0]
                require(0 < separator["width"] <= 1, "Unsupported compact warranty rule width.")
                pad = separator["width"] / 2 + .15
                warranty = rect((separator["rect"].x0 - pad, separator["rect"].y0 - pad,
                                 separator["rect"].x1 + pad, max(s["bbox"][3] for s in body) + .15))
                require(billing.y1 < warranty.y0, "Compact edit overlaps protected totals/version.")
                masks.append(warranty)
                plan["removed"].append("Estimate page %d: verified warranty boilerplate only; protected totals/version retained on the same page" % (i + 1))
            editable_areas = masks[2:]
            require(not any(any(rect(image["bbox"]).intersects(area) for area in editable_areas)
                            for image in page.get_image_info()),
                    "Compact billing/warranty contains native photos and cannot be removed.")
            for drawing in page.get_drawings():
                if any(within(drawing["rect"], area) for area in editable_areas):
                    require(drawing["type"] == "s" and drawing["rect"].height < .01 and drawing.get("color") == (0., 0., 0.),
                            "Unsupported artwork in compact billing/warranty block.")
                    plan["editable_rules"].append(repr({k: v for k, v in drawing.items() if k != "seqno"}))
            plan["removed"].append("Estimate page %d: verified insurance/customer billing only; protected totals/version retained" % (i + 1))
        else:
            require(not any(page.search_for(label) for label in ["Insurance Total $:", "Customer Total $:", "guarantees the repairs"]),
                    "Compact billing/warranty block is not on the final page.")
        plans.append(plan)
    require(len(set(ro_values)) == 1, "Inconsistent estimate RO Number.")
    return plans, claim, [ro_values[0], federal_id, phone[0]["text"].removeprefix("Phone: "), shop["text"], address[0]["text"]], len(doc)


def estimate_plans(doc):
    require(len(doc) >= 1, "Estimate must contain protected estimate pages.")
    if any(within(hit, (250, 60, 360, 82)) for hit in doc[0].search_for("Final Bill")):
        return compact_estimate_plans(doc)
    require(not any("guarantees the repairs" in page.get_text() and
                    any(term in page.get_text() for term in ["Estimate Totals", "Estimate Version", "Grand Total", "Net Total", "Supplement", "NOTE:"])
                    for page in doc),
            "Final warranty page contains protected estimate material and cannot be deleted.")
    first = doc[0]
    shop = anchor(first, "Total Recon Auto", (190, 0, 410, 26))
    title = anchor(first, "Final Bill", (250, 94, 360, 113))
    work, work_id, work_y = row(first, "Workfile ID:", (425, 4, 585, 20), 585)
    federal, federal_id, _ = row(first, "Federal ID:", (425, 17, 585, 31), 585)
    license_row, license_id, _ = row(first, "License Number:", (420, 28, 585, 43), 585)
    _, claim, _ = row(first, "Claim:", (280, 169, 420, 184), 420)
    require(bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}", claim)), "Invalid native Claim value.")
    phone = anchor(first, "Phone:", (225, 54, 395, 72))
    phone_spans = [s for s in spans(first) if rect(s["bbox"]).intersects(phone)]
    require(len(phone_spans) == 1, "Ambiguous shop phone header.")
    shop_phone = phone_spans[0]["text"].removeprefix("Phone:").strip()
    require(bool(shop_phone), "Missing shop phone.")
    customer_hits = [r for r in first.search_for(shop_phone) if within(r, (20, 175, 150, 222))]
    require(len(customer_hits) == 1, "Missing or ambiguous customer-block shop phone.")
    warranty_index = warranty_only(doc) if any("guarantees the repairs" in page.get_text() for page in doc) else len(doc)
    plans = []
    ro_values = []
    payment_seen = False
    for i, page in enumerate(doc):
        t = anchor(page, "Final Bill", (250, 94, 360, 113) if i == 0 else (250, 4, 360, 22))
        ro_area, ro, ro_y = row(page, "RO Number:", (20, 121, 250, 138) if i == 0 else (20, 30, 250, 48), 250)
        require(bool(re.fullmatch(r"\d+", ro)), "Unsupported native RO value.")
        ro_values.append(ro)
        masks = [rect((t.x0 - 0.15, t.y0 - 0.15, t.x1 + 0.15, t.y1 + 0.15)), ro_area]
        plan = {"masks": masks, "title_y": baseline(page, t), "ro_y": ro_y,
                "document_title": page.get_textbox(t).strip(),
                "ro_x": ro_area.x0 + 0.15, "removed": ["Estimate page %d: Final Bill title and RO Number" % (i + 1)]}
        if i == 0:
            # This full header region is derived from the detected title baseline and page edges,
            # then confirmed against the owner's expected redaction envelope.
            header = rect((page.rect.x0, page.rect.y0, page.rect.x1, baseline(page, t) + 5.45))
            require(within(header, (0, 0, 612, 113), 0.3) and header.y1 > 110,
                    "Unsupported estimate header envelope.")
            for text, bounds in [("TESLA CERTIFIED COLLISION REPAIR", (190, 28, 415, 45)),
                                 ("Southlawn", (185, 42, 425, 59)), ("FAX:", (230, 68, 390, 86))]:
                anchor(page, text, bounds)
            require(within(shop, header) and within(work, header) and within(federal, header) and within(license_row, header),
                    "Unsupported shop header layout.")
            header_text = [s["text"] for s in spans(page) if rect(s["bbox"]).intersects(header)]
            known = ["Total Recon Auto", "Workfile ID:", "Federal ID:", "License Number:",
                     work_id, federal_id, license_id, "TESLA CERTIFIED COLLISION REPAIR", "Final Bill"]
            require(all(text in known or text.startswith(("627 Southlawn Lane,", "Phone: " + shop_phone, "FAX: ("))
                        for text in header_text), "Unexpected protected text inside estimate shop header.")
            for image in page.get_image_info():
                require(within(image["bbox"], (15, 0, 185, 90)), "Estimate header contains an unsupported image.")
            vehicle, _, _ = row(page, "Vehicle Out:", (460, 247, 585, 263), 585)
            job, _, _ = row(page, "Job #:", (460, 274, 585, 290), 585, allow_empty=True)
            masks[:] = [header, ro_area, vehicle, job, rect(customer_hits[0])]
            plan.update(work_id=work_id, work_y=work_y, company_y=baseline(page, shop))
            plan["removed"] += ["Estimate page 1: shop name/address/phone/fax/Tesla line and logo", "Estimate page 1: Federal ID and License Number", "Estimate page 1: customer-block shop phone, Vehicle Out and Job #"]
        if i < warranty_index and page.search_for("Insurance Total $:"):
            require(not payment_seen and i == warranty_index - 1, "Insurance billing block is not on the final kept estimate page.")
            start, start_amount, start_y = row(page, "Insurance Total $:", (295, 350, 585, 700), 585)
            received, received_amount, received_y = row(page, "Received from Insurance $:", (295, start.y0, 585, 710), 585)
            end, end_amount, end_y = row(page, "Balance due from Insurance $:", (295, start.y0, 585, 710), 585)
            money = r"(?:\d{1,3}(?:,\d{3})*|\d+)\.\d{2}"
            require(all(re.fullmatch(money, value) for value in (start_amount, received_amount, end_amount)),
                    "Unsupported insurance billing amount; protected text cannot be removed.")
            versions = anchor(page, "Estimate Version", (20, 300, 585, start.y0))
            anchor(page, "Estimate Totals", (20, 200, 585, versions.y0))
            require(end.y0 > start.y1 and versions.y1 < start.y0, "Payment redaction overlaps estimate totals/versions.")
            billing_lines = [d["rect"] for d in page.get_drawings()
                             if d["type"] == "s" and d["rect"].height < 0.01
                             and start.y0 <= d["rect"].y0 <= end.y1
                             and d["rect"].x0 >= 295]
            payment_left = min([start.x0] + [r.x0 for r in billing_lines]) - 0.15
            require(295 <= payment_left <= 302, "Unsupported insurance-payment rule geometry.")
            billing = rect((payment_left, start.y0, page.rect.x1 - 7, end.y1))
            # Every removed span must belong to a proven label/amount row or an
            # aligned two-column insurer-payment detail row. Unknown notes inside
            # the broad billing-rule envelope are protected, not implicit edits.
            extras = [s for s in spans(page) if rect(s["bbox"]).intersects(billing)
                      and not any(within(s["bbox"], area) for area in (start, received, end))]
            detail_rows = collections.defaultdict(list)
            for span in extras:
                require(within(span["bbox"], billing) and received_y < span["origin"][1] < end_y,
                        "Unexpected protected text inside insurance billing block.")
                detail_rows[round(span["origin"][1], 2)].append(span)
            for y, items in detail_rows.items():
                items.sort(key=lambda s: s["bbox"][0])
                require(len(items) == 2 and abs((y - received_y) / 13.56 - round((y - received_y) / 13.56)) < .025
                        and within(items[0]["bbox"], (305, billing.y0, 520, billing.y1))
                        and within(items[1]["bbox"], (520, billing.y0, 585, billing.y1))
                        and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .&'()/-]*", items[0]["text"])
                        and not re.search(r"\b(?:NOTE|PROTECT|KEEP)\b", items[0]["text"], re.I)
                        and re.fullmatch(money, items[1]["text"]),
                        "Unexpected protected text inside insurance billing block.")
            masks.append(billing)
            plan["removed"].append("Estimate page %d: Insurance Total, Received from Insurance and Balance due billing block" % (i + 1))
            payment_seen = True
        plans.append(plan)
    require(payment_seen and len(set(ro_values)) == 1, "Missing billing anchors or inconsistent estimate RO Number.")
    require(not any(page.search_for("Customer Total $:") for page in list(doc)[:warranty_index]),
            "Customer billing block on a protected estimate page is unsupported.")
    return plans[:warranty_index], claim, [ro_values[0], federal_id, license_id, shop_phone], warranty_index


def image_plans(doc, source_claim, source_ro, claim, compact_shop=None):
    plans = []
    for page in doc:
        name = anchor(page, compact_shop[0] if compact_shop else "Total Recon Auto", (25, 22, 280, 45))
        title = anchor(page, "Image Report", (250, 75, 360, 93))
        address = anchor(page, compact_shop[1] if compact_shop else "Southlawn", (25, 40, 300, 58))
        phone = anchor(page, "Phone:", (25, 55, 300, 72))
        require(baseline(page, title) > baseline(page, phone), "Unsupported Image Report header ordering.")
        ro, ro_value, _ = row(page, "RO Number:", (30, 108, 130, 122), 130)
        vehicle, _, _ = row(page, "Vehicle Out:", (460, 94, 585, 108), 585, allow_empty=bool(compact_shop))
        if compact_shop:
            claim_row, native_claim, claim_y = wrapped_claim(page, "Claim Number:", (160, 108, 305, 122), 305, 130)
        else:
            claim_row, native_claim, claim_y = row(page, "Claim Number:", (160, 108, 305, 122), 305)
        require(native_claim == source_claim and ro_value == source_ro, "Estimate and image report claim/RO anchors mismatch.")
        # Derive the envelope from the actual header spans. Photo overlap is refused.
        header = rect((page.rect.x0, name.y0 - 5.3, max(s["bbox"][2] for s in spans(page) if s["bbox"][1] < title.y0) + 0.3, baseline(page, phone) + 4.9))
        require(within(header, (0, 19, 300, 72.2), 0.3) and within(address, header), "Unsupported Image Report header envelope.")
        header_text = [s["text"] for s in spans(page) if rect(s["bbox"]).intersects(header)]
        if compact_shop:
            require(header_text == [compact_shop[0], compact_shop[1], "Phone: " + compact_shop[2]],
                    "Estimate and image report compact shop headers mismatch.")
        else:
            require(len(header_text) == 3 and header_text[0] == "Total Recon Auto"
                    and header_text[1].startswith("627 Southlawn Lane,")
                    and header_text[2].startswith("Phone: ("), "Unexpected protected text inside image report shop header.")
        masks = [header, ro, vehicle]
        additions = [(name.x0, baseline(page, name) - 0.04, "companyName", 14, True),
                     (phone.x0, baseline(page, address) - 0.06, "address", 9.9, True),
                     (phone.x0, baseline(page, phone) - 0.08, "phone", 9.9, True)]
        if claim != native_claim:
            # An explicit owner claim override is the only allowed claim edit; otherwise retain native text.
            label = anchor(page, "Claim Number:", (160, 108, 305, 122))
            values = [s for s in spans(page) if s["bbox"][0] > label.x1
                      and within(s["bbox"], claim_row) and claim_y - .25 <= s["origin"][1] <= claim_y + 10.93]
            first = [s for s in values if abs(s["origin"][1] - claim_y) < .25]
            require(len(first) == 1 and len(values) <= 2, "Unsupported native claim value slots.")
            values.sort(key=lambda s: s["origin"][1])
            require("".join(s["text"].strip() for s in values) == native_claim
                    and (bool(compact_shop) or len(values) == 1), "Unsupported native claim value slots.")
            # Keep the original label. Clear only the verified value glyphs, not
            # the rectangle between the label and the native continuation.
            masks.extend(rect((s["bbox"][0] - .15, s["bbox"][1] - .15,
                               s["bbox"][2] + .15, s["bbox"][3] + .15)) for s in values)
            additions.append((first[0]["origin"][0], claim_y, "claim", 8.0248, False))
        plans.append({"masks": masks, "additions": additions, "removed": ["Image report page %d: shop name/address/phone/fax, RO Number and Vehicle Out" % (page.number + 1)]})
    return plans


def fonts():
    directory = os.environ.get("ESTIMATE_HEADER_FONT_DIR", "/usr/share/fonts/truetype/dejavu")
    regular = os.path.join(directory, "DejaVuSansCondensed.ttf")
    bold = os.path.join(directory, "DejaVuSansCondensed-Bold.ttf")
    require(os.path.isfile(regular) and os.path.isfile(bold), "DejaVu Sans Condensed regular and bold fonts are required.")
    return {False: (regular, fitz.Font(fontfile=regular)), True: (bold, fitz.Font(fontfile=bold))}


def text_capacity(page, font, x, y, size, masks, shift, right=612):
    """Horizontal space proven clear at the actual inserted glyph height.

    Source text, photos and vectors outside designated masks are obstacles. A
    longer header may use empty space, never erase or cover a neighboring field.
    """
    top, bottom = y - font.ascender * size, y - font.descender * size
    require(0 <= top < bottom <= 792, "Header setting would clip vertically.")
    edge = min(right, page.rect.width - shift - .5)
    obstacles = [rect(s["bbox"]) for s in spans(page)]
    obstacles += [rect(p["bbox"]) for p in page.get_image_info()]
    for drawing in page.get_drawings():
        box = drawing["rect"]
        pad = (drawing.get("width") or 0) / 2 + .05
        obstacles.append(rect((box.x0 - pad, box.y0 - pad, box.x1 + pad, box.y1 + pad)))
    for box in obstacles:
        if any(within(box, mask) for mask in masks):
            continue
        if box.y0 < bottom + .15 and box.y1 > top - .15 and box.x1 > x:
            edge = min(edge, box.x0 - .3)
    require(edge > x, "Header setting overlaps protected native content.")
    return edge - x


def image_text_plans(page, plan, fontset, settings, claim):
    """Preflight every insertion, including a bounded two-line value-only claim."""
    values = {"companyName": settings["companyName"], "address": ", ".join(settings["addressLines"]),
              "phone": "Phone: " + settings["phone"], "claim": claim}
    result = []
    for x, y, key, size, bold in plan["additions"]:
        font = fontset[bold][1]
        value = values[key]
        if key != "claim":
            width = text_capacity(page, font, x, y, size, plan["masks"], 3.5)
            require(font.text_length(value, fontsize=size) <= width,
                    "Header setting or claim number does not fit at the required font size.")
            result.append((value, x, y, size, bold, width))
            continue
        # Native CCC value columns end at x=305 and advance by 10.68pt.
        # A missing native continuation grants no redaction: its proposed glyph
        # area must independently be empty. Preserve every character in order.
        remaining = value
        for line in range(2):
            line_y = y + line * 10.68
            width = text_capacity(page, font, x, line_y, size, plan["masks"], 3.5, right=305)
            count = 0
            while count < len(remaining) and font.text_length(remaining[:count + 1], fontsize=size) <= width:
                count += 1
            require(count > 0, "Header setting or claim number does not fit at the required font size.")
            result.append((remaining[:count], x, line_y, size, bold, width))
            remaining = remaining[count:]
            if not remaining:
                break
        require(not remaining, "Header setting or claim number does not fit at the required font size.")
    return result


def estimate_text_plans(page, plan, fontset, settings, claim, document_title=None):
    result, boxes = [], []

    def add(value, x, y, size, bold=False, center=False, right=False, limit=560):
        font = fontset[bold][1]
        width = font.text_length(value, fontsize=size)
        start = x - width / 2 if center else x - width if right else x
        capacity = text_capacity(page, font, start, y, size, plan["masks"], 6.75)
        require(start >= 0 and width <= min(limit, capacity),
                "Header setting or claim number does not fit at the required font size.")
        box = rect((start, y - font.ascender * size, start + width, y - font.descender * size))
        require(not any(box.intersects(other) for other in boxes),
                "Header setting overlaps another required header field at the required font size.")
        boxes.append(box)
        result.append((value, start, y, size, bold, min(limit, capacity)))

    if page.number == 0:
        add(settings["companyName"], 296, plan["company_y"], 12, bold=True, center=True)
        for index, value in enumerate([*settings["addressLines"], "Phone: " + settings["phone"], settings["supplementLine"]]):
            add(value, 296, plan.get("header_line_y", plan["company_y"] + 20.8) + index * plan.get("header_line_step", 13.3), 9.9, center=True)
        add("Workfile ID:", 488.6, plan["work_y"], 8, right=True)
        add(plan["work_id"], 572.4, plan["work_y"], 8, right=True)
    add(document_title if document_title is not None else plan["document_title"], 298, plan["title_y"], 9.9, bold=True, center=True)
    add("Claim Number: " + claim, plan["ro_x"], plan["ro_y"], 9.9, bold=True, limit=250)
    return result


def write_text(page, fontset, text, x, y, size, bold=False, center=False, right=False, max_width=560):
    path, font = fontset[bold]
    width = font.text_length(text, fontsize=size)
    require(width <= max_width, "Header setting or claim number does not fit at the required font size.")
    if center:
        x -= width / 2
    if right:
        x -= width
    require(x >= 0 and x + width + (6.75 if max_width == 560 else 3.5) <= page.rect.width,
            "Header setting would clip after content shift.")
    fontname = "HeaderBold" if bold else "HeaderRegular"
    page.insert_font(fontname=fontname, fontfile=path)
    page.insert_text((x, y), text, fontsize=size, fontname=fontname, color=(0, 0, 0))


def apply(page, masks, editable_rules=(), shift=0):
    expected = chars(page, masks)
    images = photos(page, masks)
    # Older native redaction APIs do not expose a graphics policy. Fail closed if
    # any original vector artwork intersects an edit, rather than white-cover it.
    drawings = page.get_drawings()
    protected_drawings = []
    for drawing in drawings:
        box = drawing["rect"]
        padded = rect((box.x0 - 0.05, box.y0 - 0.05, box.x1 + 0.05, box.y1 + 0.05))
        overlaps = [m for m in masks if padded.intersects(m)]
        if overlaps:
            # The specified insurance-payment block includes native horizontal
            # billing rules. They are designated edits, not protected artwork.
            billing_rule = (drawing["type"] == "s" and box.height < 0.01
                            and drawing.get("color") == (0.0, 0.0, 0.0)
                            and any(m.x0 >= 295 and m.y0 >= 350 and within(box, m) for m in overlaps))
            require(billing_rule or repr({k: v for k, v in drawing.items() if k != "seqno"}) in editable_rules,
                    "Unexpected vector artwork intersects a redaction; unsupported header layout.")
        else:
            protected_drawings.append(drawing)
    for drawing in protected_drawings:
        # Check original protected paths, not generated white redaction fills.
        # Include stroke extents when proving the required translation fits.
        pad = drawing.get("width", 0) / 2 if "s" in drawing["type"] else 0
        require(drawing["rect"].x1 + shift + pad < page.rect.x1 + .01,
                "Content shift would clip protected vector artwork.")
    original_vectors = collections.Counter(repr({k: v for k, v in drawing.items() if k != "seqno"}) for drawing in protected_drawings)
    for area in masks:
        page.add_redact_annot(area, fill=(1, 1, 1), cross_out=False)
    # Native image REMOVE, never partial pixel blanking or a white overlay.
    # Debian 1.21 lacks the graphics keyword; its native redactor removes graphics
    # in the redaction. Newer PyMuPDF explicitly removes contained vector graphics.
    if "graphics" in inspect.signature(page.apply_redactions).parameters:
        page.apply_redactions(images=1, graphics=1)
    else:
        page.apply_redactions(images=1)
    verify_chars(expected, chars(page))
    verify_photos(images, photos(page))
    retained_vectors = collections.Counter(repr({k: v for k, v in drawing.items() if k != "seqno"}) for drawing in page.get_drawings())
    require(not (original_vectors - retained_vectors), "Protected native vector artwork changed during redaction.")


def shift_native(page, amount):
    # Keep original native text/vector/image operators; wrap their content streams
    # in a translation matrix. Do not recreate the page with show_pdf_page/raster data.
    body = b"\n".join(page.parent.xref_stream(x) for x in page.get_contents())
    xref = page.parent.get_new_xref()
    page.parent.update_object(xref, "<<>>")
    page.parent.update_stream(xref, ("q\n1 0 0 1 %.2f 0 cm\n" % amount).encode("ascii") + body + b"\nQ\n")
    page.set_contents(xref)


def forbidden_check(doc, forbidden):
    text = "\n".join(page.get_text() for page in doc)
    require(not re.search(r"Total\s*Recon|Southlawn|762-|\bRO\s+Number\b|Federal\s+ID|License\s+Number|Vehicle\s+Out|Job\s*#|Insurance Total|Received from Insurance|Balance due from Insurance|Customer Total|guarantees the repairs", text, re.I),
            "Forbidden shop/billing text remains in output.")
    for value in forbidden:
        require(not value or value.casefold() not in text.casefold(), "Forbidden original shop identifier remains in output.")
    # Garbage collection removes deleted objects; scan retained PDF dictionaries and
    # non-image/non-font streams as well as visible/native text for hidden plain strings.
    patterns = ["total recon", "southlawn", "762-", "ro number", "federal id", "license number"]
    patterns += [v.casefold() for v in forbidden if v]
    for xref in range(1, doc.xref_length()):
        obj = doc.xref_object(xref)
        require(not any(p in obj.casefold() for p in patterns), "Forbidden shop text remains in retained PDF objects.")
        if doc.xref_is_stream(xref) and not re.search(r"/(?:Image|FontFile\d?|CIDFont|Type1C|OpenType)\b", obj):
            content = doc.xref_stream(xref)
            # Font binaries are linked separately and are not PDF text payloads.
            if content.startswith((b"\x00\x01\x00\x00", b"OTTO")):
                continue
            for encoding in ("latin1", "utf-16-be"):
                decoded = content.decode(encoding, errors="ignore").casefold()
                require(not any(p in decoded for p in patterns), "Forbidden shop text remains in PDF content streams.")


def finalize(doc, snapshots, amount, forbidden):
    doc.set_metadata({})
    if hasattr(doc, "del_xml_metadata"):
        doc.del_xml_metadata()
    for page in doc:
        expected, images = snapshots[page.number]
        require(all(c[3] + amount < 612.01 for c in expected), "Content shift would clip protected text.")
        require(all(p[6] + amount < 612.01 for p in images), "Content shift would clip a native photo.")
        shift_native(page, amount)
        verify_chars(expected, chars(page), amount)
        verify_photos(images, photos(page), amount)
    # Full, nonincremental save; deleted objects/images cannot survive as old revisions.
    data = doc.tobytes(garbage=4, deflate=False, no_new_id=True)
    require(len(data) <= 40 * 1024 * 1024, "Output exceeds bounded size.")
    with fitz.open(stream=data, filetype="pdf") as saved:
        require(len(saved) == len(snapshots), "Output page count mismatch.")
        for page in saved:
            verify_chars(snapshots[page.number][0], chars(page), amount)
            verify_photos(snapshots[page.number][1], photos(page), amount)
        forbidden_check(saved, forbidden)
    return data


def validate_input(value):
    require(isinstance(value, dict) and set(value) <= {"estimate", "imageReport", "claimNumber", "documentTitle", "settings", "customerDetails", "naming"}, "Invalid header swap request.")
    defaults = {"companyName": "Whip Claims Management", "addressLines": ["PO BOX 10622", "Rockville, MD 20850"], "phone": "(855) 906-5949", "supplementLine": "For supplement requests call the number above", "logoEnabled": False}
    settings = value.get("settings", {})
    require(isinstance(settings, dict) and set(settings) <= set(defaults), "Invalid header settings.")
    settings = {**defaults, **settings}
    require(settings["logoEnabled"] is False, "Logo-on is unsupported; no logo may be inserted.")
    require(isinstance(settings["addressLines"], list) and len(settings["addressLines"]) == 2, "Two address lines are required.")
    values = [(settings[key], limit) for key, limit in [("companyName", 60), ("phone", 40), ("supplementLine", 100)]]
    values.extend((text, 60) for text in settings["addressLines"])
    for text, limit in values:
        require(isinstance(text, str) and 1 <= len(text) <= limit and re.fullmatch(r"[\x20-\x7e]+", text) and text.strip() == text,
                "Header settings must be bounded printable single lines.")
    claim = value.get("claimNumber")
    require(claim is None or isinstance(claim, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._/-]{0,59}", claim), "Unsupported claim override.")
    document_title = value.get("documentTitle")
    require("documentTitle" not in value or isinstance(document_title, str)
            and 1 <= len(document_title) <= 80 and re.fullmatch(r"[\x20-\x7e]+", document_title)
            and document_title.strip() == document_title,
            "Document title must be a printable single line of 1 to 80 characters.")
    files, total = [], 0
    for kind in ("estimate", "imageReport"):
        file = value.get(kind)
        require(isinstance(file, dict) and set(file) == {"filename", "base64"}, "Both PDF uploads are required.")
        name, encoded = file["filename"], file["base64"]
        require(isinstance(name, str) and 5 <= len(name) <= 180 and re.fullmatch(r"[^/\\\x00-\x1f\x7f]+\.pdf", name, re.I), "Invalid PDF filename.")
        require(isinstance(encoded, str) and len(encoded) <= ((MAX_PDF + 2) // 3) * 4, "PDF upload exceeds safety bound.")
        try:
            data = base64.b64decode(encoded, validate=True)
        except Exception:
            raise Unsupported("Invalid canonical PDF base64.") from None
        require(base64.b64encode(data).decode() == encoded and 0 < len(data) <= MAX_PDF, "Invalid or oversized PDF upload.")
        total += len(data)
        files.append((kind, name, data))
    require(total <= MAX_TOTAL, "Combined uploads exceed 30 MiB.")
    if "customerDetails" in value or "naming" in value:
        import pdf_customer_details as customer
        customer.validate_classic(value, files)
    return files, settings, claim, document_title


def transform(value):
    native_runtime()
    files, settings, override, document_title = validate_input(value)
    if "customerDetails" in value or "naming" in value:
        import pdf_customer_details as customer
        return customer.classic_transform(value, files, settings, transform)
    fontset = fonts()
    originals, outputs, removed = [], [], []
    estimate = open_pdf(files[0][2], 50)
    image = open_pdf(files[1][2], 100)
    try:
        plans, source_claim, forbidden, last = estimate_plans(estimate)
        claim = override or source_claim
        compact_shop = [forbidden[3], forbidden[4], forbidden[2]] if len(forbidden) == 5 else None
        imageplans = image_plans(image, source_claim, forbidden[0], claim, compact_shop)
        # Claim/header fit and empty continuation space in every image page are
        # proven before redacting either document or preparing a partial output.
        for page, plan in zip(image, imageplans):
            plan["text"] = image_text_plans(page, plan, fontset, settings, claim)
        for page, plan in zip(estimate, plans):
            plan["text"] = estimate_text_plans(page, plan, fontset, settings, claim, document_title)
        # All anchors in both files are validated before either document is changed.
        for (kind, name, data), doc in zip(files, (estimate, image)):
            originals.append({"filename": name, "sha256": digest(data), "size": len(data), "pages": len(doc)})
        if last < len(estimate):
            estimate.delete_page(last)
            removed.append("Estimate page %d: entire warranty-only page and Customer Total/Received/Balance billing block" % (last + 1))
        snapshots = []
        for page, plan in zip(estimate, plans):
            apply(page, plan["masks"], plan.get("editable_rules", ()), shift=6.75)
            for text, x, y, size, bold, width in plan["text"]:
                write_text(page, fontset, text, x, y, size, bold, max_width=width)
            snapshots.append((chars(page), photos(page)))
            removed.extend(plan["removed"])
        estimate_data = finalize(estimate, snapshots, 6.75, forbidden)
        snapshots = []
        for page, plan in zip(image, imageplans):
            apply(page, plan["masks"], shift=3.5)
            for text, x, y, size, bold, width in plan["text"]:
                write_text(page, fontset, text, x, y, size, bold, max_width=width)
            snapshots.append((chars(page), photos(page)))
            removed.extend(plan["removed"])
        image_data = finalize(image, snapshots, 3.5, forbidden)
        for (kind, name, _), data, pages in zip(files, (estimate_data, image_data), (len(estimate), len(image))):
            outputs.append({"kind": kind, "filename": name[:-4] + " - Whip.pdf", "base64": base64.b64encode(data).decode(), "size": len(data), "sha256": digest(data), "pages": pages})
        return {"files": outputs, "report": {"claimNumber": claim, "originals": originals, "removed": removed, "numericVerified": True, "photosVerified": True}}
    finally:
        estimate.close()
        image.close()


def main():
    raw = sys.stdin.buffer.read(MAX_JSON + 1)
    require(len(raw) <= MAX_JSON, "Request exceeds bounded JSON size.")
    try:
        value = json.loads(raw)
    except Exception:
        raise Unsupported("Invalid request JSON.") from None
    result = transform(value)
    # Atomic delivery: nothing reaches stdout until both PDFs and receipts pass.
    sys.stdout.write(json.dumps(result, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Unsupported as error:
        sys.stderr.write("HEADER_SWAP_ERROR: " + str(error) + "\n")
        sys.exit(2)
    except Exception as error:
        _emit_unexpected_diagnostic(error)
        sys.stderr.write("HEADER_SWAP_ERROR: Native PDF processing failed; no output was released.\n")
        sys.exit(2)
