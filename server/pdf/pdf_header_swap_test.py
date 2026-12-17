#!/usr/bin/env python3
"""Synthetic-only flexible PDF tests; never reads customer PDFs or external state."""
import base64
import copy
import json
import os
import re
import subprocess
import sys
import unittest
from unittest import mock

import fitz
import estimate_header_swap_test as legacy_fixtures
import pdf_header_swap as swap

DB_KEYS = ("DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL")


def pack(doc, id_="parts", filename="PartsList.pdf"):
    return {"id": id_, "filename": filename, "base64": base64.b64encode(doc.tobytes(no_new_id=True)).decode()}


def fixture(pages=2, width=612, height=792, title="PartsList"):
    legacy_fixtures.swap.native_runtime()
    doc = fitz.open()
    for i in range(pages):
        p = doc.new_page(width=width, height=height)
        legacy_fixtures.text(p, 238, 20.64, "Total Recon- Example", 12)
        legacy_fixtures.text(p, 446, 16.68, "Workfile ID:")
        legacy_fixtures.text(p, 538, 16.68, "testabcd")
        legacy_fixtures.text(p, 449, 27.36, "Federal ID:")
        legacy_fixtures.text(p, 530, 27.36, "22-3334444")
        legacy_fixtures.text(p, 198, 37.44, "100 Test Road, Example, MD 20000", 9.9)
        legacy_fixtures.text(p, 246, 50.76, "Phone: (301) 762-2195", 9.9)
        legacy_fixtures.text(p, 277, 77.04, title, 9.9)
        legacy_fixtures.text(p, 23, 103.32, "RO Number: 654321", 9.9)
        legacy_fixtures.text(p, 24, 160, "Claim: SYN-1234 Body part Qty 1 Price 123.45")
        legacy_fixtures.text(p, 24, 300, "Insurance Total $: 123.45 Customer Total $: 42.00")
        legacy_fixtures.text(p, 24, 350, "guarantees the repairs WARRANTY KEEP 77.77")
        legacy_fixtures.picture(p, fitz.Rect(24, 400, 170, 510), 80 + i)
        # Alpha / soft mask independently protected.
        pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 12, 12), True)
        pix.clear_with(100)
        p.insert_image((200, 400, 240, 440), stream=pix.tobytes("png"))
        p.draw_rect((24, 550, 300, 575), color=(.1, .2, .3), width=1)
        p.draw_line((24, 590), (570, 590), color=(0, 0, 0), width=.5)
    result = {"documents": [pack(doc)]}
    doc.close()
    return result


def bounded_text(page, value, box, size=9.9411):
    """Ordinary synthetic glyphs scaled to a supplied envelope, no source PDF."""
    font = fitz.Font("helv")
    height = box[3] - box[1]
    sx = (box[2] - box[0]) / font.text_length(value, fontsize=size)
    sy = (height / size) ** 2 / sx
    baseline = box[1] + height * font.ascender / (font.ascender - font.descender)
    page.insert_text((box[0], baseline), value, fontsize=size, fontname="helv")
    xref = page.get_contents()[-1]
    stream = page.parent.xref_stream(xref)
    stream = re.sub(rb"1 0 0 1 ([\d.]+) ([\d.]+) Tm",
                    lambda m: ("%.9f 0 0 %.9f " % (sx, sy)).encode()
                    + m[1] + b" " + m[2] + b" Tm", stream)
    page.parent.update_stream(xref, stream)


