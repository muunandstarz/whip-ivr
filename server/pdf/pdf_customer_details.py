#!/usr/bin/env python3
"""Offline customer/contact extension; only reviewed original-byte-bound edits.

A label is not a broad redaction authorization. Only one isolated horizontal
Helvetica value row in a document can prove a slot. Everything uncertain goes
on one explicitly labeled supplemental page, without altering original detail.
"""
import base64
import re

import fitz
import estimate_header_swap as legacy

require = legacy.require
Unsupported = legacy.Unsupported
FIELDS = ("customerName", "insuranceCompany", "adjusterName", "customerPhone", "adjusterPhone")
LIMITS = dict(zip(FIELDS, (120, 120, 120, 40, 40)))
LABELS = {
    "customerName": ("Customer:", "Customer Name:", "Owner:"),
    "insuranceCompany": ("Insurance Company:", "Insurance:", "Insurer:"),
    "adjusterName": ("Adjuster Name:", "Adjuster:"),
    "customerPhone": ("Customer Phone:", "Customer Telephone:"),
    "adjusterPhone": ("Adjuster Phone:", "Adjuster Telephone:"),
}
DISPLAY = dict(zip(FIELDS, ("Customer Name", "Insurance Company", "Adjuster Name", "Customer Phone", "Adjuster Phone")))
HASH = re.compile(r"[a-fA-F0-9]{64}")
VIN = re.compile(r"(?:[A-HJ-NPR-Z0-9]{8}|[A-HJ-NPR-Z0-9]{17})")
# Do not mistake a parts, vehicle, note, identifier or multi-field row for identity.
UNSAFE_VALUE = re.compile(r"(?:\b(?:VIN|Odometer|Mileage|Claim|Workfile|Federal|License|Estimator|Comments?|Notes?|Qty|Quantity|Price|Rate|Amount|Hours|Description|Warranty|Vehicle|Total|Part Number)\b|\$|:)", re.I)


def api():
    # Lazy import avoids changing the legacy module's no-extension import path.
    import pdf_header_swap
    return pdf_header_swap


def keys(value, allowed, required, message):
    require(isinstance(value, dict) and set(value) <= set(allowed) and set(required) <= set(value), message)


def ascii_text(value, limit, blank=False):
    return (isinstance(value, str) and len(value) <= limit
            and re.fullmatch(r"[\x20-\x7e]*", value) is not None
            and (blank or bool(value.strip())))


def bound(value, source):
    require(value["reviewed"] is True, "Customer details and naming must be handler-reviewed.")
    sha = value["sourceSha256"]
    require(isinstance(sha, str) and HASH.fullmatch(sha), "Invalid customer details or naming source hash.")
    require(sha.lower() == legacy.digest(source), "Source hash changed; analyze and review these original PDF bytes again.")


def validate_details(value, source):
    keys(value, ("sourceSha256", "reviewed", "values"), ("sourceSha256", "reviewed", "values"), "Invalid customer details request.")
    bound(value, source)
    values = value["values"]
    keys(values, FIELDS, (), "Invalid customer details fields.")
    require(all(ascii_text(text, LIMITS[name], blank=True) for name, text in values.items()),
            "Customer names/company must be printable ASCII of at most 120 characters; phones at most 40.")
    # Blank is preserve, never a clear action. At least one real update is required.
    nonblank = {name: values[name] for name in FIELDS if name in values and values[name].strip()}
    require(bool(nonblank), "Supply at least one nonblank customer detail; blank values preserve the original.")
    return nonblank


def safe_last_name(value):
    require(ascii_text(value, 60), "Naming last name must be nonblank printable ASCII of at most 60 characters.")
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", value).strip("._-")
    require(bool(safe), "Naming last name must contain a safe filename character.")
    return safe


def validate_naming(value, source):
    keys(value, ("sourceSha256", "reviewed", "lastName", "vin"), ("sourceSha256", "reviewed", "lastName", "vin"), "Invalid PDF naming request.")
    bound(value, source)
    safe_last_name(value["lastName"])
    require(isinstance(value["vin"], str) and VIN.fullmatch(value["vin"]), "Naming VIN must be 8 or 17 uppercase legal VIN characters.")
    return {"lastName": value["lastName"], "vin8": value["vin"][-8:]}


