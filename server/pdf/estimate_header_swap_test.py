#!/usr/bin/env python3
"""Synthetic-only native tests. Never loads or embeds customer documents."""
import base64
import copy
import json
import io
import os
import subprocess
import sys
import unittest
from unittest import mock
import fitz
import estimate_header_swap as swap


def text(page, x, y, value, size=8):
    page.insert_text((x, y), value, fontsize=size, fontname="helv")


def picture(page, box, color):
    pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 60, 30), False)
    pix.clear_with(color)
    page.insert_image(box, stream=pix.tobytes("png"))


def common(page, number, first=False):
    text(page, 277, 107.6 if first else 17.1, "Final Bill", 9.9)
    text(page, 23.3, 133.9 if first else 43.4, "RO Number: 98765", 9.9)
    text(page, 24, 238.2 if first else 60.6, "2024 TEST Sedan Grey")
    text(page, 24, 756.36, "12/11/2026 1:32:01 PM")
    text(page, 548, 756.36, "Page " + str(number))


def fixture():
    estimate = fitz.open()
    p = estimate.new_page(width=612, height=792)
    common(p, 1, True)
    text(p, 246, 20.6, "Total Recon Auto", 12)
    text(p, 446, 16.7, "Workfile ID:"); text(p, 541, 16.7, "abc123")
    text(p, 449, 27.4, "Federal ID:"); text(p, 529, 27.4, "11-2223333")
    text(p, 429, 38.1, "License Number:"); text(p, 520, 38.1, "20-XX-9876")
    text(p, 212, 41.4, "TESLA CERTIFIED COLLISION REPAIR", 9.9)
    text(p, 204, 54.7, "627 Southlawn Lane, Rockville, MD 20850", 9.9)
    text(p, 246, 68, "Phone: (301) 762-2195", 9.9)
    text(p, 251, 81.3, "FAX: (301) 762-2198", 9.9)
    picture(p, fitz.Rect(22, 7, 173, 83), 70)
    text(p, 24, 152.5, "Customer:"); text(p, 24, 166, "Morgan Example")
    text(p, 429, 152.5, "Estimator:"); text(p, 501, 152.5, "Jason Mejia")
    text(p, 290.5, 179.5, "Claim:"); text(p, 346, 179.5, "SYN-0000123")
    text(p, 290, 193, "Loss Date:"); text(p, 346, 193, "9/17/2026")
    text(p, 24, 206.6, "(301) 762-2195")
    text(p, 468, 258.1, "Vehicle Out:"); text(p, 530, 258.1, "12/4/2026")
    text(p, 468, 285.1, "Job #:")
    text(p, 24, 310, "Line Ver Operation Description Qty Price Labor Paint")
    text(p, 24, 340, "1 E01 Remove/Replace TEST BODY PART 1 123.45 0.5 Body 1.0")
    text(p, 24, 354, "NOTE: Protect this exact synthetic note and price 42.00")
    p.draw_line((23, 365), (570, 365), color=(0, 0, 0))
    p = estimate.new_page(width=612, height=792)
    common(p, 2)
    text(p, 24, 100, "2 S01 Repair TEST PANEL 1 200.00 1.5 Body 0.9")
    text(p, 24, 400, "Estimate Totals")
    text(p, 24, 420, "Labor, Body Rate 80.00 Total Hours 2.0 Total 160.00")
    text(p, 24, 445, "Grand Total 483.45 Net Total 483.45")
    text(p, 24, 550, "Estimate Version Total $")
    text(p, 24, 570, "Original 323.45")
    text(p, 24, 590, "Supplement S01 160.00")
    text(p, 301.56, 631.8, "Insurance Total $:"); text(p, 536, 631.8, "483.45")
    text(p, 301.56, 645.36, "Received from Insurance $:"); text(p, 536, 645.36, "323.45")
    text(p, 309, 658.92, "SYNTHETIC INSURER"); text(p, 536, 658.92, "323.45")
    text(p, 301.56, 672.48, "Balance due from Insurance $:"); text(p, 536, 672.48, "160.00")
    p = estimate.new_page(width=612, height=792)
    common(p, 3)
    for y, label in [(90, "Customer Total $:"), (103.56, "Received from Customer $:"), (117, "Balance due from Customer $:")]:
        text(p, 301.56, y, label); text(p, 557, y, "0.00")
    body = "\n\n".join(swap.WARRANTY_PARAGRAPHS)
    fontfile = "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf"
    p.insert_font(fontname="SyntheticUnicode", fontfile=fontfile)
    rest = p.insert_textbox((23, 133, 575, 690), body, fontsize=8, fontname="SyntheticUnicode")
    assert rest >= 0
    image = fitz.open()
    for n in (1, 2):
        p = image.new_page(width=612, height=792)
        text(p, 31.08, 39.24, "Total Recon Auto", 14)
        text(p, 30.48, 53.76, "627 Southlawn Lane, Rockville, MD 20850", 9.9)
        text(p, 30.48, 67.08, "Phone: (301) 762-2195, Fax: (301) 762-2198", 9.9)
        text(p, 266.52, 87.6, "Image Report", 9.9)
        text(p, 31.56, 104.04, "Owner:"); text(p, 86.2, 104.04, "Morgan Example")
        text(p, 310.5, 104.04, "Estimator:"); text(p, 370.6, 104.04, "Jason Mejia")
        text(p, 463.7, 104.04, "Vehicle Out:"); text(p, 535, 104.04, "12/4/2026")
        text(p, 31.56, 117.6, "RO Number:"); text(p, 86.2, 117.6, "98765")
        text(p, 168.3, 117.6, "Claim Number:"); text(p, 233.9, 117.6, "SYN-0000123")
        picture(p, fitz.Rect(32.4, 173.16, 215.16, 310.2), 40 + n)
        text(p, 35.16, 322.44, "10/16/2026 E01")
        text(p, 35.16, 333.12, "Comments: Preserve exact photo note 123.00")
        text(p, 31.56, 747.48, "12/11/2026 1:32:21 PM")
        text(p, 548, 747.48, "Page " + str(n))
    result = {kind: {"filename": kind + ".pdf", "base64": base64.b64encode(doc.tobytes(no_new_id=True)).decode()} for kind, doc in [("estimate", estimate), ("imageReport", image)]}
    estimate.close(); image.close()
    return result


