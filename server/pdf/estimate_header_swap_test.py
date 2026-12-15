#!/usr/bin/env python3
"""Synthetic-only native tests. Never loads or embeds customer documents."""
import base64
import copy
import json
import sys
import unittest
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


def modify(value, kind, fn):
    value = copy.deepcopy(value)
    with fitz.open(stream=base64.b64decode(value[kind]["base64"]), filetype="pdf") as doc:
        fn(doc)
        value[kind]["base64"] = base64.b64encode(doc.tobytes(no_new_id=True)).decode()
    return value


def remove_text(doc, page, target, replacement=None, point=None):
    p = doc[page]
    box = p.search_for(target)[0]
    p.add_redact_annot(box, fill=(1, 1, 1)); p.apply_redactions(images=0)
    if replacement:
        text(p, *(point or (box.x0, box.y1)), replacement)


class HeaderSwapTest(unittest.TestCase):
    def setUp(self):
        self.value = fixture()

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
                self.assertNotRegex(full, r"Total Recon|Southlawn|762-|98765|11-2223333|20-XX-9876|Final Bill|RO Number|Customer Total|Insurance Total")
                self.assertIn("Jason Mejia", full)
                self.assertIn("Whip Claims Management", full)
                if kind == "estimate":
                    self.assertIn("abc123", full)
                    self.assertIn("Grand Total 483.45 Net Total 483.45", full)
                    self.assertIn("Original 323.45", full)
                    self.assertIn("Supplement S01 160.00", full)
                    self.assertEqual(sum(len(p.get_image_info()) for p in doc), 0)
                    self.assertTrue(all("Estimate of Record" in p.get_text() for p in doc))
                    # Original vector line remains present after native redaction and translation.
                    self.assertTrue(any(abs(d["rect"].y0 - 365) < .01 for d in doc[0].get_drawings()))
                else:
                    self.assertEqual(sum(len(p.get_image_info()) for p in doc), 2)
                    self.assertEqual(full.count("Comments: Preserve exact photo note 123.00"), 2)
                    self.assertEqual(full.count("10/16/2026 E01"), 2)

    def test_settings_and_claim_override(self):
        self.value.update(claimNumber="OVERRIDE-42", settings={"companyName": "Klutch Claims", "addressLines": ["PO BOX 222", "Rockville, MD 20850"], "phone": "(855) 123-4567", "supplementLine": "Call for supplement requests", "logoEnabled": False})
        result = swap.transform(self.value)
        self.assertEqual(result["report"]["claimNumber"], "OVERRIDE-42")
        for out in result["files"]:
            with fitz.open(stream=base64.b64decode(out["base64"]), filetype="pdf") as doc:
                self.assertTrue(all("Claim Number: OVERRIDE-42" in p.get_text() for p in doc))
                self.assertIn("Klutch Claims", doc[0].get_text())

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


if __name__ == "__main__":
    if "--fixture" in sys.argv:
        print(json.dumps(fixture()))
    else:
        unittest.main()