def shifted_parts_fixture(repeated=1, continuation=False,
                          address="627 Example Lane, Rockville, MD 20850", title="PartsList",
                          certification="Tesla Certified Collision Repair"):
    """Provided pure geometry only; all body, contact and ID values are synthetic."""
    swap.legacy.native_runtime()
    doc = fitz.open()
    for i in range(repeated + int(continuation)):
        page = doc.new_page(width=612, height=792)
        if i < repeated:
            for value, box, size in (
                    ("Total Recon Auto", (238.44, 23.06, 341.48, 37.51), 14.45),
                    (certification, (204.48, 41.90, 372.94, 53.89), 9.9411),
                    (address, (196.20, 55.22, 380.20, 67.21), 9.9411),
                    ("Phone: (301) 555-0101", (238.56, 68.54, 340.70, 80.53), 9.9411),
                    ("FAX: (301) 555-0102", (243.84, 81.86, 335.69, 93.85), 9.9411),
                    (title, (267.36, 100.94, 314.38, 112.93), 9.9411)):
                bounded_text(page, value, box, size)
            for label, x, y, bottom, value in (
                    ("Workfile ID:", 433.92, 23.06, 32.73, "testabcd"),
                    ("Federal ID:", 436.92, 33.74, 43.41, "22-3334444"),
                    ("License Number:", 416.76, 44.42, 54.09, "20-TEST-42")):
                bounded_text(page, label, (x, y, 500, bottom), 8.0248)
                bounded_text(page, value, (505, y, 558, bottom), 8.0248)
        else:
            legacy_fixtures.text(page, 277, 17.1, title, 9.9)
        legacy_fixtures.text(page, 23, 133 if i < repeated else 43.4, "RO Number: 654321", 9.9)
        legacy_fixtures.text(page, 24, 160, "Customer: Synthetic Person Claim: SYN-1234")
        legacy_fixtures.text(page, 24, 200, "1 E01 Repair TEST PANEL 1 123.45")
        legacy_fixtures.text(page, 24, 300, "Insurance Total $: 123.45 Customer Total $: 42.00")
        legacy_fixtures.text(page, 24, 350, "guarantees the repairs WARRANTY KEEP 77.77")
        legacy_fixtures.picture(page, fitz.Rect(24, 400, 170, 510), 80 + i)
        page.draw_line((24, 590), (570, 590), color=(0, 0, 0), width=.5)
    result = {"documents": [pack(doc, filename="Native-Synthetic.pdf")]}
    doc.close()
    return result


def modify(value, fn, index=0):
    value = copy.deepcopy(value)
    item = value["documents"][index]
    with fitz.open(stream=base64.b64decode(item["base64"]), filetype="pdf") as doc:
        fn(doc)
        item["base64"] = base64.b64encode(doc.tobytes(no_new_id=True)).decode()
    item.pop("selection", None)
    return value


def manual(value, rect=None):
    value = copy.deepcopy(value)
    for item in value["documents"]:
        data = base64.b64decode(item["base64"])
        with fitz.open(stream=data, filetype="pdf") as doc:
            item["selection"] = {"sourceSha256": swap.digest(data), "reviewed": True,
                                 "pages": [{"page": i + 1, "rect": rect} for i in range(len(doc))]}
    return value


def unknown_fixture():
    value = fixture(width=595, height=842, title="Unfamiliar Owner Review")
    return manual(value, {"x": 0, "y": 0, "width": .72, "height": .07})


def stretched_photo(page, box):
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 60, 30), False)
    pix.clear_with(70)
    page.insert_image(box, stream=pix.tobytes("png"), keep_proportion=False)