def compact_fixture():
    """Synthetic compact header, wrapped claim, and mixed protected final page."""
    estimate = fitz.open()
    p = estimate.new_page(width=612, height=792)
    text(p, 238, 20.64, "Total Recon- Example", 12)
    text(p, 446, 16.68, "Workfile ID:"); text(p, 538, 16.68, "testabcd")
    text(p, 449, 27.36, "Federal ID:"); text(p, 530, 27.36, "22-3334444")
    text(p, 198, 37.44, "100 Test Road, Example, MD 20000", 9.9)
    text(p, 246, 50.76, "Phone: (301) 762-2195", 9.9)
    text(p, 277, 77.04, "Final Bill", 9.9)
    text(p, 23.28, 103.32, "RO Number: 654321", 9.9)
    text(p, 24, 121.92, "Customer: Synthetic Person")
    text(p, 429, 121.92, "Estimator: Example Estimator")
    text(p, 290.52, 149.04, "Claim:"); text(p, 345.96, 149.04, "TEST-123456789-")
    text(p, 345.96, 159.72, "00042")
    text(p, 290, 173.16, "Loss Date: 1/2/2026")
    text(p, 24, 186.72, "(000) 000-0000")
    text(p, 24, 218.28, "2024 TEST Sedan Grey")
    text(p, 467.69, 238.2, "Vehicle Out:"); text(p, 467.85, 265.32, "Job #:")
    text(p, 24, 320, "1 E01 Repair TEST PANEL 1 123.45 0.5 Body 2.4")
    text(p, 24, 335, "NOTE: Preserve synthetic protected amount 42.00")
    text(p, 85, 600, "Estimate Totals Grand Total 123.45")
    p.draw_line((21.6, 86.28), (576, 86.28), color=(0, 0, 0))
    p.draw_line((21.6, 350), (576, 350), color=(0, 0, 0))
    p = estimate.new_page(width=612, height=792)
    common(p, 2)
    remove_text(estimate, 1, "98765", "654321", (85, 43.4), fill=None)
    text(p, 85.32, 98.64, "Net Total"); text(p, 544.45, 98.64, "123.45")
    text(p, 301.56, 123.6, "Estimate Version"); text(p, 545, 123.6, "Total $")
    text(p, 301.56, 137.16, "Original"); text(p, 548, 137.16, "123.45")
    p.draw_rect((298.8, 114.24, 576, 141.36), color=(0, 0, 0))
    for y, label, amount in [(162.24, "Insurance Total $:", "0.00"), (175.8, "Received from Insurance $:", "0.00"),
                             (189.36, "Balance due from Insurance $:", "0.00"), (214.32, "Customer Total $:", "123.45"),
                             (227.88, "Received from Customer $:", "0.00"), (241.44, "Balance due from Customer $:", "123.45")]:
        text(p, 301.56, y, label); text(p, 548, y, amount)
    p.draw_line((298.8, 179.88), (576, 179.88), color=(0, 0, 0))
    p.draw_line((298.8, 232.08), (576, 232.08), color=(0, 0, 0))
    p.draw_line((21.6, 257.04), (576, 257.04), color=(0, 0, 0))
    fontfile = "/usr/share/fonts/truetype/dejavu/DejaVuSansCondensed.ttf"
    p.insert_font(fontname="SyntheticUnicode", fontfile=fontfile)
    assert p.insert_textbox((23, 259.15, 575, 690), "\n\n".join(swap.WARRANTY_PARAGRAPHS), fontsize=8, fontname="SyntheticUnicode") >= 0
    value = fixture()
    value["estimate"]["base64"] = base64.b64encode(estimate.tobytes(no_new_id=True)).decode()
    estimate.close()
    def report(d):
        for p in d:
            for old, new, point, size in [("Total Recon Auto", "Total Recon- Example", (31.08, 39.24), 14),
                                          ("627 Southlawn Lane, Rockville, MD 20850", "100 Test Road, Example, MD 20000", (30.48, 53.76), 9.9),
                                          ("Phone: (301) 762-2195, Fax: (301) 762-2198", "Phone: (301) 762-2195", (30.48, 67.08), 9.9),
                                          ("98765", "654321", (86.2, 117.6), 8),
                                          ("SYN-0000123", "TEST-123456789-", (233.9, 117.6), 8)]:
                remove_text(d, p.number, old, fill=None)
                text(d[p.number], *point, new, size)
            text(d[p.number], 234, 128.28, "00042")
    return modify(value, "imageReport", report)