def validate_item(item, source):
    values = validate_details(item["customerDetails"], source) if "customerDetails" in item else {}
    naming = validate_naming(item["naming"], source) if "naming" in item else None
    return values, naming


def validate_classic(value, files):
    for key in ("customerDetails", "naming"):
        if key in value:
            keys(value[key], ("estimate", "imageReport"), (), "Invalid per-document customer details or naming request.")
    for kind, _, source in files:
        item = {key: value[key][kind] for key in ("customerDetails", "naming") if kind in value.get(key, {})}
        validate_item(item, source)


def output_filename(source_name, naming, default):
    if naming is None:
        return default
    prefix = safe_last_name(naming["lastName"]) + "_" + naming["vin8"] + " - "
    suffix = " - Whip.pdf"
    available = 180 - len(prefix) - len(suffix)
    require(available >= 1, "Naming exceeds the bounded output filename length.")
    return prefix + source_name[:-4][:available] + suffix


def raw_spans(page):
    return [(line, span) for block in page.get_text("rawdict")["blocks"]
            for line in block.get("lines", []) for span in line["spans"]]


def span_text(span):
    return "".join(char["c"] for char in span["chars"])


def visible_native_span(page, span):
    if span["font"] != "Helvetica" or span["color"] != 0 or not 8 <= span["size"] <= 14:
        return False
    if not hasattr(page, "get_texttrace"):
        return False
    traces = page.get_texttrace()
    for char in span["chars"]:
        matches = [(trace, glyph) for trace in traces for glyph in trace["chars"]
                   if glyph[0] == ord(char["c"])
                   and all(abs(a - b) < .01 for a, b in zip(glyph[2], char["origin"]))]
        if len(matches) != 1:
            return False
        trace, _ = matches[0]
        if (trace.get("type") != 0 or trace.get("opacity") != 1
                or trace.get("font") != "Helvetica" or trace.get("color") != (0.0, 0.0, 0.0)
                or trace.get("dir") != (1.0, 0.0) or trace.get("wmode") != 0):
            return False
    return True


def occurrences(doc, name):
    """Count every native label, including unsafe/duplicate/combined rows.

    A malformed candidate still contributes to ambiguity. No filename, client
    proof, inferred unlabeled phone, or global search/replace participates.
    """
    result = []
    labels = LABELS[name]
    for page in doc:
        for line, span in raw_spans(page):
            text = span_text(span)
            for label in labels:
                for _ in range(text.count(label)):
                    result.append((page.number, line, span, label))
    return result


