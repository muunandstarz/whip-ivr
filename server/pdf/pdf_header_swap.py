#!/usr/bin/env python3
"""Bounded, offline native PDF header analysis / replacement. JSON in, JSON out.

AUTO is a conservative geometric CCC proposal, never an authorization derived
from a filename. Manual masks are bound to reviewed source bytes and every page.
No legacy billing, warranty, identity rewriting, page deletion or content shift.
"""
import base64
import collections
import inspect
import json
import math
import re
import sys

import estimate_header_swap as legacy
import pdf_customer_details as customer
import fitz

Unsupported = legacy.Unsupported
require = legacy.require
digest = legacy.digest
MAX_PDF = 20 * 1024 * 1024
MAX_TOTAL = 30 * 1024 * 1024
MAX_OUTPUT = 40 * 1024 * 1024
MAX_JSON = 43 * 1024 * 1024
MAX_PAGES = 150
DEFAULTS = {
    "companyName": "Whip Claims Management",
    "addressLines": ["PO BOX 10622", "Rockville, MD 20850"],
    "phone": "(855) 906-5949",
    "supplementLine": "For supplement requests call the number above",
    "logoEnabled": False,
}
KNOWN_TITLE = re.compile(r"(?:final\s*bill|parts\s*list|image\s*report|estimate(?:\s*of\s*record)?|supplement\s*\d{1,3})", re.I)
ACTIVE = re.compile(r"/(?:JavaScript|JS|OpenAction|AA|Launch|RichMedia|XFA|EmbeddedFiles|Filespec|AcroForm|ByteRange|Sig|URI|GoToR|GoToE|Sound|Movie|3D|Rendition|Collection|Encrypt)\b")
PROTECTED_BODY = re.compile(r"(?:Insurance\s+Total|Customer\s+Total|Received\s+from\s+(?:Insurance|Customer)|Balance\s+due|guarantees\s+the\s+repairs|\bwarranty\b|Estimate\s+Totals|Estimate\s+Version|Grand\s+Total|Net\s+Total|\bNOTE\s*:|\b(?:Qty|Quantity)\s+(?:Price|Rate)|\b(?:Labor|Paint)\s+(?:Hours|Rate|Total)|\b\d+\s+[ES]\d+\s+(?:Repair|Remove|Replace))", re.I)
PROTECTED_FIELDS = re.compile(r"(?:\b(?:Workfile\s*ID|Federal\s*ID|License\s*Number|RO\s*Number|Claim(?:\s*Number)?|Customer(?:\s+(?:Name|Phone|Telephone))?|Owner|Insurance(?:\s+Company)?|Insurer|Adjuster(?:\s+(?:Name|Phone|Telephone))?|Estimator|Comments?|Notes?|VIN|Odometer|Mileage|Loss\s*Date|Vehicle|Job\s*#)\s*:|\b(?:Qty|Quantity|Price|Rate|Amount|Hours|Description|Part\s*(?:Number|No\.?))\b)", re.I)
SHOP_CONTACT = re.compile(r"(?:\d+ [A-Za-z0-9 .,/-]+, [A-Z]{2} \d{5}|(?:Phone|FAX): \(\d{3}\) \d{3}-\d{4}(?:, Fax: \(\d{3}\) \d{3}-\d{4})?|PO BOX \d+|[A-Za-z .-]+, [A-Z]{2} \d{5})", re.I)
SPLIT_CONTACT = re.compile(r"(?:\d{1,6} [A-Za-z0-9 .'-]{1,80} (?:Street|St\.?|Lane|Ln\.?|Road|Rd\.?|Avenue|Ave\.?|Drive|Dr\.?|Boulevard|Blvd\.?|Court|Ct\.?|Way)|\(\d{3}\) \d{3}-\d{4})", re.I)


def inside(box, area, tolerance=0.001):
    return legacy.within(box, area, tolerance)


def strict_keys(value, allowed, required, message):
    require(isinstance(value, dict) and set(value) <= set(allowed)
            and set(required) <= set(value), message)


def printable(value, limit):
    return (isinstance(value, str) and 1 <= len(value) <= limit
            and value.strip() == value and re.fullmatch(r"[\x20-\x7e]+", value))


def validate_rect(value):
    if value is None:
        return None
    strict_keys(value, ("x", "y", "width", "height"), ("x", "y", "width", "height"), "Invalid header rectangle.")
    require(all(type(v) in (int, float) and math.isfinite(v) for v in value.values()), "Invalid header rectangle.")
    x, y, w, h = (value[key] for key in ("x", "y", "width", "height"))
    require(0 <= x < 1 and 0 <= y < .35 and w > 0 and h > 0
            and x + w <= 1.000001 and y + h <= .350001,
            "Select a header within the top 35% of the page.")
    return dict(value)