def modify(value, kind, fn):
    value = copy.deepcopy(value)
    with fitz.open(stream=base64.b64decode(value[kind]["base64"]), filetype="pdf") as doc:
        fn(doc)
        value[kind]["base64"] = base64.b64encode(doc.tobytes(no_new_id=True)).decode()
    return value


def remove_text(doc, page, target, replacement=None, point=None, fill=(1, 1, 1)):
    p = doc[page]
    box = p.search_for(target)[0]
    p.add_redact_annot(box, fill=fill); p.apply_redactions(images=0)
    if replacement:
        text(p, *(point or (box.x0, box.y1)), replacement)


class HeaderSwapTest(unittest.TestCase):
    def setUp(self):
        self.value = fixture()

    def assert_claim(self, doc, kind, claim):
        for page in doc:
            if kind == "estimate":
                self.assertIn("Claim Number: " + claim, page.get_text())
            else:
                labels = page.search_for("Claim Number:")
                self.assertEqual(len(labels), 1)
                # Keep the native label and join value-only rows in reading order;
                # a wrap is not truncation and must not add/change claim characters.
                value = sorted([s for s in swap.spans(page) if s["bbox"][0] >= 236
                                and 110 < s["bbox"][1] < 133], key=lambda s: s["origin"][1])
                self.assertEqual("".join(s["text"] for s in value), claim)
                self.assertTrue(all(abs(s["size"] - 8.0248) < .001 for s in value))

    def native_chars(self, page):
        result = []
        for block in page.get_text("rawdict")["blocks"]:
            for line in block.get("lines", []):
                for span in line["spans"]:
                    if span["font"].startswith("DejaVuSans"):
                        continue
                    result.extend((c["c"], *c["bbox"]) for c in span["chars"] if not c["c"].isspace())
        return sorted(result, key=lambda c: (round(c[2], 1), c[1], c[0]))

    def test_native_preservation_receipts_and_determinism(self):
        original = copy.deepcopy(self.value)
        result = swap.transform(self.value)
        self.assertEqual(self.value, original)
        self.assertTrue(result["report"]["numericVerified"])
        self.assertTrue(result["report"]["photosVerified"])
        self.assertEqual([f["pages"] for f in result["files"]], [2, 2])
        self.assertEqual([f["sha256"] for f in result["files"]], [f["sha256"] for f in swap.transform(self.value)["files"]])
        for kind, out in zip(("estimate", "imageReport"), result["files"]):
            data = base64.b64decode(out["base64"])
            self.assertEqual(swap.digest(data), out["sha256"])
            with fitz.open(stream=data, filetype="pdf") as doc:
                full = "\n".join(p.get_text() for p in doc)
                self.assertNotRegex(full, r"Total Recon|Southlawn|762-|98765|11-2223333|20-XX-9876|RO Number|Customer Total|Insurance Total")
                self.assertIn("Jason Mejia", full)
                self.assertIn("Whip Claims Management", full)
                if kind == "estimate":
                    self.assertIn("abc123", full)
                    self.assertIn("Grand Total 483.45 Net Total 483.45", full)
                    self.assertIn("Original 323.45", full)
                    self.assertIn("Supplement S01 160.00", full)
                    self.assertEqual(sum(len(p.get_image_info()) for p in doc), 0)
                    self.assertTrue(all("Final Bill" in p.get_text() for p in doc))
                    self.assertNotIn("Estimate of Record", full)
                    # Original vector line remains present after native redaction and translation.
                    self.assertTrue(any(abs(d["rect"].y0 - 365) < .01 for d in doc[0].get_drawings()))
                else:
                    self.assertTrue(all("Image Report" in p.get_text() for p in doc))
                    self.assertNotIn("Final Bill", full)
                    self.assertEqual(sum(len(p.get_image_info()) for p in doc), 2)
                    self.assertEqual(full.count("Comments: Preserve exact photo note 123.00"), 2)
                    self.assertEqual(full.count("10/16/2026 E01"), 2)

    def test_per_run_title_is_exact_estimate_only_and_preserves_native_content(self):
        titles = ("Final Bill", "Estimate of Record", "Supplement1", "Supplement2", "Supplement3",
                  "Custom Review / Revision #4 (Owner's Copy)", "i" * 80)
        for make in (fixture, compact_fixture):
            value = make()
            baseline_result = swap.transform(value)
            with fitz.open(stream=base64.b64decode(value["estimate"]["base64"]), filetype="pdf") as before:
                plans, _, _, _ = swap.estimate_plans(before)
                self.assertTrue(all(plan["document_title"] == "Final Bill" for plan in plans))
                with fitz.open(stream=base64.b64decode(baseline_result["files"][0]["base64"]), filetype="pdf") as default:
                    self.assertTrue(all("Final Bill" in p.get_text() for p in default))
                for title in titles:
                    with self.subTest(profile=make.__name__, title=title):
                        request = {**value, "documentTitle": title}
                        original = copy.deepcopy(request)
                        result = swap.transform(request)
                        self.assertEqual(request, original)
                        self.assertEqual(result["report"], baseline_result["report"])
                        self.assertEqual(result["files"][1], baseline_result["files"][1])
                        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as after:
                            self.assertEqual(len(after), len(plans))
                            for a, b, plan in zip(before, after, plans):
                                swap.verify_chars(swap.chars(a, plan["masks"]), self.native_chars(b), 6.75)
                                swap.verify_photos(swap.photos(a, plan["masks"]), swap.photos(b), 6.75)
                                matches = [s for s in swap.spans(b) if s["text"] == title]
                                self.assertEqual(len(matches), 1)
                                self.assertAlmostEqual(matches[0]["origin"][1], plan["title_y"], places=3)
                                self.assertTrue(swap.within(matches[0]["bbox"], b.rect, 0))
                                self.assertAlmostEqual(matches[0]["size"], 9.9, places=3)
                                if title != "Final Bill":
                                    self.assertNotIn("Final Bill", b.get_text())
                                self.assertNotRegex(b.get_text(), r"Total Recon|Southlawn|RO Number|98765|654321")

    def test_native_document_title_validation(self):
        for title in ("", " ", "bad\nline", "Final Bill\n", "Final Bill\r", "bad\tline", "bad\x00line",
                      "bad\x7fline", "Non-ASCII \u00e9", "W" * 81, None, 42, ["Final Bill"]):
            with self.subTest(title=title), mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
                with self.assertRaisesRegex(swap.Unsupported, "Document title"):
                    swap.transform({**self.value, "documentTitle": title})
        with self.assertRaisesRegex(swap.Unsupported, "Invalid header settings"):
            swap.transform({**self.value, "settings": {"documentTitle": "Supplement1"}})

    def test_impossible_title_fails_before_any_edits_or_output(self):
        for make in (fixture, compact_fixture):
            value = {**make(), "documentTitle": "W" * 80}
            original = copy.deepcopy(value)
            with self.subTest(profile=make.__name__), mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
                with self.assertRaisesRegex(swap.Unsupported, "does not fit"):
                    swap.transform(value)
            self.assertEqual(value, original)
        env = {**os.environ, **{key: "" for key in ("DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL")}}
        run = subprocess.run([sys.executable, swap.__file__], input=json.dumps(value), text=True, capture_output=True, env=env, timeout=20)
        self.assertEqual(run.returncode, 2)
        self.assertEqual(run.stdout, "")
        self.assertIn("does not fit", run.stderr)

    def test_title_cannot_overlap_protected_text_photos_or_vectors(self):
        changes = [lambda d: text(d[1], 180, 17.1, "KEEP-77.77"),
                   lambda d: picture(d[1], fitz.Rect(180, 7, 230, 20), 90),
                   lambda d: d[1].draw_line((180, 10), (230, 10), color=(0, 0, 0))]
        for change in changes:
            value = modify(self.value, "estimate", change)
            value["documentTitle"] = "W" * 30
            original = copy.deepcopy(value)
            with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
                with self.assertRaisesRegex(swap.Unsupported, "overlaps protected|does not fit"):
                    swap.transform(value)
            self.assertEqual(value, original)

    def test_warranty_page_is_optional(self):
        value = modify(self.value, "estimate", lambda d: d.delete_page(len(d) - 1))
        result = swap.transform(value)
        self.assertEqual([f["pages"] for f in result["files"]], [2, 2])
        self.assertFalse(any("entire warranty-only" in text for text in result["report"]["removed"]))

    def test_compact_mixed_final_keeps_totals_versions_and_wrapped_claim(self):
        value = compact_fixture()
        result = swap.transform(value)
        self.assertEqual([f["pages"] for f in result["files"]], [2, 2])
        self.assertEqual(result["report"]["claimNumber"], "TEST-123456789-00042")
        self.assertFalse(any("entire warranty-only" in text for text in result["report"]["removed"]))
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as d:
            full = "\n".join(p.get_text() for p in d)
            for protected_text in ["Net Total", "123.45", "Estimate Version", "Original", "42.00", "testabcd", "Example Estimator"]:
                self.assertIn(protected_text, full)
            self.assertNotRegex(full, r"guarantees the repairs|Customer Total|Insurance Total|Total Recon")
            self.assertTrue(any(abs(a["rect"].x0 - 305.55) < .02 and abs(a["rect"].y0 - 114.24) < .02 for a in d[1].get_drawings()))
        for kind, source, output in zip(("estimate", "imageReport"), (value["estimate"], value["imageReport"]), result["files"]):
            with fitz.open(stream=base64.b64decode(source["base64"]), filetype="pdf") as before, fitz.open(stream=base64.b64decode(output["base64"]), filetype="pdf") as after:
                if kind == "imageReport":
                    for a, b in zip(before, after):
                        swap.verify_photos(swap.photos(a), swap.photos(b), 3.5)
                    self.assertEqual(sum(len(p.get_image_info()) for p in after), 2)

    def test_compact_warranty_is_optional_and_unknown_body_fails(self):
        def without_warranty(d):
            p = d[-1]
            p.add_redact_annot((21, 250, 577, 710), fill=None)
            p.apply_redactions(images=0, graphics=1)
        result = swap.transform(modify(compact_fixture(), "estimate", without_warranty))
        self.assertEqual([f["pages"] for f in result["files"]], [2, 2])
        self.assertFalse(any("warranty boilerplate" in text for text in result["report"]["removed"]))
        value = modify(compact_fixture(), "estimate", lambda d: text(d[-1], 24, 650, "Unknown owner text 99.99"))
        with self.assertRaisesRegex(swap.Unsupported, "unknown/protected"):
            swap.transform(value)

    def test_compact_claim_override_preserves_every_photo(self):
        value = compact_fixture()
        value["claimNumber"] = "OVERRIDE-42"
        result = swap.transform(value)
        for output in result["files"]:
            with fitz.open(stream=base64.b64decode(output["base64"]), filetype="pdf") as d:
                self.assert_claim(d, output["kind"], "OVERRIDE-42")
                if output["kind"] == "imageReport":
                    self.assertNotIn("00042", "\n".join(p.get_text() for p in d))
                    self.assertEqual(sum(len(p.get_image_info()) for p in d), 2)

    def test_compact_unknown_note_and_photo_cannot_be_removed(self):
        for change, expected in [(lambda d: text(d[-1], 24, 650, "NOTE: Keep amount 88.88"), "protected warranty"),
                                 (lambda d: picture(d[-1], fitz.Rect(40, 300, 140, 350), 90), "native photos"),
                                 (lambda d: text(d[-1], 310, 200, "Protected 77.77"), "protected text")]:
            with self.subTest(expected=expected), self.assertRaisesRegex(swap.Unsupported, expected):
                swap.transform(modify(compact_fixture(), "estimate", change))

    def test_compact_mismatch_and_shifted_anchors_fail_closed(self):
        value = modify(compact_fixture(), "imageReport", lambda d: remove_text(d, 1, "00042", "00043", (234, 128.28)))
        with self.assertRaisesRegex(swap.Unsupported, "mismatch"):
            swap.transform(value)
        value = modify(compact_fixture(), "estimate", lambda d: remove_text(d, 1, "Net Total", "Net Total", (85, 500)))
        with self.assertRaisesRegex(swap.Unsupported, "Net Total"):
            swap.transform(value)

    def test_settings_and_claim_override(self):
        self.value.update(claimNumber="OVERRIDE-42", settings={"companyName": "Klutch Claims", "addressLines": ["PO BOX 222", "Rockville, MD 20850"], "phone": "(855) 123-4567", "supplementLine": "Call for supplement requests", "logoEnabled": False})
        result = swap.transform(self.value)
        self.assertEqual(result["report"]["claimNumber"], "OVERRIDE-42")
        for out in result["files"]:
            with fitz.open(stream=base64.b64decode(out["base64"]), filetype="pdf") as doc:
                self.assert_claim(doc, out["kind"], "OVERRIDE-42")
                self.assertIn("Klutch Claims", doc[0].get_text())

    def test_complete_full_claim_override_both_profiles_files_and_pages(self):
        for make in (fixture, compact_fixture):
            for claim in ("TEST-123456789-00043", "TST-13995-982000-462315", "TST-9350-265076-800773", "TST-9350-265076-8 00773"):
                with self.subTest(profile=make.__name__, claim=claim):
                    value = make()
                    value["claimNumber"] = claim
                    original = copy.deepcopy(value)
                    result = swap.transform(value)
                    self.assertEqual(value, original)
                    self.assertTrue(result["report"]["numericVerified"])
                    self.assertTrue(result["report"]["photosVerified"])
                    with fitz.open(stream=base64.b64decode(value["estimate"]["base64"]), filetype="pdf") as estimate:
                        plans, source, forbidden, _ = swap.estimate_plans(estimate)
                        compact_shop = [forbidden[3], forbidden[4], forbidden[2]] if len(forbidden) == 5 else None
                        with fitz.open(stream=base64.b64decode(value["imageReport"]["base64"]), filetype="pdf") as image:
                            imageplans = swap.image_plans(image, source, forbidden[0], claim, compact_shop)
                            for kind, before, pageplans, out, shift in zip(("estimate", "imageReport"), (estimate, image), (plans, imageplans), result["files"], (6.75, 3.5)):
                                with fitz.open(stream=base64.b64decode(out["base64"]), filetype="pdf") as after:
                                    self.assertEqual(len(after), 2)
                                    self.assert_claim(after, kind, claim)
                                    for a, b, plan in zip(before, after, pageplans):
                                        swap.verify_chars(swap.chars(a, plan["masks"]), self.native_chars(b), shift)
                                        swap.verify_photos(swap.photos(a, plan["masks"]), swap.photos(b), shift)
                                    if kind == "imageReport":
                                        self.assertEqual(sum(len(p.get_image_info()) for p in after), 2)
                                        self.assertEqual("\n".join(p.get_text() for p in after).count("Comments: Preserve exact photo note 123.00"), 2)

    def test_normal_longer_header_uses_only_proven_empty_space(self):
        for make in (fixture, compact_fixture):
            value = make()
            value["settings"] = {"companyName": "Whip Claims Management and Recovery Services",
                                 "addressLines": ["PO BOX 10622", "Rockville, Maryland 20850, United States of America"]}
            result = swap.transform(value)
            for out in result["files"]:
                with fitz.open(stream=base64.b64decode(out["base64"]), filetype="pdf") as doc:
                    self.assertIn(value["settings"]["companyName"], doc[0].get_text())
                    self.assertIn(value["settings"]["addressLines"][1], doc[0].get_text())
                    self.assertTrue(all(s["bbox"][2] < 612 for p in doc for s in swap.spans(p)))

    def test_unknown_unwrapped_continuation_is_not_authorized_for_removal(self):
        value = modify(self.value, "imageReport", lambda d: text(d[1], 234, 128.28, "NOTE-KEEP-77.77"))
        value["claimNumber"] = "TST-9350-265076-800773"
        original = copy.deepcopy(value)
        with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
            with self.assertRaisesRegex(swap.Unsupported, "overlaps protected"):
                swap.transform(value)
        self.assertEqual(value, original)

    def test_claim_continuation_photo_vector_and_neighbor_fail_before_edits(self):
        changes = [lambda d: picture(d[1], fitz.Rect(234, 124, 300, 133), 90),
                   lambda d: d[1].draw_line((234, 129), (300, 129), color=(0, 0, 0)),
                   lambda d: text(d[1], 250, 128.28, "KEEP-99.99")]
        for change in changes:
            value = modify(self.value, "imageReport", change)
            value["claimNumber"] = "TST-9350-265076-800773"
            original = copy.deepcopy(value)
            with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
                with self.assertRaisesRegex(swap.Unsupported, "overlaps protected|does not fit"):
                    swap.transform(value)
            self.assertEqual(value, original)

    def test_longer_header_refuses_protected_neighbor_and_workfile_overlap(self):
        value = modify(self.value, "imageReport", lambda d: text(d[1], 325, 39.2, "KEEP-88.88"))
        value["settings"] = {"companyName": "Whip Claims Management and Recovery Services"}
        with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
            with self.assertRaisesRegex(swap.Unsupported, "does not fit|header envelope"):
                swap.transform(value)
        value = compact_fixture()
        value["settings"] = {"companyName": "W" * 40}
        with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
            with self.assertRaisesRegex(swap.Unsupported, "overlaps another|required font size"):
                swap.transform(value)

    def test_impossible_claim_fails_atomically_with_empty_stdout(self):
        value = compact_fixture()
        value["claimNumber"] = "W" * 60
        original = copy.deepcopy(value)
        with mock.patch.object(swap, "apply", side_effect=AssertionError("redaction must not begin")):
            with self.assertRaisesRegex(swap.Unsupported, "does not fit"):
                swap.transform(value)
        self.assertEqual(value, original)
        env = {**os.environ, **{key: "" for key in ("DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL")}}
        run = subprocess.run([sys.executable, swap.__file__], input=json.dumps(value), text=True, capture_output=True, env=env, timeout=20)
        self.assertEqual(run.returncode, 2)
        self.assertEqual(run.stdout, "")
        self.assertIn("does not fit", run.stderr)

    def test_missing_anchor(self):
        value = modify(self.value, "estimate", lambda d: remove_text(d, 0, "Workfile ID:"))
        with self.assertRaisesRegex(swap.Unsupported, "Workfile ID"):
            swap.transform(value)

    def test_moved_anchor(self):
        value = modify(self.value, "estimate", lambda d: remove_text(d, 1, "Final Bill", "Final Bill", (250, 220)))
        with self.assertRaisesRegex(swap.Unsupported, "Final Bill"):
            swap.transform(value)

    def test_pair_claim_mismatch(self):
        value = modify(self.value, "imageReport", lambda d: remove_text(d, 1, "SYN-0000123", "OTHER-123", (233.9, 117.6)))
        with self.assertRaisesRegex(swap.Unsupported, "mismatch"):
            swap.transform(value)

    def test_warranty_page_with_protected_note_cannot_be_deleted(self):
        value = modify(self.value, "estimate", lambda d: text(d[-1], 24, 600, "NOTE: protected note with price 99.99"))
        with self.assertRaisesRegex(swap.Unsupported, "protected"):
            swap.transform(value)

    def test_unknown_warranty_text_cannot_be_deleted(self):
        value = modify(self.value, "estimate", lambda d: text(d[-1], 24, 600, "Extra unknown customer text 77.77"))
        with self.assertRaisesRegex(swap.Unsupported, "warranty-only"):
            swap.transform(value)

    def test_billing_on_wrong_page_fails(self):
        value = modify(self.value, "estimate", lambda d: text(d[0], 301, 630, "Insurance Total $: 999.99"))
        with self.assertRaisesRegex(swap.Unsupported, "billing block"):
            swap.transform(value)

    def test_unknown_protected_billing_note_fails_without_changing_originals(self):
        value = modify(self.value, "estimate", lambda d: text(d[1], 450, 654, "NOTE: Keep 88.88", 6))
        original = copy.deepcopy(value)
        with self.assertRaisesRegex(swap.Unsupported, "protected text inside insurance billing"):
            swap.transform(value)
        self.assertEqual(value, original)
        with fitz.open(stream=base64.b64decode(value["estimate"]["base64"]), filetype="pdf") as d:
            self.assertIn("NOTE: Keep 88.88", d[1].get_text())

    def test_unknown_warranty_vector_fails_without_changing_originals(self):
        value = modify(self.value, "estimate", lambda d: d[-1].draw_rect((30, 700, 130, 710), color=(1, 0, 0), fill=(1, 0, 0)))
        original = copy.deepcopy(value)
        with self.assertRaisesRegex(swap.Unsupported, "vector artwork on warranty page"):
            swap.transform(value)
        self.assertEqual(value, original)
        with fitz.open(stream=base64.b64decode(value["estimate"]["base64"]), filetype="pdf") as d:
            self.assertEqual(len(d), 3)
            self.assertTrue(any(a.get("fill") == (1., 0., 0.) for a in d[-1].get_drawings()))

    def test_protected_vector_shift_clipping_fails_without_changing_originals(self):
        for kind, page, x0, x1, y in [("estimate", 1, 608, 610, 400), ("imageReport", 0, 609, 611, 400)]:
            with self.subTest(kind=kind):
                value = modify(self.value, kind, lambda d: d[page].draw_line((x0, y), (x1, y), color=(0, 0, 0)))
                original = copy.deepcopy(value)
                with self.assertRaisesRegex(swap.Unsupported, "clip protected vector artwork"):
                    swap.transform(value)
                self.assertEqual(value, original)
                with fitz.open(stream=base64.b64decode(value[kind]["base64"]), filetype="pdf") as d:
                    self.assertTrue(any(abs(a["rect"].x1 - x1) < .01 for a in d[page].get_drawings()))

    def test_known_warranty_rules_and_in_bounds_vector_remain_supported(self):
        def known_rules(d):
            d[-1].draw_line((300, 106), (575, 106), color=(0, 0, 0), width=.5)
            d[-1].draw_line((23, 129), (575, 129), color=(0, 0, 0), width=.5)
            d[1].draw_line((590, 400), (600, 400), color=(0, 0, 0), width=.5)
        value = modify(self.value, "estimate", known_rules)
        original = copy.deepcopy(value)
        result = swap.transform(value)
        self.assertEqual(value, original)
        self.assertEqual([f["pages"] for f in result["files"]], [2, 2])
        with fitz.open(stream=base64.b64decode(result["files"][0]["base64"]), filetype="pdf") as d:
            self.assertTrue(any(abs(a["rect"].x1 - 606.75) < .01 for a in d[1].get_drawings()))

    def test_photo_intersecting_header_fails(self):
        value = modify(self.value, "imageReport", lambda d: picture(d[0], fitz.Rect(40, 60, 100, 180), 100))
        with self.assertRaisesRegex(swap.Unsupported, "image"):
            swap.transform(value)

    def test_protected_header_note_and_vector_logo_fail_closed(self):
        value = modify(self.value, "estimate", lambda d: text(d[0], 20, 95, "Unexpected protected owner note"))
        with self.assertRaisesRegex(swap.Unsupported, "protected text"):
            swap.transform(value)
        value = modify(self.value, "estimate", lambda d: d[0].draw_line((22, 10), (160, 50), color=(0, 0, 0)))
        with self.assertRaisesRegex(swap.Unsupported, "vector artwork"):
            swap.transform(value)

    def test_unsafe_active_annotation_rotated_and_encrypted_inputs(self):
        def javascript(doc):
            doc.xref_set_key(doc.pdf_catalog(), "OpenAction", "<< /S /JavaScript /JS (app.alert) >>")
        def signature(doc):
            doc.xref_set_key(doc.pdf_catalog(), "Perms", "<< /DocMDP << /Type /Sig /ByteRange [0 10 20 30] >> >>")
        for fn, expected in [(javascript, "Active"), (signature, "Active"), (lambda d: d[0].add_text_annot((20, 300), "synthetic"), "Annotations"), (lambda d: d[0].set_rotation(90), "unrotated")]:
            with self.subTest(expected=expected), self.assertRaisesRegex(swap.Unsupported, expected):
                swap.transform(modify(self.value, "estimate", fn))
        with fitz.open(stream=base64.b64decode(self.value["estimate"]["base64"]), filetype="pdf") as d:
            self.value["estimate"]["base64"] = base64.b64encode(d.tobytes(encryption=fitz.PDF_ENCRYPT_AES_256, owner_pw="owner", user_pw="user")).decode()
        with self.assertRaisesRegex(swap.Unsupported, "Encrypted"):
            swap.transform(self.value)

    def test_malformed_filename_logo_and_overflow(self):
        cases = [("estimate", {"filename": "../evil.pdf", "base64": self.value["estimate"]["base64"]}, "filename"), ("settings", {"logoEnabled": True}, "Logo"), ("settings", {"companyName": "W" * 60}, "fit"), ("claimNumber", "bad\nclaim", "claim")]
        for key, replacement, message in cases:
            value = copy.deepcopy(self.value); value[key] = replacement
            with self.subTest(key=key), self.assertRaisesRegex(swap.Unsupported, message):
                swap.transform(value)
        self.value["estimate"]["base64"] = base64.b64encode(b"not a PDF").decode()
        with self.assertRaisesRegex(swap.Unsupported, "actual PDF"):
            swap.transform(self.value)

    def test_verification_detects_text_number_and_photo_tampering(self):
        with self.assertRaisesRegex(swap.Unsupported, "changed"):
            swap.verify_chars([("1", 20, 20, 25, 30)], [("2", 20, 20, 25, 30)])
        with self.assertRaisesRegex(swap.Unsupported, "changed"):
            swap.verify_photos([("a", None, 60, 30, 20, 20, 80, 50)], [("b", None, 60, 30, 20, 20, 80, 50)])

    def test_unexpected_diagnostic_is_safe_bounded_and_does_not_leak(self):
        secret = "customer@example.test /tmp/private.pdf claim-SECRET-42"
        try:
            raise RuntimeError(secret)
        except RuntimeError as error:
            stream = io.StringIO()
            original = swap.sys.stderr
            try:
                swap.sys.stderr = stream
                swap._emit_unexpected_diagnostic(error)
            finally:
                swap.sys.stderr = original
        encoded = stream.getvalue()
        parsed = json.loads(encoded.split("HEADER_SWAP_DIAGNOSTIC: ", 1)[1])
        self.assertEqual(set(parsed), {"schema", "exceptionType", "pythonVersion", "pymupdfVersion", "mupdfVersion", "frames"})
        self.assertEqual(parsed["schema"], 1)
        self.assertIn(parsed["exceptionType"], ("unknown", "native"))
        self.assertLessEqual(len(parsed["frames"]), 8)
        self.assertNotIn(secret, encoded)
        self.assertNotIn("RuntimeError", encoded)
        self.assertNotIn("filename", encoded)
        self.assertNotIn("locals", encoded)
        self.assertNotIn("traceback", encoded)
        self.assertNotIn(".py", encoded)


if __name__ == "__main__":
    if "--fixture" in sys.argv:
        print(json.dumps(compact_fixture() if "--compact" in sys.argv else fixture()))
    else:
        unittest.main()