def candidate(doc, name):
    found = occurrences(doc, name)
    if len(found) != 1:
        return None
    number, line, span, label = found[0]
    page = doc[number]
    if tuple(line["dir"]) != (1.0, 0.0) or line.get("wmode", 0) != 0:
        return None
    text = span_text(span)
    if not text.startswith(label) or text != label and not text[len(label):].startswith(" "):
        return None
    if text == label:
        # Exactly one separate value span on the baseline. Other columns are
        # obstacles, never implicitly part of the authorized value.
        nearby = [(other_line, other) for other_line, other in raw_spans(page)
                  if abs(other["origin"][1] - span["origin"][1]) < .1
                  and other["bbox"][0] >= span["bbox"][2] + .3]
        if len(nearby) != 1:
            return None
        nearby.sort(key=lambda entry: entry[1]["bbox"][0])
        value_line, value_span = nearby[0]
        if tuple(value_line["dir"]) != (1.0, 0.0) or value_line.get("wmode", 0) != 0:
            return None
        # A lone split value must begin within a bounded label/value gap.
        if value_span["bbox"][0] - span["bbox"][2] > 72:
            return None
        chars = value_span["chars"]
    else:
        value_span = span
        chars = span["chars"][len(label):]
    row = [other for _, other in raw_spans(page) if abs(other["origin"][1] - span["origin"][1]) < .1]
    if any(other != span and other != value_span for other in row):
        return None
    while chars and chars[0]["c"] == " ":
        chars = chars[1:]
    while chars and chars[-1]["c"] == " ":
        chars = chars[:-1]
    value = "".join(char["c"] for char in chars)
    if not chars or not ascii_text(value, LIMITS[name]) or UNSAFE_VALUE.search(value):
        return None
    if re.search(r"(?<![A-Za-z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Za-z0-9])", value):
        return None
    if (any(abs(char["origin"][1] - chars[0]["origin"][1]) > .01 for char in chars)
            or any(right["origin"][0] <= left["origin"][0] for left, right in zip(chars, chars[1:]))):
        return None
    # This intentionally small first profile supports native regular Helvetica.
    # Unknown fonts, colors, tiny/large glyphs and body/parts zones are fallback.
    if not visible_native_span(page, span) or not visible_native_span(page, value_span):
        return None
    if not (20 <= span["bbox"][0] < page.rect.width * .75
            and page.rect.height * .10 <= span["origin"][1] <= page.rect.height * .40):
        return None
    area = fitz.Rect(chars[0]["bbox"])
    for char in chars[1:]:
        area |= fitz.Rect(char["bbox"])
    # No horizontal padding: adjacent label-separator whitespace is protected,
    # including when a label and its single value occupy one native span.
    area = fitz.Rect(area.x0, area.y0 - .05, area.x1, area.y1 + .05)
    if not api().inside(area, page.rect):
        return None
    # Prove the mask contains only the exact value glyphs, never a label, body
    # glyph, figure, photograph, soft mask, or vector stroke (even contained).
    for _, other in raw_spans(page):
        for char in other["chars"]:
            box = fitz.Rect(char["bbox"])
            if box.intersects(area):
                if not api().inside(box, area) or not any(char == authorized for authorized in chars):
                    return None
    if any(fitz.Rect(image["bbox"]).intersects(area) for image in page.get_image_info()):
        return None
    if any(api().drawing_box(drawing).intersects(area) for drawing in page.get_drawings()):
        return None
    return {"page": number + 1, "label": label, "sourceValue": value,
            "mask": area, "x": chars[0]["origin"][0], "y": chars[0]["origin"][1],
            "size": value_span["size"], "font": value_span["font"]}


def analyze_fields(doc):
    result = {}
    for name in FIELDS:
        slot = candidate(doc, name)
        if slot:
            result[name] = slot["sourceValue"]
    return result


def native_text(page, value, x, y, size, fontname="helv", fontfile=None):
    if fontfile:
        page.insert_font(fontname=fontname, fontfile=fontfile)
    page.insert_text((x, y), value, fontsize=size, fontname=fontname, color=(0, 0, 0))


def fit_slot(slot, value):
    if slot is None:
        return None
    # Probe real native glyphs using the same runtime; width estimates alone do
    # not prove complete printable ASCII (including punctuation and whitespace).
    with fitz.open() as probe:
        page = probe.new_page(width=1440, height=1440)
        native_text(page, value, slot["x"], slot["y"], slot["size"])
        chars = [char for _, span in raw_spans(page) for char in span["chars"]]
        if "".join(char["c"] for char in chars) != value:
            return None
        if not chars or not all(api().inside(char["bbox"], slot["mask"]) for char in chars):
            return None
    return {**slot, "value": value}


def equivalent(original, transformed, shift):
    if original is None or transformed is None:
        return False
    return (all(original[key] == transformed[key] for key in ("page", "label", "sourceValue", "size", "font"))
            and abs(original["x"] + shift - transformed["x"]) < .025
            and abs(original["y"] - transformed["y"]) < .025
            and all(abs(a + (shift if i in (0, 2) else 0) - b) < .025
                    for i, (a, b) in enumerate(zip(original["mask"], transformed["mask"]))))


