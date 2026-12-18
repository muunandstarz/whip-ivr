#!/usr/bin/env python3
"""Native synthetic-only extension tests; no DB, browser, provider or customer data."""
import base64
import copy
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import fitz
import estimate_header_swap as classic
import estimate_header_swap_test as cfixtures
import pdf_header_swap as flexible
import pdf_header_swap_test as ffixtures
import pdf_customer_details as customer

DB_KEYS = ("DATABASE_URL", "DRIZZLE_DATABASE_URL", "TEST_DATABASE_URL", "MYSQL_URL", "TIDB_DATABASE_URL", "DB_URL")
ENV = {**os.environ, **{key: "" for key in DB_KEYS}, "MAILROOM_ENABLED": "false"}
VALUES = {"customerName": "New Name", "insuranceCompany": "New Insurer", "adjusterName": "New Adjuster",
          "customerPhone": "555-0100", "adjusterPhone": "555-0200"}
OLD = {"customerName": "Original Customer Long", "insuranceCompany": "Original Insurance Long",
       "adjusterName": "Original Adjuster Long", "customerPhone": "(301) 555-0198", "adjusterPhone": "(301) 555-0199"}


def request_details(source, values=None):
    data = base64.b64decode(source["base64"])
    return {"sourceSha256": classic.digest(data), "reviewed": True, "values": values or VALUES.copy()}


def request_naming(source, last="O'Neil / Review", vin="1HGCM82633A004352"):
    return {"sourceSha256": classic.digest(base64.b64decode(source["base64"])), "reviewed": True, "lastName": last, "vin": vin}


def slots(pages=1, combined=False):
    value = ffixtures.fixture(pages)
    def add(doc):
        page = doc[0]
        for index, name in enumerate(customer.FIELDS):
            y = 120 + index * 30
            label = customer.LABELS[name][0]
            if combined:
                cfixtures.text(page, 24, y, label + " " + OLD[name], 10)
            else:
                cfixtures.text(page, 24, y, label, 10)
                cfixtures.text(page, 135, y, OLD[name], 10)
        cfixtures.text(page, 24, 270, "VIN: 1HGCM82633A004352 Odometer: 12345")
        cfixtures.text(page, 320, 270, "Estimator: DO NOT CHANGE")
    return ffixtures.modify(value, add)


def output_doc(file):
    return fitz.open(stream=base64.b64decode(file["base64"]), filetype="pdf")


def many_pages(count):
    value = ffixtures.fixture(1)
    def add(doc):
        for _ in range(count - 1):
            page = doc.new_page(width=612, height=792)
            cfixtures.text(page, 24, 200, "Protected continuation 123.45")
    value = ffixtures.modify(value, add)
    value = ffixtures.manual(value, {"x": 0, "y": 0, "width": .685, "height": .07})
    for entry in value["documents"][0]["selection"]["pages"][1:]:
        entry["rect"] = None
    return value


class CustomerDetailsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        os.environ.update({key: "" for key in DB_KEYS})
        os.environ["MAILROOM_ENABLED"] = "false"
        classic.native_runtime()

    def assert_originals_preserved(self, value, result):
        for source, output in zip(value["documents"], result["files"]):
            with output_doc(source) as before, output_doc(output) as after:
                suggestions = flexible.analyze({"documents": [{key: source[key] for key in ("id", "filename", "base64")}]})["documents"][0]["suggestions"]
                receipt = next(entry for entry in result["report"]["customerDetails"] if entry["id"] == source["id"])
                for page, saved, selection in zip(before, after, suggestions):
                    masks = [flexible.absolute(page, selection["rect"])] if selection["rect"] else []
                    for field in receipt["fields"]:
                        if field["placement"] == "existing" and field["page"] == page.number + 1:
                            masks.append(customer.candidate(before, field["name"])["mask"])
                    flexible.verify_snapshot(saved, flexible.masks_snapshot(page, masks), masks)
                    self.assertEqual(flexible.geometry(page), flexible.geometry(saved))
                self.assertEqual(len(after), len(before) + receipt["addedPages"])
                self.assertEqual(output["pages"], len(after))
            self.assertEqual(classic.digest(base64.b64decode(output["base64"])), output["sha256"])

    def test_five_isolated_native_edits_and_combined_spans(self):
        for combined in (False, True):
            value = slots(combined=combined)
            original = copy.deepcopy(value)
            item = value["documents"][0]
            analysis = flexible.analyze(value)["documents"][0]
            self.assertEqual(analysis["customerFields"], OLD)
            item["customerDetails"] = request_details(item)
            result = flexible.transform(value)
            self.assertEqual(original["documents"][0]["base64"], item["base64"])
            receipt = result["report"]["customerDetails"][0]
            self.assertEqual(receipt["addedPages"], 0)
            self.assertEqual([field["name"] for field in receipt["fields"]], list(customer.FIELDS))
            self.assertTrue(all(field["placement"] == "existing" and field["page"] == 1 for field in receipt["fields"]))
            self.assert_originals_preserved(value, result)
            with output_doc(result["files"][0]) as doc:
                for name in customer.FIELDS:
                    self.assertIn(VALUES[name], doc[0].get_text())
                    self.assertNotIn(OLD[name], doc[0].get_text())
                    self.assertIn(customer.LABELS[name][0], doc[0].get_text())
                for token in ("SYN-1234", "123.45", "42.00", "77.77", "VIN: 1HGCM82633A004352", "DO NOT CHANGE"):
                    self.assertIn(token, doc[0].get_text())
            self.assertEqual(result, flexible.transform(copy.deepcopy(value)))

    def test_absent_five_controls_fallback_page_and_original_exact(self):
        value = ffixtures.fixture(1)
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        self.assertNotIn("customerFields", flexible.analyze(value)["documents"][0])
        result = flexible.transform(value)
        receipt = result["report"]["customerDetails"][0]
        self.assertEqual(receipt["addedPages"], 1)
        self.assertTrue(all(field["placement"] == "details-page" and field["page"] == 2 for field in receipt["fields"]))
        self.assert_originals_preserved(value, result)
        with output_doc(result["files"][0]) as doc:
            self.assertEqual(doc[-1].rect, fitz.Rect(0, 0, 612, 792))
            text = doc[-1].get_text()
            self.assertIn("Customer & Insurance Details", text)
            self.assertIn("Handler-reviewed updates apply to this Whip copy.", text)
            self.assertIn("Original source detail remains shown", text)
            self.assertIn(receipt["sourceSha256"], text)
            for name in customer.FIELDS:
                self.assertIn(customer.DISPLAY[name] + ":", text)
                self.assertIn(VALUES[name], text)
            self.assertEqual(len(doc[-1].get_images()), 0)
            self.assertEqual(len(doc[-1].get_drawings()), 1)
        self.assertEqual(result, flexible.transform(value))

    def test_ambiguous_overflow_and_unsafe_slots_fallback_not_rejection(self):
        base = slots()
        changes = [lambda d: cfixtures.text(d[0], 24, 290, "Customer: Duplicate Value", 10),
                   lambda d: cfixtures.picture(d[0], fitz.Rect(134, 109, 190, 125), 90),
                   lambda d: d[0].draw_line((134, 117), (210, 117), color=(0, 0, 0), width=1)]
        for change in changes:
            value = ffixtures.modify(base, change)
            item = value["documents"][0]
            item["customerDetails"] = request_details(item)
            result = flexible.transform(value)
            receipt = result["report"]["customerDetails"][0]
            self.assertEqual(receipt["fields"][0]["placement"], "details-page")
            self.assertEqual(receipt["addedPages"], 1)
            self.assert_originals_preserved(value, result)
        value = copy.deepcopy(base)
        item = value["documents"][0]
        long = {**VALUES, "customerName": "W" * 120, "customerPhone": "9" * 40}
        item["customerDetails"] = request_details(item, long)
        result = flexible.transform(value)
        self.assertEqual(result["report"]["customerDetails"][0]["addedPages"], 1)
        with output_doc(result["files"][0]) as doc:
            self.assertIn(OLD["customerName"], doc[0].get_text())
            joined = "".join(span["text"] for span in classic.spans(doc[-1]))
            self.assertIn("W" * 120, joined)
            self.assertIn("9" * 40, joined)
            self.assertNotIn(VALUES["adjusterName"], doc[-1].get_text())
        self.assert_originals_preserved(value, result)

    def test_estimator_billing_bare_phone_not_customer_or_adjuster_slots(self):
        value = ffixtures.modify(ffixtures.fixture(1), lambda d: (
            cfixtures.text(d[0], 24, 120, "Estimator: Not Adjuster", 10),
            cfixtures.text(d[0], 24, 140, "Insurance Total $: 123.45", 10),
            cfixtures.text(d[0], 24, 180, "Customer Total $: 42.00", 10),
            cfixtures.text(d[0], 24, 220, "(301) 762-2195", 10),
            cfixtures.text(d[0], 24, 260, "Comments: Customer: keep me", 10)))
        self.assertNotIn("customerFields", flexible.analyze(value)["documents"][0])
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        result = flexible.transform(value)
        self.assertTrue(all(field["placement"] == "details-page" for field in result["report"]["customerDetails"][0]["fields"]))
        self.assert_originals_preserved(value, result)

    def test_hidden_duplicate_embedded_and_multifield_rows_fallback(self):
        base = slots()
        changes = [lambda d: d[0].insert_text((350, 120), "Unrelated", fontsize=10),
                   lambda d: d[0].insert_text((24, 290), "Comments: Customer: Duplicate", fontsize=10),
                   lambda d: d[0].insert_text((24, 290), "Customer:No separator", fontsize=10),
                   lambda d: d[0].insert_text((24, 290), "Customer: Invisible", fontsize=10, render_mode=3)]
        for change in changes:
            value = ffixtures.modify(base, change)
            item = value["documents"][0]
            item["customerDetails"] = request_details(item, {"customerName": "New Name"})
            result = flexible.transform(value)
            self.assertEqual(result["report"]["customerDetails"][0]["fields"][0]["placement"], "details-page")
            self.assert_originals_preserved(value, result)
        def hidden(doc):
            cfixtures.remove_text(doc, 0, OLD["customerName"], fill=None)
            doc[0].insert_text((135, 120), OLD["customerName"], fontsize=10, render_mode=3)
        value = ffixtures.modify(base, hidden)
        self.assertNotIn("customerName", flexible.analyze(value)["documents"][0].get("customerFields", {}))
        item = value["documents"][0]
        item["customerDetails"] = request_details(item, {"customerName": "New Name"})
        self.assertEqual(flexible.transform(value)["report"]["customerDetails"][0]["fields"][0]["placement"], "details-page")

    def test_blank_preserves_omitted_fields_unknown_and_invalid_text_fail_before_edits(self):
        base = slots()
        item = base["documents"][0]
        item["customerDetails"] = request_details(item, {"customerName": "New Name", "customerPhone": "   "})
        result = flexible.transform(base)
        self.assertEqual(len(result["report"]["customerDetails"][0]["fields"]), 1)
        with output_doc(result["files"][0]) as doc:
            self.assertIn(OLD["customerPhone"], doc[0].get_text())
            self.assertIn(OLD["insuranceCompany"], doc[0].get_text())
        cases = []
        for invalid in ("x\n", "x\t", "x\x00", "x\x7f", "NonASCII é", "W" * 121, 1, None):
            value = copy.deepcopy(base); value["documents"][0]["customerDetails"]["values"]["customerName"] = invalid; cases.append(value)
        for values in ({}, {"customerName": ""}, {"customerName": " "}, {"customerPhone": "9" * 41}, {"unknown": "Name"}):
            value = copy.deepcopy(base); value["documents"][0]["customerDetails"]["values"] = values; cases.append(value)
        for change in (lambda request: request.update(sourceSha256="0" * 64), lambda request: request.update(reviewed=False),
                       lambda request: request.update(clear=True), lambda request: request.pop("reviewed"),
                       lambda request: request.update(sourceSha256=123)):
            value = copy.deepcopy(base); change(value["documents"][0]["customerDetails"]); cases.append(value)
        for value in cases:
            with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
                with self.assertRaises(classic.Unsupported):
                    flexible.transform(value)

    def test_naming_only_mixed_documents_receipts_and_source_bound_hashes(self):
        value = slots()
        value["documents"].append({**ffixtures.fixture(1)["documents"][0], "id": "independent", "filename": "B" * 176 + ".pdf"})
        first, second = value["documents"]
        first["customerDetails"] = request_details(first, {"customerName": "New Name"})
        second["naming"] = request_naming(second, "-._A / B_._-", "AB123456")
        result = flexible.transform(value)
        receipts = result["report"]["customerDetails"]
        self.assertEqual([r["id"] for r in receipts], ["parts", "independent"])
        self.assertEqual(receipts[1]["fields"], [])
        self.assertEqual(receipts[1]["addedPages"], 0)
        self.assertEqual(receipts[1]["naming"], {"lastName": "-._A / B_._-", "vin8": "AB123456"})
        self.assertEqual(result["files"][0]["filename"], "PartsList - Whip.pdf")
        self.assertEqual(len(result["files"][1]["filename"]), 180)
        self.assertTrue(result["files"][1]["filename"].startswith("A_B_AB123456 - "))
        self.assert_originals_preserved(value, result)
        self.assertEqual(result, flexible.transform(value))
        first["customerDetails"]["sourceSha256"] = second["naming"]["sourceSha256"]
        with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
            with self.assertRaisesRegex(classic.Unsupported, "Source hash changed"):
                flexible.transform(value)

    def test_naming_validation_no_vin_body_edit_and_naming_for_all_receipts(self):
        value = slots()
        item = value["documents"][0]
        item["naming"] = request_naming(item)
        result = flexible.transform(value)
        self.assertEqual(result["files"][0]["filename"], "O_Neil_Review_3A004352 - PartsList - Whip.pdf")
        self.assertEqual(result["report"]["customerDetails"][0]["fields"], [])
        self.assertEqual(result["report"]["customerDetails"][0]["addedPages"], 0)
        with output_doc(result["files"][0]) as doc:
            self.assertIn("VIN: 1HGCM82633A004352", doc[0].get_text())
        for key, invalid in (("lastName", "._- /"), ("lastName", "L" * 61), ("lastName", ""), ("lastName", "é"),
                             ("vin", "abcdefgh"), ("vin", "ABCDIOQ1"), ("vin", "ABC1234"), ("vin", "A" * 18),
                             ("reviewed", False), ("sourceSha256", "0" * 64), ("unknown", True)):
            request = copy.deepcopy(value); request["documents"][0]["naming"][key] = invalid
            with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
                with self.assertRaises(classic.Unsupported): flexible.transform(request)

    def test_maximum_text_fallback_single_page_and_final_page_bounds_atomic(self):
        value = ffixtures.fixture(1)
        item = value["documents"][0]
        maximum = {name: "W" * customer.LIMITS[name] for name in customer.FIELDS}
        item["customerDetails"] = request_details(item, maximum)
        result = flexible.transform(value)
        self.assertEqual(result["files"][0]["pages"], 2)
        with output_doc(result["files"][0]) as doc:
            self.assertTrue(all(flexible.inside(char[1:5], doc[-1].rect) for char in flexible.native_chars(doc[-1])))
        value = many_pages(150)
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
            with self.assertRaisesRegex(classic.Unsupported, "Combined final PDFs exceed 150"):
                flexible.transform(value)
        value = many_pages(149)
        item = value["documents"][0]
        item["customerDetails"] = request_details(item, {"customerName": "W" * 120})
        result = flexible.transform(value)
        self.assertEqual(result["files"][0]["pages"], 150)

    def test_complete_punctuation_and_spaces_are_not_trimmed_on_details_page(self):
        value = ffixtures.fixture(1)
        item = value["documents"][0]
        text = "  A  B  [C] \\ / ' \" ~ !#$%&()*+,-.:;<=>?@^_`{|}  "
        item["customerDetails"] = request_details(item, {"customerName": text})
        result = flexible.transform(value)
        with output_doc(result["files"][0]) as doc:
            self.assertIn(text, doc[-1].get_text())
        self.assertEqual(result["report"]["customerDetails"][0]["fields"][0]["value"], text)

    def test_all_documents_preflight_before_first_customer_modification(self):
        value = slots()
        first = value["documents"][0]
        first["customerDetails"] = request_details(first)
        value["documents"].append({**ffixtures.fixture(1)["documents"][0], "id": "later"})
        second = value["documents"][1]
        second["customerDetails"] = request_details(second)
        second["customerDetails"]["values"]["adjusterPhone"] = "9" * 41
        with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
            with self.assertRaises(classic.Unsupported): flexible.transform(value)
        second["customerDetails"]["values"]["adjusterPhone"] = "555-0100"
        with mock.patch.object(customer, "detail_page", side_effect=classic.Unsupported("preflight failure")), mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
            with self.assertRaisesRegex(classic.Unsupported, "preflight failure"): flexible.transform(value)

    def test_combined_header_customer_masks_do_not_authorize_unreviewed_values(self):
        value = slots()
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        value = ffixtures.manual(value, {"x": 0, "y": 0, "width": .685, "height": .07})
        result = flexible.transform(value)
        self.assert_originals_preserved(value, result)
        # A broader company selection cannot borrow customer authorization to
        # silently delete the original label or unreviewed identity glyphs.
        value["documents"][0]["selection"]["pages"][0]["rect"]["height"] = .24
        with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit")):
            with self.assertRaisesRegex(classic.Unsupported, "protected billing, warranty or body"):
                flexible.transform(value)

    def test_appended_snapshot_and_complete_existing_value_tampering_rejected(self):
        value = ffixtures.fixture(1)
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        original_append = customer.append
        def tamper(doc, extension):
            original_append(doc, extension)
            cfixtures.text(doc[-1], 30, 730, "TAMPER 999.99")
        with mock.patch.object(customer, "append", side_effect=tamper):
            with self.assertRaisesRegex(classic.Unsupported, "count changed"): flexible.transform(value)
        value = slots()
        item = value["documents"][0]
        item["customerDetails"] = request_details(item)
        with mock.patch.object(customer, "insert_existing", return_value=None):
            with self.assertRaisesRegex(classic.Unsupported, "Complete reviewed customer detail"):
                flexible.transform(value)

    def test_classic_source_bound_extension_after_legacy_preserves_static_content(self):
        for make in (cfixtures.fixture, cfixtures.compact_fixture):
            value = make()
            baseline = classic.transform(value)
            value["customerDetails"] = {"estimate": request_details(value["estimate"]), "imageReport": request_details(value["imageReport"])}
            value["naming"] = {"estimate": request_naming(value["estimate"], "Smith", "AB123456")}
            original = copy.deepcopy(value)
            result = classic.transform(value)
            self.assertEqual(value, original)
            self.assertEqual([entry["id"] for entry in result["report"]["customerDetails"]], ["estimate", "imageReport"])
            self.assertEqual(result["report"]["originals"], baseline["report"]["originals"])
            self.assertEqual(result["report"]["removed"], baseline["report"]["removed"])
            self.assertEqual(result["files"][0]["filename"], "Smith_AB123456 - estimate - Whip.pdf")
            self.assertEqual(result["files"][1]["filename"], baseline["files"][1]["filename"])
            for old_file, file, receipt in zip(baseline["files"], result["files"], result["report"]["customerDetails"]):
                with output_doc(old_file) as before, output_doc(file) as after:
                    for page, saved in zip(before, after):
                        masks = [customer.candidate(before, field["name"])["mask"] for field in receipt["fields"]
                                 if field["placement"] == "existing" and field["page"] == page.number + 1]
                        flexible.verify_snapshot(saved, flexible.masks_snapshot(page, masks), masks)
                        self.assertEqual(flexible.geometry(page), flexible.geometry(saved))
                    self.assertEqual(len(after), len(before) + 1)
                    self.assertIn("Customer & Insurance Details", after[-1].get_text())
            self.assertEqual(result, classic.transform(value))

    def test_classic_naming_only_unchanged_other_document_and_strict_optional_validation(self):
        value = cfixtures.fixture()
        value["estimate"]["filename"] = "S" * 176 + ".pdf"
        baseline = classic.transform(value)
        self.assertEqual(len(baseline["files"][0]["filename"]), 187)
        value["naming"] = {"estimate": request_naming(value["estimate"], "Smith", "AB123456")}
        result = classic.transform(value)
        self.assertEqual(len(result["files"][0]["filename"]), 180)
        self.assertEqual(result["files"][1], baseline["files"][1])
        self.assertTrue(all(entry["addedPages"] == 0 and entry["fields"] == [] for entry in result["report"]["customerDetails"]))
        for invalid in ({"bad": {}}, {"imageReport": request_naming(value["estimate"])}, None):
            request = copy.deepcopy(value); request["naming"] = invalid
            with mock.patch.object(classic, "apply", side_effect=AssertionError("must not edit")):
                with self.assertRaises(classic.Unsupported): classic.transform(request)

    def test_classic_single_value_source_equivalence_all_five_in_place(self):
        value = cfixtures.fixture()
        def add(doc):
            cfixtures.remove_text(doc, 0, "Customer:", fill=None)
            cfixtures.remove_text(doc, 0, "Morgan Example", fill=None)
            for index, name in enumerate(customer.FIELDS):
                # The legacy header/billing edits do not own these isolated rows.
                cfixtures.text(doc[1], 24, 160 + index * 30, customer.LABELS[name][0] + " " + OLD[name], 10)
        value = cfixtures.modify(value, "estimate", add)
        value["customerDetails"] = {"estimate": request_details(value["estimate"])}
        result = classic.transform(value)
        receipt = result["report"]["customerDetails"][0]
        self.assertEqual(receipt["addedPages"], 0)
        self.assertTrue(all(field["placement"] == "existing" and field["page"] == 2 for field in receipt["fields"]))
        with output_doc(result["files"][0]) as doc:
            self.assertEqual(len(doc), 2)
            for name in customer.FIELDS:
                self.assertIn(VALUES[name], doc[1].get_text())
                self.assertNotIn(OLD[name], doc[1].get_text())
            self.assertIn("Grand Total 483.45 Net Total 483.45", doc[1].get_text())
        self.assertEqual(result, classic.transform(value))

    def test_classic_strict_original_and_static_preflight_and_combined_final_limit(self):
        value = cfixtures.fixture()
        value["customerDetails"] = {"estimate": request_details(value["estimate"])}
        with mock.patch.object(flexible, "MAX_PAGES", 4), mock.patch.object(flexible, "apply", side_effect=AssertionError("no customer edits before all preflights")):
            with self.assertRaisesRegex(classic.Unsupported, "Combined final PDFs exceed 150"):
                classic.transform(value)
        # URI dictionary payloads were outside the old classic ACTIVE regex;
        # an optional extension requires the stricter original-input gate.
        unsafe = cfixtures.modify(value, "imageReport", lambda d: d.xref_set_key(d.pdf_catalog(), "Unsafe", "<< /URI (https://invalid.test) >>"))
        with mock.patch.object(classic, "apply", side_effect=AssertionError("must not edit unsafe original")):
            with self.assertRaisesRegex(classic.Unsupported, "Active payloads"):
                classic.transform(unsafe)
        files, settings, _, _ = classic.validate_input(value)
        baseline = classic.transform({key: field for key, field in value.items() if key != "customerDetails"})
        with output_doc(baseline["files"][1]) as doc:
            doc.xref_set_key(doc.pdf_catalog(), "Unsafe", "<< /URI (https://invalid.test) >>")
            baseline["files"][1]["base64"] = base64.b64encode(doc.tobytes(no_new_id=True)).decode()
        with mock.patch.object(flexible, "apply", side_effect=AssertionError("must not edit unsafe static PDF")):
            with self.assertRaisesRegex(classic.Unsupported, "Active payloads"):
                customer.classic_transform(value, files, settings, lambda _: baseline)

    def test_no_detail_e8fa0c45_byte_parity_fresh_native_subprocess(self):
        root = pathlib.Path(__file__).resolve().parents[2]
        with tempfile.TemporaryDirectory() as directory:
            for name in ("estimate_header_swap.py", "pdf_header_swap.py"):
                run = subprocess.run(["git", "show", "e8fa0c45:server/pdf/" + name], cwd=root, capture_output=True, env=ENV, check=True)
                pathlib.Path(directory, name).write_bytes(run.stdout)
            for module, filename, value in ((flexible, "pdf_header_swap.py", ffixtures.fixture(1)),
                                            (classic, "estimate_header_swap.py", cfixtures.fixture())):
                request = {"operation": "transform", **value} if module is flexible else value
                run = subprocess.run([sys.executable, str(pathlib.Path(directory, filename))], input=json.dumps(request),
                                     text=True, capture_output=True, env=ENV, timeout=45, check=True)
                self.assertEqual(json.loads(run.stdout), module.transform(value))
                self.assertEqual(module.transform(value), module.transform(copy.deepcopy(value)))
            for module, value in ((flexible, slots()), (classic, cfixtures.fixture())):
                if module is flexible:
                    item = value["documents"][0]; item["customerDetails"] = request_details(item)
                    request = {"operation": "transform", **value}
                else:
                    value["customerDetails"] = {"estimate": request_details(value["estimate"])}
                    request = value
                run = subprocess.run([sys.executable, module.__file__], input=json.dumps(request), text=True, capture_output=True, env=ENV, timeout=45)
                self.assertEqual(run.returncode, 0, run.stderr)
                self.assertEqual(json.loads(run.stdout), module.transform(value))


if __name__ == "__main__":
    unittest.main()