def validate_input(value, operation):
    strict_keys(value, ("operation", "documents", "settings"), ("documents",), "Invalid PDF header request.")
    require(value.get("operation", operation) == operation, "Invalid PDF header operation.")
    settings = value.get("settings", {})
    strict_keys(settings, DEFAULTS, (), "Invalid header settings.")
    settings = {**DEFAULTS, **settings}
    require(settings["logoEnabled"] is False, "Logo insertion is unsupported.")
    require(isinstance(settings["addressLines"], list) and len(settings["addressLines"]) == 2, "Two address lines are required.")
    require(all(printable(settings[key], limit) for key, limit in
                (("companyName", 60), ("phone", 40), ("supplementLine", 100)))
            and all(printable(line, 60) for line in settings["addressLines"]),
            "Header settings must be bounded printable single lines.")
    documents = value["documents"]
    require(isinstance(documents, list) and 1 <= len(documents) <= 6, "Supply between one and six PDFs.")
    files, ids, total = [], set(), 0
    for item in documents:
        strict_keys(item, ("id", "filename", "base64", "title", "selection", "customerDetails", "naming"), ("id", "filename", "base64"), "Invalid PDF document.")
        id_, name, encoded = (item[key] for key in ("id", "filename", "base64"))
        require(isinstance(id_, str) and re.fullmatch(r"[A-Za-z0-9_-]{1,60}", id_) and id_ not in ids, "Document IDs must be bounded and unique.")
        ids.add(id_)
        require(isinstance(name, str) and 5 <= len(name) <= 180
                and re.fullmatch(r"[^/\\\x00-\x1f\x7f]+\.pdf", name, re.I), "Use a PDF filename without paths or control characters.")
        require(isinstance(encoded, str) and 8 <= len(encoded) <= ((MAX_PDF + 2) // 3) * 4, "PDF exceeds the 20 MiB input limit.")
        try:
            data = base64.b64decode(encoded, validate=True)
        except Exception:
            raise Unsupported("Use canonical PDF base64.") from None
        require(base64.b64encode(data).decode() == encoded and 0 < len(data) <= MAX_PDF, "Use canonical PDF base64 within the 20 MiB limit.")
        total += len(data)
        require(total <= MAX_TOTAL, "Combined PDF uploads exceed 30 MiB.")
        customer.validate_item(item, data)
        require("title" not in item or printable(item["title"], 80), "Use a printable single-line title of at most 80 characters.")
        selection = item.get("selection")
        if "selection" in item:
            strict_keys(selection, ("sourceSha256", "reviewed", "pages"), ("sourceSha256", "reviewed", "pages"), "Invalid reviewed page selection.")
            require(selection["reviewed"] is True, "Manual selection must be reviewed.")
            require(isinstance(selection["sourceSha256"], str) and re.fullmatch(r"[a-f0-9]{64}", selection["sourceSha256"]), "Invalid source hash.")
            require(selection["sourceSha256"] == digest(data), "Source hash changed; analyze and review these PDF bytes again.")
            entries = selection["pages"]
            require(isinstance(entries, list) and 1 <= len(entries) <= MAX_PAGES, "Select every page exactly once; use null for no header.")
            seen = set()
            for entry in entries:
                strict_keys(entry, ("page", "rect"), ("page", "rect"), "Invalid page selection.")
                number = entry["page"]
                require(type(number) is int and 1 <= number <= MAX_PAGES and number not in seen, "Select every page exactly once; use null for no header.")
                seen.add(number)
                validate_rect(entry["rect"])
        files.append((item, data))
    return files, settings


def open_pdf(data):
    require(data.startswith(b"%PDF-"), "Input must contain an actual PDF.")
    try:
        doc = fitz.open(stream=data, filetype="pdf")
    except Exception:
        raise Unsupported("Malformed or unsupported PDF.") from None
    try:
        require(not doc.needs_pass and not doc.is_encrypted and not doc.is_repaired, "Encrypted or repaired PDFs are unsupported.")
        require(1 <= len(doc) <= MAX_PAGES, "PDF page count exceeds 150 pages.")
        require(doc.xref_length() <= 20000, "PDF object count exceeds the safety bound.")
        require(not doc.embfile_count() and not doc.get_ocgs() and not doc.get_toc(), "Attachments, layers and outlines are unsupported.")
        for xref in range(1, doc.xref_length()):
            require(not ACTIVE.search(doc.xref_object(xref)), "Active payloads, embedded files and signatures are unsupported.")
        for page in doc:
            box = page.mediabox
            require(page.rotation == 0 and page.mediabox == page.cropbox
                    and abs(box.x0) < .001 and abs(box.y0) < .001
                    and 200 <= box.width <= 1440 and 200 <= box.height <= 1440,
                    "Use unrotated, uncropped pages with ordinary bounded native dimensions.")
            require(not list(page.annots() or []) and not list(page.widgets() or []) and not page.get_links(), "Annotations, widgets, forms and links are unsupported.")
            text = page.get_text()
            require(bool(text.strip()), "Scanned or non-native-text pages are unsupported.")
            require(len(text) <= 250000 and len(page.get_image_info()) <= 1000
                    and len(page.get_drawings()) <= 10000, "Page content exceeds the native safety bound.")
        return doc
    except Exception:
        doc.close()
        raise


def title_span(page):
    """Actual native title only. The filename and metadata never participate."""
    spans = legacy.spans(page)
    known = [s for s in spans if KNOWN_TITLE.fullmatch(s["text"].strip())
             and s["bbox"][1] >= 0 and s["bbox"][3] < page.rect.height * .35]
    if len(known) == 1:
        return known[0]
    if known:
        return None
    # An unfamiliar title is reported only if it is an unambiguous centered,
    # prominent native line, not a company, label, note or arbitrary body line.
    candidates = [s for s in spans if printable(s["text"], 180)
                  and 8 <= s["size"] <= 32 and 8 <= s["bbox"][1]
                  and s["bbox"][3] <= page.rect.height * .22
                  and (abs((s["bbox"][0] + s["bbox"][2]) / 2 - page.rect.width / 2) < page.rect.width * .08
                       or inside(s["bbox"], (250, 60, page.rect.width - 20, 113)))
                  and not re.search(r":|Total Recon|Whip Claims|Phone|FAX|PO BOX|\b(?:ID|MD|Road|Lane|Street|BOX)\b", s["text"], re.I)]
    return candidates[0] if len(candidates) == 1 else None


def hit(page, value, bounds):
    found = [s for s in legacy.spans(page) if s["text"] == value and inside(s["bbox"], bounds)]
    require(len(found) == 1, "CCC header anchors are missing or ambiguous; review a manual selection.")
    return found[0]


def normalized(page, area):
    return {"x": area.x0 / page.rect.width, "y": area.y0 / page.rect.height,
            "width": area.width / page.rect.width, "height": area.height / page.rect.height}


def absolute(page, value):
    validate_rect(value)
    return fitz.Rect(value["x"] * page.rect.width, value["y"] * page.rect.height,
                     min(1, value["x"] + value["width"]) * page.rect.width,
                     min(.35, value["y"] + value["height"]) * page.rect.height)


def shifted_parts_proposal(page, title, spans):
    """Separate shifted Letter PartsList profile; the ID column is never edited."""
    def unique(pattern, bounds, flags=0):
        # Count across the whole native page, not just the expected envelope:
        # a duplicate outside the envelope is still ambiguous.
        matches = [s for s in spans if re.fullmatch(pattern, s["text"], flags)]
        require(len(matches) == 1 and inside(matches[0]["bbox"], bounds),
                "Shifted PartsList anchors are missing or ambiguous; review manually.")
        return matches[0]

    shop = unique(r"Total Recon Auto", (237, 22, 343, 39))
    unique(r"parts\s*list", (266, 99, 316, 114), re.I)
    require(title is not None and re.fullmatch(r"parts\s*list", title["text"], re.I)
            and inside(title["bbox"], (266, 99, 316, 114)),
            "Unknown shifted PartsList title geometry; review manually.")
    company = [shop,
               unique(r"Tesla Certified Collision Repair", (203, 40, 375, 55), re.I),
               unique(r"\d+ [A-Za-z0-9 .,/-]+, [A-Z]{2} \d{5}", (190, 54, 405, 69)),
               unique(r"Phone: \(\d{3}\) \d{3}-\d{4}", (237, 67, 342, 82)),
               unique(r"FAX: \(\d{3}\) \d{3}-\d{4}", (242, 80, 338, 95))]
    identifiers = []
    for label, bounds in (("Workfile ID:", (433, 22, 504, 34)),
                          ("Federal ID:", (436, 33, 504, 45)),
                          ("License Number:", (416, 43, 504, 56))):
        labels = page.search_for(label)
        require(len(labels) == 1 and inside(labels[0], bounds),
                "Shifted PartsList identifier labels are missing or ambiguous; review manually.")
        row, value, _ = legacy.row(page, label, (bounds[0], bounds[1], 559, bounds[3]), 559)
        values = [box for box in page.search_for(value)
                  if inside(box, (504, bounds[1], 559, bounds[3]))]
        require(printable(value, 60) and len(values) == 1,
                "Unknown shifted PartsList identifier geometry; review manually.")
        identifiers.append(row)
    area = fitz.Rect(190, 20, 405, 98)
    require(all(inside(s["bbox"], area) for s in company)
            and not any(box.intersects(area) for box in identifiers)
            and not fitz.Rect(title["bbox"]).intersects(area),
            "Shifted PartsList header overlaps protected content; review manually.")
    require(all(s in company for s in spans if fitz.Rect(s["bbox"]).intersects(area)),
            "Unknown text inside shifted PartsList header; review manually.")
    require(not any(fitz.Rect(image["bbox"]).intersects(area) for image in page.get_image_info())
            and not any(drawing_box(drawing).intersects(area) for drawing in page.get_drawings()),
            "Unknown artwork inside shifted PartsList header; review manually.")
    masks_snapshot(page, [area])
    return {"page": page.number + 1, "rect": normalized(page, area)}


def known_proposals(doc):
    """Legacy native anchor envelopes, but never its billing / warranty masks.

    Independent documents and pages: no claim, RO or mandatory-pair matching.
    A continuation without a repeated shop header is an explicit no-header page.
    Unknown shop artwork/text in an AUTO envelope makes the whole doc manual.
    """
    require(all(abs(p.rect.width - 612) < .01 and abs(p.rect.height - 792) < .01 for p in doc), "CCC AUTO requires its known Letter geometry; review manually.")
    titles = [title_span(p) for p in doc]
    require(titles[0] and KNOWN_TITLE.fullmatch(titles[0]["text"])
            and all(t is None or KNOWN_TITLE.fullmatch(t["text"]) for t in titles)
            and len({t["text"].casefold() for t in titles if t}) == 1,
            "CCC titles are missing or ambiguous; review manually.")
    result = []
    for i, page in enumerate(doc):
        title = titles[i]
        spans = legacy.spans(page)
        image_profile = re.fullmatch(r"image\s*report", titles[0]["text"], re.I) is not None
        # A distinct lower shop line selects only the bounded PartsList profile;
        # failures never fall back to a broader legacy mask.
        if re.fullmatch(r"parts\s*list", titles[0]["text"], re.I) and any(
                s["text"] == "Total Recon Auto" and s["bbox"][1] >= 22 for s in spans):
            result.append(shifted_parts_proposal(page, title, spans))
            continue
        shops = [s for s in spans if re.fullmatch(r"Total Recon(?: Auto|[- ]+[A-Za-z .]+)", s["text"])
                 and inside(s["bbox"], (25, 22, 280, 45) if image_profile else (190, 0, 420, 26))]
        if not shops and i > 0 and not image_profile:
            require(title is None or inside(title["bbox"], (250, 4, 360, 22)), "Unknown continuation title geometry; review manually.")
            legacy.row(page, "RO Number:", (20, 30, 250, 48), 250)
            # A second shop elsewhere is not a validated no-header continuation.
            require(not any(re.search(r"Total Recon|Phone:|Federal ID:|Workfile ID:", s["text"], re.I)
                            for s in spans if s["bbox"][1] < 90), "Unknown repeated CCC header; review manually.")
            result.append({"page": i + 1, "rect": None})
            continue
        require(len(shops) == 1, "CCC shop header is missing or ambiguous; review manually.")
        require(title is not None, "Repeated CCC shop header lacks a proven title; review manually.")
        shop = shops[0]
        if image_profile:
            require(inside(title["bbox"], (250, 75, 360, 93)), "Unknown Image Report title geometry; review manually.")
            addresses = [s for s in spans if inside(s["bbox"], (25, 40, 300, 58))
                         and re.fullmatch(r"\d+ [A-Za-z0-9 .,/-]+, [A-Z]{2} \d{5}", s["text"])]
            phones = [s for s in spans if inside(s["bbox"], (25, 55, 300, 72))
                      and re.fullmatch(r"Phone: \(\d{3}\) \d{3}-\d{4}(?:, Fax: \(\d{3}\) \d{3}-\d{4})?", s["text"])]
            require(len(addresses) == len(phones) == 1, "Unknown Image Report shop geometry; review manually.")
            area = fitz.Rect(0, shop["bbox"][1] - 5.3, 300, phones[0]["origin"][1] + 4.9)
            allowed = {shop["text"], addresses[0]["text"], phones[0]["text"]}
            require(all(s["text"] in allowed for s in spans if fitz.Rect(s["bbox"]).intersects(area)), "Unknown protected text inside CCC header; review manually.")
            require(not any(fitz.Rect(image["bbox"]).intersects(area) for image in page.get_image_info()), "Unknown CCC header image; review manually.")
        else:
            compact = inside(title["bbox"], (250, 60, 360, 82))
            require(compact or inside(title["bbox"], (250, 94, 360, 113)), "Unknown CCC title geometry; review manually.")
            work, work_id, _ = legacy.row(page, "Workfile ID:", (425, 4, 585, 20), 585)
            federal, federal_id, _ = legacy.row(page, "Federal ID:", (425, 17, 585, 31), 585)
            allowed = {shop["text"], "Workfile ID:", work_id, "Federal ID:", federal_id}
            if compact:
                address_bounds, phone_bounds = (180, 27, 430, 41), (220, 40, 410, 55)
            else:
                _, license_id, _ = legacy.row(page, "License Number:", (420, 28, 585, 43), 585)
                hit(page, "TESLA CERTIFIED COLLISION REPAIR", (190, 28, 415, 45))
                allowed.update(("License Number:", license_id, "TESLA CERTIFIED COLLISION REPAIR"))
                address_bounds, phone_bounds = (185, 42, 425, 59), (225, 54, 395, 72)
            addresses = [s for s in spans if inside(s["bbox"], address_bounds)
                         and re.fullmatch(r"\d+ [A-Za-z0-9 .,/-]+, [A-Z]{2} \d{5}", s["text"])]
            phones = [s for s in spans if inside(s["bbox"], phone_bounds)
                      and re.fullmatch(r"Phone: \(\d{3}\) \d{3}-\d{4}", s["text"])]
            require(len(addresses) == len(phones) == 1, "Unknown CCC address/phone geometry; review manually.")
            allowed.update((addresses[0]["text"], phones[0]["text"]))
            if not compact:
                faxes = [s for s in spans if inside(s["bbox"], (230, 68, 390, 86))
                         and re.fullmatch(r"FAX: \(\d{3}\) \d{3}-\d{4}", s["text"])]
                require(len(faxes) == 1, "Unknown CCC fax geometry; review manually.")
                allowed.add(faxes[0]["text"])
            # Preserve the actual source title natively; it is not an AUTO edit.
            # The right-hand identifier column is NEVER an implicit shop edit.
            # Legacy broad masks are not used: only the isolated company column.
            area = fitz.Rect(0, 0, 420, title["bbox"][1] - max(4, title["size"] * .4))
            require(inside(shop["bbox"], area) and inside(addresses[0]["bbox"], area)
                    and inside(phones[0]["bbox"], area), "Shop header cannot be separated from protected identifiers; review manually.")
            require(not any(fitz.Rect(s["bbox"]).intersects(area) for s in spans
                            if s["text"] in {"Workfile ID:", work_id, "Federal ID:", federal_id}
                            or s["text"].startswith(("License Number:", "RO Number:", "Claim:"))),
                    "Shop header overlaps protected identifiers; review manually.")
            require(all(s["text"] in allowed for s in spans if fitz.Rect(s["bbox"]).intersects(area)), "Unknown protected text inside CCC header; review manually.")
            for image in page.get_image_info():
                if fitz.Rect(image["bbox"]).intersects(area):
                    require(not compact and inside(image["bbox"], (15, 0, 185, 90)), "Unknown CCC header image; review manually.")
        masks_snapshot(page, [area])
        result.append({"page": i + 1, "rect": normalized(page, area)})
    require(any(p["rect"] is not None for p in result), "No known editable shop header; review manually.")
    return result


def receipt(item, data, doc):
    return {"id": item["id"], "filename": item["filename"], "sha256": digest(data), "size": len(data), "pages": len(doc)}


def inspect_document(item, data, doc):
    title = title_span(doc[0])
    try:
        suggestions = known_proposals(doc)
        recognized = True
        reason = "Known native CCC shop header geometry. Review each proposed header; titles and body stay protected."
    except Unsupported:
        suggestions = [{"page": i + 1, "rect": None} for i in range(len(doc))]
        recognized = False
        reason = "Unfamiliar or ambiguous header geometry. Manually select every page, using null for pages with no header."
    result = {**receipt(item, data, doc), "detectedTitle": title["text"] if title else "",
              "recognized": recognized, "suggestions": suggestions, "reason": reason}
    fields = customer.analyze_fields(doc)
    if fields:
        result["customerFields"] = fields
    return result


def native_chars(page, masks=()):
    result = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for char in span["chars"]:
                    box = fitz.Rect(char["bbox"])
                    intersects = [mask for mask in masks if box.intersects(mask)]
                    if intersects:
                        require(any(inside(box, mask) for mask in intersects), "Selection partially intersects a text glyph; include the entire glyph or exclude it.")
                        continue
                    result.append((char["c"], *char["bbox"], *char["origin"], span["font"], span["size"], span["color"], tuple(line["dir"])))
    return sorted(result, key=lambda c: (round(c[2], 3), round(c[1], 3), c[0], c[7]))


def verify_chars(expected, actual):
    require(len(expected) == len(actual), "Protected native text/number count changed; no output was released.")
    for a, b in zip(expected, actual):
        require(a[0] == b[0] and a[7] == b[7] and a[9:] == b[9:]
                and all(abs(a[i] - b[i]) < .025 for i in (1, 2, 3, 4, 5, 6, 8)),
                "Protected text, numbers or native geometry changed; no output was released.")
    pattern = r"\d+(?:[.,/-]\d+)*"
    require(re.findall(pattern, "".join(c[0] for c in expected)) == re.findall(pattern, "".join(c[0] for c in actual)), "Protected numeric values changed; no output was released.")


def image_snapshot(page, masks=()):
    if hasattr(page, "_image_info"):
        page._image_info = None
    result = []
    for image in page.get_image_info(xrefs=True):
        box = fitz.Rect(image["bbox"])
        overlaps = [mask for mask in masks if box.intersects(mask)]
        if overlaps:
            require(any(inside(box, mask) for mask in overlaps), "Selection partially intersects a photograph or full-page scan; protected pixels cannot be proven exact.")
            continue
        xref = image["xref"]
        require(xref > 0, "Inline images cannot be verified byte-for-byte.")
        mask = page.parent.xref_get_key(xref, "SMask")
        smask = None
        if mask[0] == "xref":
            smask_xref = int(mask[1].split()[0])
            smask = (digest(page.parent.xref_stream_raw(smask_xref)), tuple(page.parent.xref_get_key(smask_xref, key) for key in ("Width", "Height", "BitsPerComponent", "ColorSpace", "Decode")))
        result.append((digest(page.parent.xref_stream_raw(xref)), smask,
                       image["width"], image["height"], image["bpc"], image["colorspace"],
                       tuple(image["bbox"]), tuple(image["transform"]),
                       tuple(page.parent.xref_get_key(xref, key) for key in ("Decode", "Interpolate", "ImageMask"))))
    return sorted(result, key=repr)


def drawing_box(drawing):
    box = drawing["rect"]
    pad = (drawing.get("width") or 0) / 2 if "s" in drawing["type"] else 0
    pad += .05  # include degenerate line rectangles and stroke extents
    return fitz.Rect(box.x0 - pad, box.y0 - pad, box.x1 + pad, box.y1 + pad)


def vectors_snapshot(page, masks=()):
    result = collections.Counter()
    for drawing in page.get_drawings():
        box = drawing_box(drawing)
        overlaps = [mask for mask in masks if box.intersects(mask)]
        if overlaps:
            require(any(inside(box, mask) for mask in overlaps), "Selection partially intersects vector artwork; include its whole stroke envelope or exclude it.")
            require("graphics" in inspect.signature(page.apply_redactions).parameters, "Native graphics redaction is unavailable; exclude vector artwork.")
            continue
        result[repr({key: value for key, value in drawing.items() if key != "seqno"})] += 1
    return result


def masks_snapshot(page, masks):
    return (native_chars(page, masks), image_snapshot(page, masks), vectors_snapshot(page, masks))


def verify_snapshot(page, expected, masks):
    actual = masks_snapshot(page, masks)
    verify_chars(expected[0], actual[0])
    require(expected[1] == actual[1], "Protected photo bytes, soft masks or geometry changed; no output was released.")
    require(expected[2] == actual[2], "Protected vector geometry changed; no output was released.")


def geometry(page):
    return (tuple(page.rect), tuple(page.mediabox), tuple(page.cropbox), tuple(page.trimbox), tuple(page.bleedbox), tuple(page.artbox), page.rotation)


def subtract(area, protected):
    """Carve a native title out of a selected region without repainting it."""
    intersection = area & protected
    if intersection.is_empty:
        return [area]
    boxes = [fitz.Rect(area.x0, area.y0, area.x1, intersection.y0),
             fitz.Rect(area.x0, intersection.y1, area.x1, area.y1),
             fitz.Rect(area.x0, intersection.y0, intersection.x0, intersection.y1),
             fitz.Rect(intersection.x1, intersection.y0, area.x1, intersection.y1)]
    return [box for box in boxes if box.width > .01 and box.height > .01]


def wrap(value, font, size, width):
    result, rest = [], value
    while rest:
        count = 0
        while count < len(rest) and font.text_length(rest[:count + 1], fontsize=size) <= width:
            count += 1
        if not count:
            return None
        if count < len(rest):
            space = rest.rfind(" ", 0, count + 1)
            if space > 0:
                count = space
        result.append(rest[:count])
        rest = rest[count:].lstrip(" ")
        if len(result) > 30:
            return None
    return result


def layout_text(masks, fontset, settings, replacement=None):
    """All wrapping, capacity, native glyph bounds and overlap proven pre-edit."""
    values = [settings["companyName"], *settings["addressLines"], "Phone: " + settings["phone"], settings["supplementLine"]]
    for area in sorted(masks, key=lambda b: (-b.get_area(), b.y0, b.x0)):
        width = area.width - 2
        if width <= 0:
            continue
        for size in (12, 11, 10, 9, 8):
            rows = []
            for i, value in enumerate(values):
                lines = wrap(value, fontset[i == 0][1], size, width)
                if lines is None:
                    break
                rows.extend((line, i == 0) for line in lines)
            else:
                title_rows = wrap(replacement, fontset[True][1], size, width) if replacement else []
                if title_rows is None:
                    continue
                rows.extend((line, True) for line in title_rows)
                max_ascent = max(fontset[b][1].ascender for _, b in rows)
                min_descent = min(fontset[b][1].descender for _, b in rows)
                height = (max_ascent - min_descent) * size
                step = height + .3
                if height * len(rows) + .3 * (len(rows) - 1) > area.height - 1:
                    continue
                result = []
                for i, (line, bold) in enumerate(rows):
                    font = fontset[bold][1]
                    text_width = font.text_length(line, fontsize=size)
                    x = area.x0 + (area.width - text_width) / 2
                    y = area.y0 + .5 + max_ascent * size + step * i
                    box = fitz.Rect(x, y - font.ascender * size, x + text_width, y - font.descender * size)
                    require(inside(box, area) and not any(box.intersects(r[6]) for r in result), "Header text would overlap or clip.")
                    result.append((line, x, y, size, bold, text_width, box))
                return result
    raise Unsupported("Header settings or title do not fit at a native font size of at least 8. Select a larger clear header region or shorten the settings.")


def protected_selection(page, area, protect_images=False):
    """Review authorizes a company mask, never identifiers or arbitrary figures."""
    if protect_images:
        require(not any(fitz.Rect(image["bbox"]).intersects(area) for image in page.get_image_info()),
                "Manual selection intersects a photograph or unknown raster logo; exclude its complete image area.")
    spans = legacy.spans(page)
    fields = [span for span in spans if PROTECTED_FIELDS.search(span["text"])]
    for span in spans:
        if not fitz.Rect(span["bbox"]).intersects(area):
            continue
        text = span["text"].strip()
        row_value = any(abs(span["origin"][1] - field["origin"][1]) < .25
                        and span["bbox"][0] >= field["bbox"][0] - .2 for field in fields)
        require(not PROTECTED_BODY.search(text) and not PROTECTED_FIELDS.search(text)
                and not row_value
                and (not re.search(r"\d|[$]", text)
                     or SHOP_CONTACT.fullmatch(text) or SPLIT_CONTACT.fullmatch(text)
                     or KNOWN_TITLE.fullmatch(text)),
                "Selection includes protected billing, warranty or body material, identifiers or figures; select only the shop header.")


def prepare(page, selection, settings, fontset, requested_title, manual=False):
    title = title_span(page)
    candidates = [span for span in legacy.spans(page)
                  if KNOWN_TITLE.fullmatch(span["text"].strip())
                  and span["bbox"][1] >= 0 and span["bbox"][3] < page.rect.height * .35]
    require(len(candidates) <= 1,
            "Native titles are ambiguous; no title or header edits can be safely authorized on this page.")
    # A document title override acts only on proven native titled pages. Never
    # invent a title on a title-free continuation or an explicit no-header page.
    replace = requested_title is not None and title is not None and requested_title != title["text"]
    if selection is None:
        require(not replace, "To change the title, manually include the entire existing title in the selected region on every titled page.")
        return {"masks": [], "text": [], "protected": masks_snapshot(page, []), "geometry": geometry(page)}
    area = absolute(page, selection)
    # Validate the original whole selection before carving protected title glyphs.
    masks_snapshot(page, [area])
    protected_selection(page, area, protect_images=manual)
    if replace:
        require(title is not None and inside(title["bbox"], area), "To change the title, manually include the entire existing title in the selected region; an unknown or protected title cannot be silently renamed.")
        masks = [area]
    elif title and fitz.Rect(title["bbox"]).intersects(area):
        require(inside(title["bbox"], area), "Selection partially intersects the native title; include its whole line or exclude it.")
        box = fitz.Rect(title["bbox"])
        pad = max(4, title["size"] * .4)
        masks = subtract(area, fitz.Rect(box.x0 - pad, box.y0 - pad, box.x1 + pad, box.y1 + pad))
    else:
        masks = [area]
    text = layout_text(masks, fontset, settings, requested_title if replace else None)
    return {"masks": masks, "text": text, "protected": masks_snapshot(page, masks), "geometry": geometry(page)}


def apply(page, plan, fontset):
    if not plan["masks"]:
        return
    for area in plan["masks"]:
        page.add_redact_annot(area, fill=None, cross_out=False)
    kwargs = {"images": 1}
    if "graphics" in inspect.signature(page.apply_redactions).parameters:
        kwargs["graphics"] = 1
    page.apply_redactions(**kwargs)
    for value, x, y, size, bold, _, _ in plan["text"]:
        fontname = "FlexibleHeaderBold" if bold else "FlexibleHeaderRegular"
        page.insert_font(fontname=fontname, fontfile=fontset[bold][0])
        page.insert_text((x, y), value, fontsize=size, fontname=fontname, color=(0, 0, 0))
    customer.insert_existing(page, plan)
    verify_snapshot(page, plan["protected"], plan["masks"])


def finalize(doc, plans, source, settings, item):
    doc.set_metadata({})
    if hasattr(doc, "del_xml_metadata"):
        doc.del_xml_metadata()
    # No clock, randomness, incremental history or regenerated document ID.
    payload = customer.seed_payload({"source": digest(source), "settings": settings,
                                     "selection": item.get("selection"), "title": item.get("title")}, item)
    if "classicSource" in item:
        payload["classicSource"] = item["classicSource"]
    seed = digest(json.dumps(payload,
                             sort_keys=True, separators=(",", ":")).encode())[:32]
    doc.xref_set_key(-1, "ID", "[<%s><%s>]" % (seed, seed))
    snapshots = [masks_snapshot(page, []) for page in doc]
    data = doc.tobytes(garbage=4, deflate=False, no_new_id=True)
    require(len(data) <= MAX_OUTPUT, "PDF output exceeds 40 MiB; no output was released.")
    with fitz.open(stream=data, filetype="pdf") as saved:
        require(not saved.is_repaired and not saved.is_encrypted and len(saved) == len(plans), "Saved PDF safety or page count changed.")
        for page, plan, snapshot in zip(saved, plans, snapshots):
            require(geometry(page) == plan["geometry"], "Saved native page geometry changed; no output was released.")
            verify_snapshot(page, plan["protected"], plan["masks"])
            verify_snapshot(page, snapshot, [])
    return data


def opened(value, operation):
    legacy.native_runtime()
    files, settings = validate_input(value, operation)
    docs = []
    try:
        for _, data in files:
            docs.append(open_pdf(data))
            require(sum(len(doc) for doc in docs) <= MAX_PAGES, "Combined PDFs exceed 150 pages.")
        return files, settings, docs
    except Exception:
        for doc in docs:
            doc.close()
        raise


def analyze(value):
    files, _, docs = opened(value, "analyze")
    try:
        return {"documents": [inspect_document(item, data, doc) for (item, data), doc in zip(files, docs)]}
    finally:
        for doc in docs:
            doc.close()


def transform(value):
    files, settings, docs = opened(value, "transform")
    try:
        fontset = legacy.fonts()
        all_plans, originals, extensions = [], [], []
        extended = any("customerDetails" in item or "naming" in item for item, _ in files)
        # Preflight every document and every insertion before any redaction.
        for (item, data), doc in zip(files, docs):
            originals.append(receipt(item, data, doc))
            require(item.get("title") is None or any(title_span(page) is not None for page in doc),
                    "No unambiguous native source title was found; manually include a proven title before requesting a replacement.")
            selection = item.get("selection")
            if selection is not None:
                entries = selection["pages"]
                require({entry["page"] for entry in entries} == set(range(1, len(doc) + 1)), "Select every source page exactly once; use null for pages with no header.")
                by_page = {entry["page"]: entry["rect"] for entry in entries}
            else:
                analysis = inspect_document(item, data, doc)
                require(analysis["recognized"], "Unrecognized PDF header; analyze and provide reviewed manual selections for every page.")
                by_page = {entry["page"]: entry["rect"] for entry in analysis["suggestions"]}
            require(any(rectangle is not None for rectangle in by_page.values()), "At least one edited header page is required per document; all-null selections cannot be transformed.")
            plans = [prepare(page, by_page[page.number + 1], settings, fontset, item.get("title"), manual=selection is not None) for page in doc]
            all_plans.append(plans)
            if extended:
                extensions.append(customer.prepare(item["id"], data, doc, item, settings, fontset, header_plans=plans))
        if extended:
            require(sum(len(doc) + extension["report"]["addedPages"] for doc, extension in zip(docs, extensions)) <= MAX_PAGES,
                    "Combined final PDFs exceed 150 pages including customer details pages.")
        outputs, removed, total = [], [], 0
        for index, ((item, data), doc, plans) in enumerate(zip(files, docs, all_plans)):
            for page, plan in zip(doc, plans):
                apply(page, plan, fontset)
                if plan["masks"]:
                    if plan.get("customerInsertions"):
                        removed.append("Document %s page %d: selected shop header and explicitly reviewed customer/contact value glyphs; all other native content protected." % (item["id"], page.number + 1))
                    else:
                        removed.append("Document %s page %d: selected shop header only; native title, body and unselected content protected." % (item["id"], page.number + 1))
            if extended:
                customer.append(doc, extensions[index])
                customer.verify_values(doc, extensions[index])
            output = finalize(doc, plans, data, settings, item)
            if extended:
                with open_pdf(output) as saved:
                    customer.verify_values(saved, extensions[index])
            total += len(output)
            require(total <= MAX_OUTPUT, "Combined PDF outputs exceed 40 MiB; no output was released.")
            naming = extensions[index]["naming"] if extended else None
            outputs.append({"id": item["id"], "filename": customer.output_filename(item["filename"], naming, item["filename"][:-4][:169] + " - Whip.pdf"),
                            "base64": base64.b64encode(output).decode(), "size": len(output),
                            "sha256": digest(output), "pages": len(doc)})
        report = {"originals": originals, "removed": removed,
                  "numericVerified": True, "photosVerified": True, "protectedVerified": True}
        if extended:
            report["customerDetails"] = [extension["report"] for extension in extensions]
        return {"files": outputs, "report": report}
    finally:
        for doc in docs:
            doc.close()


def main():
    raw = sys.stdin.buffer.read(MAX_JSON + 1)
    require(len(raw) <= MAX_JSON, "Request exceeds the bounded JSON limit.")
    try:
        value = json.loads(raw)
    except Exception:
        raise Unsupported("Invalid PDF header request JSON.") from None
    require(isinstance(value, dict) and value.get("operation") in ("analyze", "transform"), "Specify analyze or transform operation.")
    result = analyze(value) if value["operation"] == "analyze" else transform(value)
    # Atomic delivery: no stdout or partial result until every verification passes.
    sys.stdout.write(json.dumps(result, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Unsupported as error:
        # Every message is a fixed, bounded explanation, never source PDF text.
        sys.stderr.write("PDF_HEADER_SWAP_ERROR: " + str(error)[:300] + "\n")
        sys.exit(2)
    except Exception:
        sys.stderr.write("PDF_HEADER_SWAP_ERROR: Native PDF processing failed; no output was released.\n")
        sys.exit(2)