def detail_page(id_, sha, values, settings, fontset):
    """Build and verify all supplemental insertions in a disposable preflight PDF."""
    helper = api()
    with fitz.open() as template:
        page = template.new_page(width=612, height=792)
        y = 36.0
        rows = []
        def add(text, size=10, bold=False, gap=3, preserve=False):
            nonlocal y
            path, font = fontset[bold]
            if preserve:
                lines, remaining = [], text
                while remaining:
                    count = 0
                    while count < len(remaining) and font.text_length(remaining[:count + 1], fontsize=size) <= 540:
                        count += 1
                    require(count > 0, "Customer details page text does not fit safely.")
                    lines.append(remaining[:count])
                    remaining = remaining[count:]
            else:
                lines = helper.wrap(text, font, size, 540)
            require(lines is not None, "Customer details page text does not fit safely.")
            for line in lines:
                baseline = y + font.ascender * size
                box = fitz.Rect(36, y, 36 + font.text_length(line, fontsize=size), baseline - font.descender * size)
                require(helper.inside(box, (36, 36, 576, 744)) and not any(box.intersects(old) for old in rows),
                        "Customer details page text would overlap or clip.")
                native_text(page, line, 36, baseline, size, "CustomerDetailsBold" if bold else "CustomerDetailsRegular", path)
                native = "".join(span_text(span) for _, span in raw_spans(page) if abs(span["origin"][1] - baseline) < .01)
                require(native == line, "Complete customer details page text could not be verified.")
                rows.append(box)
                y = box.y1 + gap
            return lines
        for text in (settings["companyName"], *settings["addressLines"], "Phone: " + settings["phone"], settings["supplementLine"]):
            add(text, 12 if text == settings["companyName"] else 9, text == settings["companyName"])
        y += 12
        add("Customer & Insurance Details", 16, True, 8)
        add("Handler-reviewed updates apply to this Whip copy. Original source detail remains shown where it could not safely be replaced.", 10, False, 5)
        y += 5
        add("Source document: " + id_, 9)
        add("Source SHA-256: " + sha, 8)
        y += 12
        expected_values = []
        for name in FIELDS:
            if name not in values:
                continue
            add(DISPLAY[name] + ":", 11, True)
            lines = add(values[name], 11, False, 5, preserve=True)
            require("".join(lines) == values[name], "Incomplete customer details page value.")
            expected_values.append((name, values[name], lines))
            y += 9
        # A small native separator is part of the complete appended snapshot.
        page.draw_line((36, 24), (576, 24), color=(0, 0, 0), width=.5)
        snapshot = helper.masks_snapshot(page, [])
        require(all(helper.inside(char[1:5], page.rect) for char in snapshot[0]), "Customer details page glyph would clip.")
        plan = {"masks": [], "text": [], "protected": snapshot, "geometry": helper.geometry(page), "values": expected_values}
        data = template.tobytes(garbage=4, deflate=False, no_new_id=True)
        with helper.open_pdf(data) as saved:
            require(len(saved) == 1 and helper.geometry(saved[0]) == plan["geometry"], "Customer details page geometry changed.")
            helper.verify_snapshot(saved[0], snapshot, [])
        return data, plan


def prepare(id_, source, doc, item, settings, fontset, header_plans=None, original=None, shift=0):
    helper = api()
    values, naming = validate_item(item, source)
    entries, insertions, unresolved = [], [], {}
    for name in FIELDS:
        if name not in values:
            continue
        slot = candidate(doc, name)
        if original is not None and not equivalent(candidate(original, name), slot, shift):
            slot = None
        fitted = fit_slot(slot, values[name])
        if fitted and header_plans is not None:
            header = header_plans[fitted["page"] - 1]
            if any(fitted["mask"].intersects(mask) for mask in header["masks"]):
                fitted = None
            elif any(fitted["mask"].intersects(row[6]) for row in header["text"]):
                fitted = None
        if fitted and any(fitted["page"] == other["page"] and fitted["mask"].intersects(other["mask"]) for other in insertions):
            fitted = None
        if fitted:
            insertions.append({**fitted, "name": name})
            entries.append({"name": name, "value": values[name], "placement": "existing", "page": fitted["page"]})
        else:
            unresolved[name] = values[name]
            entries.append({"name": name, "value": values[name], "placement": "details-page", "page": len(doc) + 1})
    plans = header_plans if header_plans is not None else [
        {"masks": [], "text": [], "protected": helper.masks_snapshot(page, []), "geometry": helper.geometry(page)} for page in doc]
    for number, plan in enumerate(plans, 1):
        fields = [insertion for insertion in insertions if insertion["page"] == number]
        if fields:
            plan["masks"] = [*plan["masks"], *(field["mask"] for field in fields)]
            # Combined source snapshot exempts ONLY the exact authorized value
            # glyph masks plus the pre-existing reviewed company header masks.
            plan["protected"] = helper.masks_snapshot(doc[number - 1], plan["masks"])
        plan["customerInsertions"] = fields
    supplement = detail_page(id_, legacy.digest(source), unresolved, settings, fontset) if unresolved else None
    report = {"id": id_, "sourceSha256": legacy.digest(source), "addedPages": int(bool(supplement)), "fields": entries}
    if naming is not None:
        report["naming"] = naming
    return {"plans": plans, "supplement": supplement, "report": report, "naming": naming, "insertions": insertions}