class FlexibleHeaderTest(unittest.TestCase):
    def assert_preserved(self, source, result):
        for item, file in zip(source["documents"], result["files"]):
            with fitz.open(stream=base64.b64decode(item["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(file["base64"]), filetype="pdf") as after:
                selections = item.get("selection", {}).get("pages") or swap.analyze({"documents": [item]})["documents"][0]["suggestions"]
                for a, b, entry in zip(before, after, selections):
                    masks = [swap.absolute(a, entry["rect"])] if entry["rect"] else []
                    expected = swap.masks_snapshot(a, masks)
                    swap.verify_snapshot(b, expected, masks)
                    self.assertEqual(swap.geometry(a), swap.geometry(b))
                    for protected in ("RO Number: 654321", "SYN-1234", "123.45", "42.00", "77.77", "guarantees the repairs", "22-3334444", "testabcd"):
                        self.assertIn(protected, b.get_text())
            self.assertEqual(swap.digest(base64.b64decode(file["base64"])), file["sha256"])
            self.assertEqual(file["pages"], result["report"]["originals"][0]["pages"])

    def test_single_and_multiple_parts_auto_receipts_exact_invariants(self):
        for pages in (1, 3):
            value = fixture(pages)
            original = copy.deepcopy(value)
            analysis = swap.analyze(value)["documents"][0]
            self.assertTrue(analysis["recognized"])
            self.assertEqual(analysis["detectedTitle"], "PartsList")
            self.assertEqual(len(analysis["suggestions"]), pages)
            for entry in analysis["suggestions"]:
                self.assertLessEqual(entry["rect"]["x"] + entry["rect"]["width"], 420 / 612)
            result = swap.transform(value)
            self.assertEqual(value, original)
            self.assertEqual(result["report"]["originals"][0], {key: analysis[key] for key in ("id", "filename", "sha256", "size", "pages")})
            self.assert_preserved(value, result)
            for file in result["files"]:
                with fitz.open(stream=base64.b64decode(file["base64"]), filetype="pdf") as doc:
                    for page in doc:
                        self.assertEqual(page.get_text().count("PartsList"), 1)
                        self.assertIn("Whip Claims Management", page.get_text())
                        self.assertNotIn("Total Recon- Example", page.get_text())
                        inserted = [s for s in swap.legacy.spans(page) if s["font"].startswith("DejaVu")]
                        self.assertTrue(inserted and all(s["size"] >= 8 for s in inserted))

    def test_known_legacy_shop_only_preserves_all_pages_ids_billing_warranty(self):
        for make in (legacy_fixtures.fixture, legacy_fixtures.compact_fixture):
            value = {"documents": [{"id": kind, **item} for kind, item in make().items()]}
            analysis = swap.analyze(value)
            self.assertTrue(all(item["recognized"] for item in analysis["documents"]))
            result = swap.transform(value)
            self.assertEqual([f["pages"] for f in result["files"]], [item["pages"] for item in analysis["documents"]])
            for item, file, analyzed in zip(value["documents"], result["files"], analysis["documents"]):
                with fitz.open(stream=base64.b64decode(item["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(file["base64"]), filetype="pdf") as after:
                    for a, b, selection in zip(before, after, analyzed["suggestions"]):
                        masks = [swap.absolute(a, selection["rect"])] if selection["rect"] else []
                        swap.verify_snapshot(b, swap.masks_snapshot(a, masks), masks)
                        self.assertEqual(swap.geometry(a), swap.geometry(b))
                        self.assertEqual(b.get_text().count(analyzed["detectedTitle"]), 1)
                    text = "\n".join(p.get_text() for p in after)
                    self.assertIn("RO Number:", text)
                    if item["id"] == "estimate":
                        self.assertIn("Insurance Total $:", text)
                        self.assertIn("Customer Total $:", text)
                        self.assertIn("guarantees the repairs", text)
                        self.assertIn("Federal ID:", text)
                        self.assertIn("Workfile ID:", text)

    def test_shifted_parts_auto_and_manual_same_source_protect_every_native_item(self):
        rect = {"x": 190 / 612, "y": 20 / 792, "width": 215 / 612, "height": 78 / 792}
        value = shifted_parts_fixture(repeated=2)
        reviewed = manual(value, rect)
        self.assertEqual(value["documents"][0]["base64"], reviewed["documents"][0]["base64"])
        analysis = swap.analyze(value)["documents"][0]
        self.assertTrue(analysis["recognized"])
        self.assertEqual(analysis["detectedTitle"], "PartsList")
        self.assertEqual(analysis["suggestions"], [{"page": 1, "rect": rect}, {"page": 2, "rect": rect}])
        for source in (value, reviewed):
            result = swap.transform(source)
            self.assertTrue(result["report"]["protectedVerified"])
            self.assertEqual(result, swap.transform(copy.deepcopy(source)))
            self.assert_preserved(source, result)
            with fitz.open(stream=base64.b64decode(source["documents"][0]["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as after:
                for a, b in zip(before, after):
                    self.assertEqual(a.search_for("PartsList"), b.search_for("PartsList"))
                    self.assertEqual(b.get_text().count("PartsList"), 1)
                    self.assertIn("Whip Claims Management", b.get_text())
                    for protected in ("Workfile ID:", "Federal ID:", "License Number:", "20-TEST-42", "Customer: Synthetic Person", "TEST PANEL 1 123.45"):
                        self.assertIn(protected, b.get_text())
                    for removed in ("Total Recon Auto", "Tesla Certified Collision Repair", "627 Example Lane", "555-0101", "555-0102"):
                        self.assertNotIn(removed, b.get_text())

    def test_shifted_parts_uppercase_certification_and_spaced_title(self):
        value = shifted_parts_fixture(title="Parts List", certification="TESLA CERTIFIED COLLISION REPAIR")
        analysis = swap.analyze(value)["documents"][0]
        self.assertTrue(analysis["recognized"])
        self.assertEqual(analysis["detectedTitle"], "Parts List")
        result = swap.transform(value)
        self.assert_preserved(value, result)
        self.assertEqual(result, swap.transform(value))
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertIn("Parts List", doc[0].get_text())
            self.assertNotIn("TESLA CERTIFIED COLLISION REPAIR", doc[0].get_text())

    def test_shifted_parts_spaced_and_compact_title_aliases_preserved(self):
        rect = {"x": 190 / 612, "y": 20 / 792, "width": 215 / 612, "height": 78 / 792}
        for title in ("PartsList", "Parts List", "partslist"):
            value = shifted_parts_fixture(continuation=True, title=title)
            analysis = swap.analyze(value)["documents"][0]
            self.assertTrue(analysis["recognized"])
            self.assertEqual(analysis["detectedTitle"], title)
            for source in (value, manual(value, rect)):
                result = swap.transform(source)
                self.assertTrue(result["report"]["protectedVerified"])
                with fitz.open(stream=base64.b64decode(source["documents"][0]["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as after:
                    for a, b in zip(before, after):
                        self.assertEqual(a.search_for(title), b.search_for(title))
                        self.assertEqual(b.get_text().count(title), 1)

    def test_shifted_parts_continuations_and_address_variants(self):
        for address in ("7 Test Road, Example, MD 20000", "12345 Long Synthetic Example Lane, Example, MD 20000"):
            value = shifted_parts_fixture(continuation=True, address=address)
            analysis = swap.analyze(value)["documents"][0]
            self.assertTrue(analysis["recognized"])
            self.assertIsNone(analysis["suggestions"][1]["rect"])
            result = swap.transform(value)
            with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
                self.assertNotIn("Whip Claims Management", doc[1].get_text())
                self.assertIn("TEST PANEL 1 123.45", doc[1].get_text())

    def test_shifted_parts_duplicates_unknown_text_and_out_of_bounds_require_manual(self):
        base = shifted_parts_fixture()
        cases = []
        for target in ("Total Recon Auto", "Tesla Certified Collision Repair", "PartsList", "627 Example Lane, Rockville, MD 20850", "Phone: (301) 555-0101", "FAX: (301) 555-0102", "Workfile ID:", "Federal ID:", "License Number:"):
            cases.append(modify(base, lambda d, t=target: legacy_fixtures.text(d[0], 24, 230, t)))
        cases.append(modify(base, lambda d: legacy_fixtures.text(d[0], 200, 97, "Unknown native span")))
        for target, box in (("Total Recon Auto", (238.44, 39, 341.48, 53.45)),
                            ("PartsList", (267.36, 115, 314.38, 126.99)),
                            ("FAX: (301) 555-0102", (243.84, 94, 335.69, 105.99)),
                            ("testabcd", (560, 23.06, 600, 32.73))):
            def shift(doc, target=target, box=box):
                legacy_fixtures.remove_text(doc, 0, target, fill=None)
                bounded_text(doc[0], target, box)
            cases.append(modify(base, shift))
        for value in cases:
            with self.subTest(case=cases.index(value)):
                self.assertFalse(swap.analyze(value)["documents"][0]["recognized"])
                with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
                    with self.assertRaisesRegex(swap.Unsupported, "reviewed manual"):
                        swap.transform(value)

    def test_shifted_parts_unknown_artwork_and_partial_masks_fail_closed(self):
        base = shifted_parts_fixture()
        for change in (lambda d: stretched_photo(d[0], (200, 20, 220, 30)),
                       lambda d: stretched_photo(d[0], (180, 20, 210, 30)),
                       lambda d: d[0].draw_rect((200, 20, 220, 30), width=1),
                       lambda d: d[0].draw_line((180, 25), (210, 25), width=1)):
            self.assertFalse(swap.analyze(modify(base, change))["documents"][0]["recognized"])
        value = manual(base, {"x": 240 / 612, "y": 20 / 792, "width": 165 / 612, "height": 78 / 792})
        with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
            with self.assertRaisesRegex(swap.Unsupported, "glyph"):
                swap.transform(value)

    def test_unknown_title_and_filename_are_not_recognition(self):
        for value in (unknown_fixture(), modify(fixture(), lambda d: legacy_fixtures.remove_text(d, 0, "Total Recon- Example"))):
            for item in value["documents"]:
                item.pop("selection", None)
            a = swap.analyze(value)["documents"][0]
            self.assertFalse(a["recognized"])
            self.assertTrue(all(s["rect"] is None for s in a["suggestions"]))
            with self.assertRaisesRegex(swap.Unsupported, "reviewed manual"):
                swap.transform(value)

    def test_a4_unfamiliar_manual_and_mixed_page_sizes(self):
        value = unknown_fixture()
        result = swap.transform(value)
        self.assert_preserved(value, result)
        value = modify(fixture(1), lambda d: d.new_page(width=595, height=842))
        # The appended native A4 page explicitly has no header.
        value = modify(value, lambda d: legacy_fixtures.text(d[1], 24, 200, "Native body 999.99"))
        value = manual(value, {"x": 0, "y": 0, "width": .68, "height": .07})
        value["documents"][0]["selection"]["pages"][1]["rect"] = None
        result = swap.transform(value)
        self.assertEqual(result["files"][0]["pages"], 2)
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertEqual(doc[1].rect, fitz.Rect(0, 0, 595, 842))
            self.assertEqual(doc[1].get_text(), "Native body 999.99\n")

    def test_default_title_preserved_even_inside_manual_mask(self):
        value = manual(fixture(1), {"x": 0, "y": 0, "width": .685, "height": .115})
        result = swap.transform(value)
        with fitz.open(stream=base64.b64decode(value["documents"][0]["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as after:
            self.assertEqual(after[0].get_text().count("PartsList"), 1)
            self.assertEqual(before[0].search_for("PartsList"), after[0].search_for("PartsList"))

    def test_native_title_aliases_preserved_inside_reviewed_mask(self):
        for title in ("Estimate", "Estimate of Record", "FinalBill", "Parts List", "PartsList", "Supplement1", "Supplement 2", "SUPPLEMENT3", "supplement 12"):
            value = manual(fixture(1, title=title), {"x": 0, "y": 0, "width": .685, "height": .115})
            analysis = swap.analyze(value)["documents"][0]
            self.assertEqual(analysis["detectedTitle"], title)
            result = swap.transform(value)
            with fitz.open(stream=base64.b64decode(value["documents"][0]["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as after:
                self.assertEqual(after[0].get_text().count(title), 1)
                self.assertEqual(before[0].search_for(title), after[0].search_for(title))

    def test_override_only_actual_titled_pages_no_title_continuation(self):
        value = modify(fixture(2), lambda d: legacy_fixtures.remove_text(d, 1, "PartsList"))
        value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .115})
        value["documents"][0]["title"] = "Owner Review #4"
        result = swap.transform(value)
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertEqual(doc[0].get_text().count("Owner Review #4"), 1)
            self.assertNotIn("Owner Review #4", doc[1].get_text())
            self.assertNotIn("PartsList", doc[1].get_text())
        value["documents"][0]["selection"]["pages"][1]["rect"] = None
        result = swap.transform(value)
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertNotIn("Whip Claims Management", doc[1].get_text())
            self.assertNotIn("Owner Review #4", doc[1].get_text())
        no_title = modify(fixture(1), lambda d: legacy_fixtures.remove_text(d, 0, "PartsList"))
        no_title = manual(no_title, {"x": 0, "y": 0, "width": .685, "height": .115})
        no_title["documents"][0]["title"] = "Owner Review #4"
        with self.assertRaisesRegex(swap.Unsupported, "No unambiguous native source title"):
            swap.transform(no_title)

    def test_title_override_requires_selected_whole_native_title(self):
        value = fixture(1)
        value["documents"][0]["title"] = "Custom Review #4"
        with self.assertRaisesRegex(swap.Unsupported, "include the entire existing title"):
            swap.transform(value)
        value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .115})
        result = swap.transform(value)
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertEqual(doc[0].get_text().count("Custom Review #4"), 1)
            self.assertNotIn("PartsList", doc[0].get_text())
        value = manual(fixture(2), {"x": 0, "y": 0, "width": .685, "height": .115})
        value["documents"][0]["selection"]["pages"][1]["rect"] = None
        value["documents"][0]["title"] = "Custom Review"
        with self.assertRaisesRegex(swap.Unsupported, "every titled page"):
            swap.transform(value)

    def test_exact_repeatable_hashes_fresh_process_and_retransform(self):
        value = fixture(1)
        first = swap.transform(value)
        self.assertEqual(first, swap.transform(copy.deepcopy(value)))
        env = {"PATH": os.environ.get("PATH", ""), **{key: "" for key in DB_KEYS}}
        request = json.dumps({"operation": "transform", **value})
        run = subprocess.run([sys.executable, swap.__file__], input=request, capture_output=True, text=True, env=env, timeout=20)
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(first, json.loads(run.stdout))
        item = first["files"][0]
        new = manual({"documents": [{key: item[key] for key in ("id", "filename", "base64")}]}, {"x": 0, "y": 0, "width": .685, "height": .08})
        again = swap.transform(new)
        self.assertEqual(again, swap.transform(new))
        with fitz.open(stream=base64.b64decode(again["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertEqual(doc[0].get_text().count("Whip Claims Management"), 1)
            self.assertEqual(doc[0].get_text().count("PartsList"), 1)

    def test_null_header_page_and_all_null_rejected_per_document(self):
        value = manual(fixture(2), {"x": 0, "y": 0, "width": .685, "height": .07})
        value["documents"][0]["selection"]["pages"][1]["rect"] = None
        result = swap.transform(value)
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as doc:
            self.assertIn("Total Recon- Example", doc[1].get_text())
        with self.assertRaisesRegex(swap.Unsupported, "At least one edited"):
            swap.transform(manual(fixture(), None))

    def test_bad_hash_review_pages_and_rectangles_fail_before_redaction(self):
        cases = []
        base = manual(fixture(2), {"x": 0, "y": 0, "width": .685, "height": .07})
        for change in (lambda s: s.update(sourceSha256="0" * 64), lambda s: s.update(reviewed=False),
                       lambda s: s["pages"].pop(), lambda s: s["pages"][1].update(page=1),
                       lambda s: s["pages"][1].update(page=3), lambda s: s["pages"][0]["rect"].update(y=.3),
                       lambda s: s["pages"][0]["rect"].update(width=float("nan")), lambda s: s["pages"][0]["rect"].update(width=0)):
            value = copy.deepcopy(base); change(value["documents"][0]["selection"]); cases.append(value)
        for value in cases:
            with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
                with self.assertRaises(swap.Unsupported):
                    swap.transform(value)

    def test_partial_glyph_photograph_scan_vector_fail_before_edits(self):
        base = fixture(1)
        cases = [(base, {"x": 240 / 612, "y": 0, "width": 180 / 612, "height": .07}, "glyph"),
                 (modify(base, lambda d: stretched_photo(d[0], (10, 40, 150, 150))), {"x": 0, "y": 0, "width": .685, "height": .07}, "photograph"),
                 (modify(base, lambda d: stretched_photo(d[0], (0, 0, 612, 792))), {"x": 0, "y": 0, "width": .685, "height": .07}, "scan"),
                 (modify(base, lambda d: d[0].draw_line((10, 40), (500, 40), width=1)), {"x": 0, "y": 0, "width": .685, "height": .07}, "vector")]
        for value, rect, message in cases:
            with self.subTest(message=message), mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
                with self.assertRaisesRegex(swap.Unsupported, message):
                    swap.transform(manual(value, rect))

    def test_reviewed_manual_cannot_remove_a_fully_contained_photograph(self):
        value = modify(fixture(1), lambda d: stretched_photo(d[0], (25, 8, 110, 40)))
        value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .07})
        with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
            with self.assertRaisesRegex(swap.Unsupported, "photograph or unknown raster logo"):
                swap.transform(value)

    def test_contained_vector_header_deleted_protected_vector_exact(self):
        value = modify(fixture(1), lambda d: d[0].draw_rect((25, 8, 110, 40), color=(1, 0, 0), fill=(1, 0, 0)))
        value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .07})
        self.assert_preserved(value, swap.transform(value))

    def test_manual_cannot_authorize_billing_warranty_or_obvious_body(self):
        for protected in ("Customer Total $: 42.00", "Received from Insurance $: 99.99", "guarantees the repairs", "Warranty KEEP", "Estimate Totals", "NOTE: protect 77.77", "1 E01 Repair TEST PANEL 1 123.45"):
            value = modify(fixture(1), lambda d: legacy_fixtures.text(d[0], 24, 65, protected))
            value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .115})
            with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
                with self.assertRaisesRegex(swap.Unsupported, "protected billing, warranty or body"):
                    swap.transform(value)

    def test_reviewed_manual_cannot_delete_identifiers_parts_customer_or_figures(self):
        # Repro: an upper-quarter reviewed mask previously removed IDs and parts
        # while reporting only outside-mask invariants as protected/verified.
        broad = manual(fixture(1), {"x": 0, "y": 0, "width": 1, "height": .25})
        cases = [broad,
                 manual(fixture(1), {"x": 535 / 612, "y": 0, "width": 60 / 612, "height": 20 / 792})]
        for protected in ("License Number: 20-TEST-42", "RO Number: 654321", "Claim: SYN-1234",
                          "Customer: Synthetic Person", "Estimator: Example Estimator",
                          "Comments: protect synthetic parts", "TEST PANEL Qty 1 Price 123.45",
                          "TEST PANEL 1 123.45", "$123.45", "Quantity 2", "Part Number ABC-42"):
            value = modify(fixture(1), lambda d, p=protected: legacy_fixtures.text(d[0], 24, 65, p))
            cases.append(manual(value, {"x": 0, "y": 0, "width": .685, "height": .115}))
        for value in cases:
            with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
                with self.assertRaisesRegex(swap.Unsupported, "protected billing, warranty or body"):
                    swap.transform(value)
        # A split alphabetic value is protected even when its label is excluded.
        value = modify(fixture(1), lambda d: (legacy_fixtures.text(d[0], 24, 100, "Estimator:"),
                                             legacy_fixtures.text(d[0], 180, 100, "Example Estimator")))
        value = manual(value, {"x": 175 / 612, "y": 90 / 792, "width": 200 / 612, "height": 15 / 792})
        with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
            with self.assertRaisesRegex(swap.Unsupported, "protected billing, warranty or body"):
                swap.transform(value)

    def test_reviewed_multiline_street_city_and_bare_phone_headers_remain_supported(self):
        for street in ("15 Example Street", "250 Synthetic Test Road", "7 Sample Lane"):
            def contacts(doc):
                legacy_fixtures.remove_text(doc, 0, "100 Test Road, Example, MD 20000", fill=None)
                legacy_fixtures.remove_text(doc, 0, "Phone: (301) 762-2195", fill=None)
                legacy_fixtures.text(doc[0], 198, 37.44, street, 9.9)
                legacy_fixtures.text(doc[0], 198, 50.76, "Example City, MD 00000", 9.9)
                legacy_fixtures.text(doc[0], 238, 63, "(555) 010-0000", 9.9)
            rect = {"x": 0, "y": 0, "width": .685, "height": .085}
            value = manual(modify(fixture(1), contacts), rect)
            value["settings"] = {"addressLines": [street, "Example City, MD 00000"], "phone": "(555) 010-0000"}
            result = swap.transform(value)
            self.assert_preserved(value, result)
            output = result["files"][0]
            saved = manual({"documents": [{key: output[key] for key in ("id", "filename", "base64")}]}, rect)
            saved["settings"] = value["settings"]
            again = swap.transform(saved)
            self.assert_preserved(saved, again)
            self.assertTrue(again["report"]["protectedVerified"])

    def test_ambiguous_native_titles_cannot_be_removed_by_reviewed_manual(self):
        # Repro: PartsList + Supplement 2 returned no title, allowing both to be
        # deleted under a reviewed mask with the default (blank) override.
        value = modify(fixture(1), lambda d: legacy_fixtures.text(d[0], 277, 90, "Supplement 2", 9.9))
        self.assertFalse(swap.analyze(value)["documents"][0]["recognized"])
        value = manual(value, {"x": 0, "y": 0, "width": .685, "height": .115})
        with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
            with self.assertRaisesRegex(swap.Unsupported, "titles are ambiguous"):
                swap.transform(value)
            value["documents"][0]["title"] = "Owner Review"
            with self.assertRaises(swap.Unsupported):
                swap.transform(value)

    def test_impossible_settings_preflight_atomic_source_free_error(self):
        value = manual(fixture(1), {"x": 0, "y": 0, "width": .685, "height": .07})
        value["settings"] = {"companyName": "W" * 60, "supplementLine": "W" * 100}
        with mock.patch.object(swap, "apply", side_effect=AssertionError("must not redact")):
            with self.assertRaisesRegex(swap.Unsupported, "do not fit"):
                swap.transform(value)
        env = {"PATH": os.environ.get("PATH", ""), **{key: "" for key in DB_KEYS}}
        run = subprocess.run([sys.executable, swap.__file__], input=json.dumps({"operation": "transform", **value}), capture_output=True, text=True, env=env, timeout=20)
        self.assertEqual(run.returncode, 2)
        self.assertEqual(run.stdout, "")
        self.assertNotIn("testabcd", run.stderr)
        self.assertLess(len(run.stderr), 340)

    def test_active_signature_annotation_widget_link_attachment_rotation_crop_encryption(self):
        base = fixture(1)
        def widget(d):
            w = fitz.Widget(); w.field_name = "synthetic"; w.field_type = fitz.PDF_WIDGET_TYPE_TEXT; w.rect = fitz.Rect(20, 200, 100, 220); d[0].add_widget(w)
        changes = [lambda d: d.xref_set_key(d.pdf_catalog(), "OpenAction", "<< /S /JavaScript /JS (app.alert) >>"),
                   lambda d: d.xref_set_key(d.pdf_catalog(), "Perms", "<< /DocMDP << /Type /Sig /ByteRange [0 10 20 30] >> >>"),
                   lambda d: d[0].add_text_annot((20, 200), "synthetic"), widget,
                   lambda d: d[0].insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(20, 200, 100, 220), "uri": "https://example.test"}),
                   lambda d: d.embfile_add("synthetic.txt", b"synthetic"), lambda d: d[0].set_rotation(90),
                   lambda d: d[0].set_cropbox(fitz.Rect(0, 0, 600, 780))]
        for change in changes:
            value = modify(base, change)
            for operation in (swap.analyze, swap.transform):
                with self.assertRaises(swap.Unsupported):
                    operation(value)
        value = copy.deepcopy(base)
        with fitz.open(stream=base64.b64decode(value["documents"][0]["base64"]), filetype="pdf") as d:
            value["documents"][0]["base64"] = base64.b64encode(d.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="user")).decode()
        with self.assertRaisesRegex(swap.Unsupported, "Encrypted"):
            swap.analyze(value)

    def test_safety_source_and_resource_limits(self):
        base = fixture(1)
        for value in ({"documents": []}, {"documents": [dict(base["documents"][0], id=str(i)) for i in range(7)]},
                      {"documents": [dict(base["documents"][0], filename="../bad.pdf")]},
                      {"documents": [dict(base["documents"][0], base64=base64.b64encode(b"not a PDF").decode())]},
                      {"documents": [dict(base["documents"][0], base64="%%%%%%%%")]},
                      {**base, "settings": {"logoEnabled": True}}):
            with self.assertRaises(swap.Unsupported): swap.analyze(value)
        with mock.patch.object(swap, "MAX_PDF", 100):
            with self.assertRaisesRegex(swap.Unsupported, "20 MiB"): swap.analyze(base)
        with mock.patch.object(swap, "MAX_TOTAL", 100):
            with self.assertRaisesRegex(swap.Unsupported, "30 MiB"): swap.analyze(base)
        with mock.patch.object(swap, "MAX_OUTPUT", 100):
            with self.assertRaisesRegex(swap.Unsupported, "40 MiB"): swap.transform(base)
        doc = fitz.open()
        for i in range(151):
            page = doc.new_page(); legacy_fixtures.text(page, 20, 200, "Body 123.45")
        with self.assertRaisesRegex(swap.Unsupported, "150"):
            swap.analyze({"documents": [pack(doc)]})
        doc.close()
        one = fitz.open()
        for i in range(76):
            page = one.new_page(); legacy_fixtures.text(page, 20, 200, "Body 123.45")
        with self.assertRaisesRegex(swap.Unsupported, "Combined PDFs exceed 150"):
            swap.analyze({"documents": [pack(one, "a"), pack(one, "b")]})
        one.close()
        value = modify(base, lambda d: d.new_page(width=100, height=100))
        with self.assertRaisesRegex(swap.Unsupported, "dimensions"):
            swap.analyze(value)
        value = modify(base, lambda d: d.new_page())
        with self.assertRaisesRegex(swap.Unsupported, "non-native-text"):
            swap.analyze(value)
        value = copy.deepcopy(base)
        value["documents"][0]["base64"] = base64.b64encode(base64.b64decode(value["documents"][0]["base64"])[:-40]).decode()
        with self.assertRaisesRegex(swap.Unsupported, "repaired|Malformed"):
            swap.analyze(value)

    def test_post_save_verification_detects_tampering(self):
        value = fixture(1)
        original_finalize = swap.finalize
        def tamper(doc, plans, source, settings, item):
            legacy_fixtures.text(doc[0], 30, 700, "TAMPER 999.99")
            return original_finalize(doc, plans, source, settings, item)
        with mock.patch.object(swap, "finalize", side_effect=tamper):
            with self.assertRaisesRegex(swap.Unsupported, "count changed"):
                swap.transform(value)


if __name__ == "__main__":
    if "--fixture" in sys.argv:
        print(json.dumps(unknown_fixture() if "--unknown" in sys.argv else fixture()))
    else:
        unittest.main()