def insert_existing(page, plan):
    for insertion in plan.get("customerInsertions", []):
        native_text(page, insertion["value"], insertion["x"], insertion["y"], insertion["size"])


def append(doc, extension):
    if extension["supplement"] is not None:
        data, plan = extension["supplement"]
        with fitz.open(stream=data, filetype="pdf") as template:
            doc.insert_pdf(template)
        extension["plans"].append(plan)
        api().verify_snapshot(doc[-1], plan["protected"], [])
        require(api().geometry(doc[-1]) == plan["geometry"], "Appended customer details page geometry changed.")


def verify_values(doc, extension):
    for insertion in extension["insertions"]:
        page = doc[insertion["page"] - 1]
        chars = [char for _, span in raw_spans(page) for char in span["chars"]
                 if fitz.Rect(char["bbox"]).intersects(insertion["mask"])]
        chars.sort(key=lambda char: char["origin"][0])
        require("".join(char["c"] for char in chars) == insertion["value"], "Complete reviewed customer detail was not verified; no output was released.")
    if extension["supplement"] is not None:
        # Complete glyph/space/style snapshot is stronger than substring search.
        api().verify_snapshot(doc[-1], extension["supplement"][1]["protected"], [])


def seed_payload(payload, item):
    return {**payload, **{key: item[key] for key in ("customerDetails", "naming") if key in item}}


def classic_transform(value, files, settings, base_transform):
    """Legacy output first, then source-and-static-proofed atomic extension.

    Neither original customer PDF is changed. Both original PDFs are strictly
    opened before the legacy pass; both static transformed PDFs and every new
    insertion/page are preflighted before any customer modification.
    """
    helper = api()
    originals, transformed = [], []
    try:
        for _, _, source in files:
            originals.append(helper.open_pdf(source))
        base = base_transform({key: field for key, field in value.items() if key not in ("customerDetails", "naming")})
        items, extensions = [], []
        fontset = legacy.fonts()
        for (kind, _, source), original, output in zip(files, originals, base["files"]):
            doc = helper.open_pdf(base64.b64decode(output["base64"]))
            transformed.append(doc)
            item = {key: value[key][kind] for key in ("customerDetails", "naming") if kind in value.get(key, {})}
            items.append(item)
            extensions.append(prepare(kind, source, doc, item, settings, fontset,
                                      original=original, shift=6.75 if kind == "estimate" else 3.5))
        require(sum(len(doc) + extension["report"]["addedPages"] for doc, extension in zip(transformed, extensions)) <= helper.MAX_PAGES,
                "Combined final PDFs exceed 150 pages including customer details pages.")
        total = 0
        for (kind, name, source), output, doc, item, extension in zip(files, base["files"], transformed, items, extensions):
            if item:
                for page, plan in zip(doc, extension["plans"]):
                    helper.apply(page, plan, fontset)
                append(doc, extension)
                verify_values(doc, extension)
                output_data = helper.finalize(doc, extension["plans"], source, settings, {**item, "classicSource": output["sha256"]})
                with helper.open_pdf(output_data) as saved:
                    verify_values(saved, extension)
                output.update(base64=base64.b64encode(output_data).decode(), size=len(output_data),
                              sha256=legacy.digest(output_data), pages=len(doc),
                              filename=output_filename(name, extension["naming"], output["filename"]))
            total += output["size"]
            require(total <= helper.MAX_OUTPUT, "Combined PDF outputs exceed 40 MiB; no output was released.")
        base["report"]["customerDetails"] = [extension["report"] for extension in extensions]
        base["report"]["protectedVerified"] = True
        return base
    finally:
        for doc in originals + transformed:
            doc.close()
