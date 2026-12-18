import React, { useEffect, useRef, useState } from "react";
import { FileCheck2, Loader2, Upload } from "lucide-react";
import { z } from "zod";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import DocgenPdfPreview, {
  type DocgenPdfPreviewProps,
} from "@/components/DocgenPdfPreview";
import PdfCustomerDetails, {
  restoreCustomerEdits,
  customerScalarDraft,
  customerReady,
  customerPayload,
  validateCustomerReceipts,
  CustomerReceiptSummary,
  type CustomerEdits,
} from "./PdfCustomerDetails";
import {
  pdfCustomerFilename,
  pdfCustomerCombinedFilename,
} from "@shared/pdfCustomerDetails";
import { downloadReceipt } from "@/lib/receiptBrowser";
import { downloadSubroBytes as downloadHeaderBytes } from "@/lib/subroDownload";
import {
  defaultEstimateHeaderSettings,
  estimateHeaderSettingsSchema,
  estimateHeaderSwapInputSchema,
  estimateHeaderSwapOutputSchema,
  isCanonicalEstimatePdfBase64,
  ESTIMATE_HEADER_MAX_PDF_BYTES,
  ESTIMATE_HEADER_MAX_TOTAL_BYTES,
  ESTIMATE_HEADER_MAX_OUTPUT_BYTES,
  type EstimateHeaderSettings,
  type EstimateHeaderSwapInput,
  type EstimateHeaderSwapOutput,
} from "@shared/estimateHeaderSwap";

type Kind = "estimate" | "imageReport";
type Source = {
  filename: string;
  base64: string;
  size: number;
  sha256: string;
  url: string;
};
type ClaimState = {
  override: string;
  extracted: { value: string; estimate: Source; imageReport: Source } | null;
  origin: string;
};
type OutputFile = EstimateHeaderSwapOutput["files"][number] & { url: string };
type Result = {
  input: EstimateHeaderSwapInput;
  report: EstimateHeaderSwapOutput["report"];
  files: OutputFile[];
  revision: number;
};
const savedFileSchema = estimateHeaderSwapOutputSchema.shape.files.element
  .omit({ base64: true })
  .extend({ url: z.string().min(1) });
const openedSwapSchema = z.object({
  files: z.array(savedFileSchema).length(2),
  originals: z
    .array(
      estimateHeaderSwapOutputSchema.shape.report.shape.originals.element.extend(
        { url: z.string().min(1) }
      )
    )
    .length(2),
  report: estimateHeaderSwapOutputSchema.shape.report,
});
type OpenedSwap = Omit<z.infer<typeof openedSwapSchema>, "files"> & {
  id: number;
  files: (z.infer<typeof savedFileSchema> & { base64: string })[];
};

/** The server must re-transform and match these hashes before storing originals + outputs. */
export type EstimateHeaderSwapSaveRequest = {
  input: EstimateHeaderSwapInput;
  reviewed: true;
  expectedHashes: { estimate: string; imageReport: string };
};
export type EstimateHeaderSwapProps = {
  /** Only the scalar override is restored; PDFs, review, and output never enter drafts. */
  initialDraft?: Record<string, unknown>;
  onDraftChange?: (draft: Record<string, string>) => void;
};

/** Keep native rendering callbacks stable while binding them to this exact proof. */
function HeaderPdfPreview<Proof>({
  proof,
  proofKey,
  onProof,
  ...props
}: DocgenPdfPreviewProps & {
  proof: Proof;
  proofKey: string;
  onProof: (proof: Proof, key: string, failed: boolean) => void;
}) {
  const rendered = React.useCallback(
    () => onProof(proof, proofKey, false),
    [onProof, proof, proofKey]
  );
  const failed = React.useCallback(
    () => onProof(proof, proofKey, true),
    [onProof, proof, proofKey]
  );
  return (
    <DocgenPdfPreview
      {...props}
      onFirstPageRendered={rendered}
      onPreviewError={failed}
    />
  );
}

const labels: Record<Kind, string> = {
  estimate: "Estimate",
  imageReport: "Image report",
};
type SettingField =
  | Exclude<keyof EstimateHeaderSettings, "logoEnabled" | "addressLines">
  | "addressLine1"
  | "addressLine2";
const settingFields: [SettingField, string][] = [
  ["companyName", "Company name"],
  ["addressLine1", "Address line 1"],
  ["addressLine2", "Address line 2"],
  ["phone", "Phone"],
  ["supplementLine", "Supplement line"],
];
const inputClass =
  "mt-1 block min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const kinds: Kind[] = ["estimate", "imageReport"];
const pdfFilename = (name: string) =>
  `${name.replace(/\.pdf$/i, "")} - Whip.pdf`;
const sizeLabel = (bytes: number) =>
  `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
const message = (failure: unknown, fallback: string) =>
  failure instanceof Error ? failure.message : fallback;

const defaultClaimHelp =
  "Leave blank to use the Claim: field on the estimate’s first page.";

function bytesFromBase64(
  base64: string,
  maxBytes = ESTIMATE_HEADER_MAX_PDF_BYTES
): Uint8Array<ArrayBuffer> {
  if (
    !base64 ||
    base64.length > Math.ceil(maxBytes / 3) * 4 ||
    !isCanonicalEstimatePdfBase64(base64)
  )
    throw new Error(
      "The returned PDF encoding is invalid. No output is available."
    );
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++)
    bytes[index] = binary.charCodeAt(index);
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-")
    throw new Error(
      "Choose an original PDF, not a renamed file. No output is available."
    );
  return bytes;
}
async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle)
    throw new Error(
      "Integrity checks need a secure browser connection. Open Claims Desk over HTTPS and retry."
    );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), value =>
    value.toString(16).padStart(2, "0")
  ).join("");
}
function readBase64(file: File, readers: Set<FileReader>) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    readers.add(reader);
    const finish = () => readers.delete(reader);
    reader.onerror = () => {
      finish();
      reject(
        new Error(
          "This PDF could not be read. Your previously selected originals are unchanged."
        )
      );
    };
    reader.onabort = () => {
      finish();
      reject(new Error("PDF reading was canceled."));
    };
    reader.onload = () => {
      finish();
      const result = reader.result;
      if (typeof result !== "string" || !result.includes(";base64,")) {
        reject(new Error("This PDF could not be encoded."));
        return;
      }
      resolve(result.slice(result.indexOf(";base64,") + 8));
    };
    reader.readAsDataURL(file);
  });
}

export default function EstimateHeaderSwap({
  initialDraft,
  onDraftChange,
}: EstimateHeaderSwapProps) {
  // Protected settings, transformation, and claim-file procedures; no external submission.
  const settingsQuery = trpc.docgen.estimateHeaderSettings.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const settingsMutation = trpc.docgen.saveEstimateHeaderSettings.useMutation();
  const transformMutation = trpc.docgen.swapEstimateHeaders.useMutation();
  const saveMutation = trpc.docgen.saveEstimateHeaderSwap.useMutation({
    retry: false,
  });
  const openMutation = trpc.docgen.openEstimateHeaderSwap.useMutation({
    retry: false,
  });
  const [showSaved, setShowSaved] = useState(false);
  const savedQuery = trpc.docgen.savedEstimateHeaderSwaps.useQuery(undefined, {
    enabled: showSaved,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const canEditSettings = settingsQuery.data?.canEdit === true;
  const [savedId, setSavedId] = useState(() => {
    const value = Number(initialDraft?.savedHeaderSwapId);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  });
  const initialSavedId = useRef(savedId);
  const [opened, setOpened] = useState<OpenedSwap | null>(null);
  const openedRef = useRef<OpenedSwap | null>(null);
  const openEpoch = useRef(0);
  const savedReviewEpoch = useRef(0);
  const savedReadyRef = useRef(false);
  const fetches = useRef(new Set<AbortController>());
  const [opening, setOpening] = useState(false);
  const [savedError, setSavedError] = useState("");
  const [savedRendered, setSavedRendered] = useState<string[]>([]);
  const [savedReviewed, setSavedReviewed] = useState(false);
  const [savedFailed, setSavedFailed] = useState<string[]>([]);
  const [settings, setSettings] = useState<EstimateHeaderSettings>({
    ...defaultEstimateHeaderSettings,
  });
  const [settingsDirty, setSettingsDirty] = useState(false);
  const settingsTouched = useRef(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsNotice, setSettingsNotice] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const settingsLock = useRef(false);
  const [documentTitle, setDocumentTitle] = useState(() =>
    typeof initialDraft?.documentTitle === "string" &&
    initialDraft.documentTitle.length <= 80
      ? initialDraft.documentTitle
      : ""
  );
  const [claim, setClaim] = useState<ClaimState>(() => {
    const override =
      typeof initialDraft?.claimNumber === "string" &&
      initialDraft.claimNumber.length <= 60
        ? initialDraft.claimNumber
        : "";
    return {
      override,
      extracted: null,
      origin: override.trim()
        ? "Your saved override is retained. Transform and review it with the selected originals."
        : defaultClaimHelp,
    };
  });
  const [customer, setCustomer] = useState<Record<Kind, CustomerEdits>>(() => ({
    estimate: restoreCustomerEdits(initialDraft, "estimateCustomer"),
    imageReport: restoreCustomerEdits(initialDraft, "imageReportCustomer"),
  }));
  const customerRef = useRef(customer);
  const updateCustomer = (kind: Kind, edits: CustomerEdits) => {
    customerRef.current = { ...customerRef.current, [kind]: edits };
    setCustomer(customerRef.current);
  };
  const [sources, setSources] = useState<Partial<Record<Kind, Source>>>({});
  const sourceRef = useRef<Partial<Record<Kind, Source>>>({});
  // Extraction belongs only to these exact source objects, never to a scalar draft.
  const claimNumber =
    claim.override ||
    (claim.extracted &&
    claim.extracted.estimate === sources.estimate &&
    claim.extracted.imageReport === sources.imageReport
      ? claim.extracted.value
      : "");
  const [reading, setReading] = useState<Partial<Record<Kind, boolean>>>({});
  const epochs = useRef<Record<Kind, number>>({ estimate: 0, imageReport: 0 });
  const readers = useRef(new Set<FileReader>());
  const [result, setResult] = useState<Result | null>(null);
  const resultRef = useRef<Result | null>(null);
  const [rendered, setRendered] = useState<string[]>([]);
  const [previewFailed, setPreviewFailed] = useState<string[]>([]);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [combining, setCombining] = useState(false);
  const combineLock = useRef(false);
  const downloadReadyRef = useRef(false);
  const flight = useRef(false);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [saved, setSaved] = useState(false);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const mounted = useRef(true);
  const urls = useRef(new Set<string>());
  const draftCallback = useRef(onDraftChange);
  draftCallback.current = onDraftChange;

  const makeUrl = (bytes: Uint8Array<ArrayBuffer>) => {
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/pdf" })
    );
    urls.current.add(url);
    return url;
  };
  const revoke = (url: string) => {
    URL.revokeObjectURL(url);
    urls.current.delete(url);
  };
  const invalidate = () => {
    revision.current++;
    downloadReadyRef.current = false;
    resultRef.current?.files.forEach(file => revoke(file.url));
    resultRef.current = null;
    setResult(null);
    setRendered([]);
    setPreviewFailed([]);
    setReviewed(false);
    setSaved(false);
    setError("");
    setSaveAttempted(false);
  };
  const retireSourceClaim = () => {
    setClaim(previous => ({
      ...previous,
      extracted: null,
      origin: previous.override.trim()
        ? "Your manual override is retained. Transform and review it with the selected originals."
        : defaultClaimHelp,
    }));
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
      epochs.current.estimate++;
      epochs.current.imageReport++;
      openEpoch.current++;
      fetches.current.forEach(controller => controller.abort());
      readers.current.forEach(reader => reader.abort());
      readers.current.clear();
      urls.current.forEach(url => URL.revokeObjectURL(url));
      urls.current.clear();
    };
  }, []);
  useEffect(() => {
    draftCallback.current?.({
      claimNumber: claim.override,
      ...(documentTitle.trim() ? { documentTitle } : {}),
      ...(savedId ? { savedHeaderSwapId: String(savedId) } : {}),
      ...customerScalarDraft(customer.estimate, "estimateCustomer"),
      ...customerScalarDraft(customer.imageReport, "imageReportCustomer"),
    });
  }, [claim.override, documentTitle, savedId, customer]);
  useEffect(() => {
    if (!settingsQuery.data || settingsTouched.current) return;
    const parsed = estimateHeaderSettingsSchema.safeParse(
      settingsQuery.data.settings
    );
    if (!parsed.success) {
      setSettingsError(
        "The saved header settings are invalid. Ask an administrator to correct them before transforming."
      );
      return;
    }
    invalidate();
    setSettings(parsed.data);
    setSettingsDirty(false);
    setSettingsError("");
    // A protected settings refresh invalidates any prior output, not uploaded originals.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsQuery.data]);

  async function choose(kind: Kind, files: File[]) {
    if (saveLock.current) return;
    invalidate();
    updateCustomer(kind, {
      ...customerRef.current[kind],
      confirmation: undefined,
    });
    const ownEpoch = ++epochs.current[kind];
    setReading(previous => ({ ...previous, [kind]: false }));
    const file = files[0];
    if (
      files.length !== 1 ||
      !file ||
      !/^[^/\\\x00-\x1f\x7f]+\.pdf$/i.test(file.name) ||
      file.name.length > 180 ||
      (file.type !== "" && file.type !== "application/pdf") ||
      file.size < 8 ||
      file.size > ESTIMATE_HEADER_MAX_PDF_BYTES
    ) {
      setError(
        "Choose exactly one original PDF per slot, up to 20 MiB. Paths, renamed images, empty files and multiple-file drops are not accepted; existing originals are retained."
      );
      return;
    }
    const other =
      sourceRef.current[kind === "estimate" ? "imageReport" : "estimate"];
    if (file.size + (other?.size ?? 0) > ESTIMATE_HEADER_MAX_TOTAL_BYTES) {
      setError(
        "The two original PDFs must total no more than 30 MiB. Existing originals are retained."
      );
      return;
    }
    setReading(previous => ({ ...previous, [kind]: true }));
    const current = () => mounted.current && epochs.current[kind] === ownEpoch;
    try {
      const base64 = await readBase64(file, readers.current);
      const bytes = bytesFromBase64(base64);
      if (bytes.length !== file.size)
        throw new Error(
          "The original PDF size changed while reading. Select it again."
        );
      const hash = await sha256(bytes);
      if (!current()) return;
      const latestOther =
        sourceRef.current[kind === "estimate" ? "imageReport" : "estimate"];
      if (
        bytes.length + (latestOther?.size ?? 0) >
        ESTIMATE_HEADER_MAX_TOTAL_BYTES
      )
        throw new Error(
          "The two original PDFs must total no more than 30 MiB."
        );
      invalidate();
      const previous = sourceRef.current[kind];
      const source = {
        filename: file.name,
        base64,
        size: file.size,
        sha256: hash,
        url: makeUrl(bytes),
      };
      if (previous) revoke(previous.url);
      sourceRef.current = { ...sourceRef.current, [kind]: source };
      retireSourceClaim();
      setSources(sourceRef.current);
    } catch (failure) {
      if (current())
        setError(
          message(
            failure,
            "This PDF could not be read. Existing originals are retained."
          )
        );
    } finally {
      if (current()) setReading(previous => ({ ...previous, [kind]: false }));
    }
  }
  function clearSource(kind: Kind) {
    if (saveLock.current) return;
    epochs.current[kind]++;
    updateCustomer(kind, {
      ...customerRef.current[kind],
      confirmation: undefined,
    });
    invalidate();
    const previous = sourceRef.current[kind];
    if (previous) revoke(previous.url);
    const next = { ...sourceRef.current };
    delete next[kind];
    sourceRef.current = next;
    retireSourceClaim();
    setSources(next);
    setReading(previousReading => ({ ...previousReading, [kind]: false }));
  }
  async function transform() {
    if (
      flight.current ||
      saveLock.current ||
      Object.values(reading).some(Boolean) ||
      savingSettings
    )
      return;
    flight.current = true;
    setBusy(true);
    invalidate();
    const ownRevision = revision.current;
    const current = () => mounted.current && revision.current === ownRevision;
    try {
      const estimate = sourceRef.current.estimate,
        imageReport = sourceRef.current.imageReport;
      if (!estimate || !imageReport)
        throw new Error("Upload both original PDFs first.");
      if (settingsQuery.error || settingsError)
        throw new Error(
          "Resolve the header settings error before transforming."
        );
      if (
        !kinds.every(kind =>
          customerReady(
            customerRef.current[kind],
            sourceRef.current[kind]!.sha256
          )
        )
      )
        throw new Error(
          "Review and authorize the current customer details and filenames for each PDF before transforming."
        );
      const customerRequests = Object.fromEntries(
        kinds.map(kind => [
          kind,
          customerPayload(
            customerRef.current[kind],
            sourceRef.current[kind]!.sha256
          ),
        ])
      ) as Record<Kind, ReturnType<typeof customerPayload>>;
      const details = Object.fromEntries(
        kinds.flatMap(kind =>
          customerRequests[kind].customerDetails
            ? [[kind, customerRequests[kind].customerDetails]]
            : []
        )
      );
      const naming = Object.fromEntries(
        kinds.flatMap(kind =>
          customerRequests[kind].naming
            ? [[kind, customerRequests[kind].naming]]
            : []
        )
      );
      const input = estimateHeaderSwapInputSchema.parse({
        estimate: { filename: estimate.filename, base64: estimate.base64 },
        imageReport: {
          filename: imageReport.filename,
          base64: imageReport.base64,
        },
        ...(Object.keys(details).length ? { customerDetails: details } : {}),
        ...(Object.keys(naming).length ? { naming } : {}),
        ...(claim.override.trim()
          ? { claimNumber: claim.override.trim() }
          : {}),
        ...(documentTitle.trim()
          ? { documentTitle: documentTitle.trim() }
          : {}),
        settings,
      });
      const output = estimateHeaderSwapOutputSchema.parse(
        await transformMutation.mutateAsync(input)
      );
      if (!current()) return;
      if (
        output.report.numericVerified !== true ||
        output.report.photosVerified !== true
      )
        throw new Error(
          "Numbers or photos were not verified. No output is available."
        );
      const detected = output.report.claimNumber.trim();
      if (!detected || (input.claimNumber && detected !== input.claimNumber))
        throw new Error(
          "The returned claim number does not match the request. No output is available."
        );
      const originalByKind = { estimate, imageReport };
      const matchingOriginals = new Set<number>();
      for (const kind of kinds) {
        const source = originalByKind[kind];
        const index = output.report.originals.findIndex(
          (original, index) =>
            !matchingOriginals.has(index) &&
            original.filename === source.filename &&
            original.sha256 === source.sha256 &&
            original.size === source.size
        );
        if (index < 0)
          throw new Error(
            "The integrity record does not match the uploaded originals. No output is available."
          );
        matchingOriginals.add(index);
      }
      if (new Set(output.files.map(file => file.kind)).size !== 2)
        throw new Error(
          "Both transformed PDFs are required. No output is available."
        );
      const customerReceipts = validateCustomerReceipts(
        output.report.customerDetails,
        kinds.map(kind => ({
          id: kind,
          sourceSha256: originalByKind[kind].sha256,
          pages: output.report.originals.find(
            original =>
              original.sha256 === originalByKind[kind].sha256 &&
              original.filename === originalByKind[kind].filename
          )!.pages,
          outputPages: output.files.find(file => file.kind === kind)!.pages,
          expected: customerRequests[kind],
        })),
        true
      );
      const checked: {
        file: EstimateHeaderSwapOutput["files"][number];
        bytes: Uint8Array<ArrayBuffer>;
      }[] = [];
      for (const file of output.files) {
        const source = originalByKind[file.kind];
        const original = output.report.originals.find(
          original =>
            original.sha256 === source.sha256 &&
            original.filename === source.filename
        )!;
        if (
          file.filename !==
            (customerRequests[file.kind].naming
              ? pdfCustomerFilename({
                  filename: source.filename,
                  naming: customerRequests[file.kind].naming,
                })
              : pdfFilename(source.filename)) ||
          file.size > ESTIMATE_HEADER_MAX_OUTPUT_BYTES ||
          (file.kind === "imageReport"
            ? file.pages !==
              original.pages +
                (customerReceipts[kinds.indexOf(file.kind)]?.addedPages ?? 0)
            : file.pages >
                original.pages +
                  (customerReceipts[kinds.indexOf(file.kind)]?.addedPages ??
                    0) ||
              file.pages <=
                (customerReceipts[kinds.indexOf(file.kind)]?.addedPages ?? 0))
        )
          throw new Error(
            "The returned PDF name, size or page count is invalid. No output is available."
          );
        const bytes = bytesFromBase64(
          file.base64,
          ESTIMATE_HEADER_MAX_OUTPUT_BYTES
        );
        if (bytes.length !== file.size || (await sha256(bytes)) !== file.sha256)
          throw new Error(
            "The returned PDF failed its hash or size check. No output is available."
          );
        checked.push({ file, bytes });
      }
      if (!current()) return;
      const next: Result = {
        input,
        report: output.report,
        files: checked.map(({ file, bytes }) => ({
          ...file,
          url: makeUrl(bytes),
        })),
        revision: ownRevision,
      };
      resultRef.current = next;
      setResult(next);
      setRendered([]);
      setPreviewFailed([]);
      setReviewed(false);
      if (!input.claimNumber) {
        setClaim({
          override: "",
          extracted: { value: detected, estimate, imageReport },
          origin:
            "Read from the original estimate’s Claim: field. You can override it; changing it requires a new transformation.",
        });
      } else
        setClaim(previous => ({
          ...previous,
          extracted: null,
          origin:
            "Your override was applied. The estimator and Workfile ID remain unchanged.",
        }));
    } catch (failure) {
      if (current())
        setError(
          `${message(failure, "The header swap failed.")} Your originals and settings are retained. No partial output can be downloaded.`
        );
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const markPreview = React.useCallback(
    (snapshot: Result, key: string, failed: boolean) => {
      if (resultRef.current !== snapshot) return;
      if (failed) {
        downloadReadyRef.current = false;
        setPreviewFailed(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
        setRendered(previous =>
          previous.includes(key)
            ? previous.filter(value => value !== key)
            : previous
        );
        setReviewed(false);
      } else {
        setPreviewFailed(previous =>
          previous.includes(key)
            ? previous.filter(value => value !== key)
            : previous
        );
        setRendered(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
      }
    },
    []
  );
  const allPreviewsReady =
    !!result &&
    kinds.every(
      kind =>
        rendered.includes(`${kind}:before`) &&
        rendered.includes(`${kind}:after`)
    ) &&
    !previewFailed.length;
  const ready =
    !!result &&
    result === resultRef.current &&
    result.revision === revision.current &&
    allPreviewsReady &&
    reviewed &&
    !busy &&
    !saving;
  downloadReadyRef.current = ready;
  async function downloadCombined() {
    const snapshot = resultRef.current;
    if (!ready || !downloadReadyRef.current || !snapshot || combineLock.current)
      return;
    combineLock.current = true;
    setCombining(true);
    setError("");
    const isCurrent = () =>
      mounted.current &&
      downloadReadyRef.current &&
      resultRef.current === snapshot &&
      snapshot.revision === revision.current &&
      !saveLock.current;
    try {
      const { combineHeaderSwapPdfs } = await import(
        "@/lib/headerSwapCombined"
      );
      if (!isCurrent()) return;
      const estimate = snapshot.files.find(file => file.kind === "estimate")!;
      const imageReport = snapshot.files.find(
        file => file.kind === "imageReport"
      )!;
      const bytes = await combineHeaderSwapPdfs(
        bytesFromBase64(estimate.base64, ESTIMATE_HEADER_MAX_OUTPUT_BYTES),
        bytesFromBase64(imageReport.base64, ESTIMATE_HEADER_MAX_OUTPUT_BYTES)
      );
      if (!isCurrent()) return;
      downloadHeaderBytes(
        bytes,
        "application/pdf",
        snapshot.report.customerDetails?.some(receipt => receipt.naming)
          ? pdfCustomerCombinedFilename(snapshot.report.customerDetails)
          : `Whip_${snapshot.report.claimNumber.replace(/[^A-Za-z0-9._-]/g, "_")}_Estimate-and-Images.pdf`
      );
    } catch (failure) {
      if (isCurrent())
        setError(
          message(
            failure,
            "Could not combine the reviewed PDFs. Separate downloads remain available."
          )
        );
    } finally {
      combineLock.current = false;
      if (mounted.current) setCombining(false);
    }
  }
  async function save() {
    const snapshot = resultRef.current;
    if (!ready || !snapshot || saveAttempted || saveLock.current) return;
    saveLock.current = true;
    setSaveAttempted(true);
    setSaving(true);
    setError("");
    try {
      const response = await saveMutation.mutateAsync({
        input: snapshot.input,
        reviewed: true,
        expectedHashes: {
          estimate: snapshot.files.find(file => file.kind === "estimate")!
            .sha256,
          imageReport: snapshot.files.find(file => file.kind === "imageReport")!
            .sha256,
        },
      });
      if (mounted.current && resultRef.current === snapshot) {
        if (
          !Number.isSafeInteger(response.id) ||
          response.id <= 0 ||
          response.claimNumber !== snapshot.report.claimNumber ||
          response.status !== "saved_to_claims_desk"
        )
          throw new Error("The save confirmation was not valid.");
        setSaved(true);
        setSavedId(response.id);
        setShowSaved(true);
        void savedQuery.refetch();
      }
    } catch (failure) {
      if (mounted.current && resultRef.current === snapshot) {
        setError(
          `${message(failure, "The claim save could not be confirmed.")} Check Saved files before creating another save. There is no automatic retry; reviewed PDFs and originals are retained.`
        );
        setShowSaved(true);
      }
    } finally {
      saveLock.current = false;
      if (mounted.current) setSaving(false);
    }
  }
  async function saveSettings() {
    if (!canEditSettings || settingsLock.current || saveLock.current) return;
    settingsLock.current = true;
    setSavingSettings(true);
    setSettingsError("");
    setSettingsNotice("");
    const snapshot = settings;
    try {
      const parsed = estimateHeaderSettingsSchema.parse(snapshot);
      await settingsMutation.mutateAsync(parsed);
      if (!mounted.current) return;
      setSettingsDirty(false);
      setSettingsNotice("Header settings saved for future runs.");
    } catch (failure) {
      if (mounted.current)
        setSettingsError(
          message(
            failure,
            "Header settings could not be saved. Your edits are retained."
          )
        );
    } finally {
      settingsLock.current = false;
      if (mounted.current) setSavingSettings(false);
    }
  }
  async function fetchSavedBytes(
    file: { url: string; size: number; sha256: string },
    maxBytes: number,
    active: () => boolean
  ) {
    const url = new URL(file.url, window.location.origin);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      throw new Error("The saved PDF link is invalid.");
    const controller = new AbortController();
    fetches.current.add(controller);
    try {
      const response = await fetch(url.href, {
        credentials: "same-origin",
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error(
          "Saved PDF access expired or failed. Reopen the record."
        );
      const declared = response.headers.get("content-length");
      if (declared && Number(declared) !== file.size)
        throw new Error("Saved PDF size receipt mismatch.");
      const reader = response.body?.getReader();
      if (!reader) throw new Error("Saved PDF cannot be verified.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const chunk = await reader.read();
        if (!active()) {
          await reader.cancel();
          throw new Error("Saved PDF opening retired.");
        }
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > file.size || size > maxBytes) {
          await reader.cancel();
          throw new Error("Saved PDF exceeds the receipt size.");
        }
        chunks.push(chunk.value);
      }
      if (size !== file.size)
        throw new Error("Saved PDF size receipt mismatch.");
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      if (
        new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-" ||
        (await sha256(bytes)) !== file.sha256
      )
        throw new Error("Saved PDF hash verification failed.");
      return bytes;
    } finally {
      fetches.current.delete(controller);
    }
  }
  async function openSaved(id: number) {
    if (!Number.isSafeInteger(id) || id <= 0 || saveLock.current) return;
    const ownEpoch = ++openEpoch.current;
    savedReadyRef.current = false;
    savedReviewEpoch.current++;
    fetches.current.forEach(controller => controller.abort());
    openedRef.current?.files.forEach(file => revoke(file.url));
    openedRef.current?.originals.forEach(file => revoke(file.url));
    setShowSaved(true);
    setOpening(true);
    setSavedError("");
    setOpened(null);
    openedRef.current = null;
    setSavedRendered([]);
    setSavedFailed([]);
    setSavedReviewed(false);
    const active = () => mounted.current && openEpoch.current === ownEpoch;
    try {
      const response = openedSwapSchema.parse(
        await openMutation.mutateAsync({ id })
      );
      if (!active()) return;
      if (
        new Set(response.files.map(file => file.kind)).size !== 2 ||
        !response.report.claimNumber.trim() ||
        response.originals.reduce((sum, file) => sum + file.size, 0) >
          ESTIMATE_HEADER_MAX_TOTAL_BYTES ||
        response.files.reduce((sum, file) => sum + file.size, 0) >
          ESTIMATE_HEADER_MAX_OUTPUT_BYTES
      )
        throw new Error("The saved record is incomplete or exceeds limits.");
      const receipts = validateCustomerReceipts(
        response.report.customerDetails,
        kinds.map((kind, index) => ({
          id: kind,
          sourceSha256: response.report.originals[index].sha256,
          pages: response.report.originals[index].pages,
          outputPages: response.files.find(file => file.kind === kind)!.pages,
        }))
      );
      kinds.forEach((kind, index) => {
        const original = response.report.originals[index],
          stored = response.originals[index],
          file = response.files.find(file => file.kind === kind)!;
        const naming = receipts[index]?.naming;
        const expectedName = naming
          ? pdfCustomerFilename({
              filename: original.filename,
              naming: { lastName: naming.lastName, vin: naming.vin8 },
            })
          : pdfFilename(original.filename);
        const addedPages = receipts[index]?.addedPages ?? 0;
        if (
          stored.filename !== original.filename ||
          stored.sha256 !== original.sha256 ||
          stored.size !== original.size ||
          stored.pages !== original.pages ||
          file.filename !== expectedName ||
          original.size > ESTIMATE_HEADER_MAX_PDF_BYTES ||
          (kind === "imageReport"
            ? file.pages !== original.pages + addedPages
            : file.pages > original.pages + addedPages ||
              file.pages <= addedPages)
        )
          throw new Error(
            "Saved names, sources, page counts or customer receipts do not match."
          );
      });
      const originalBytes: Uint8Array<ArrayBuffer>[] = [],
        fileBytes: Uint8Array<ArrayBuffer>[] = [];
      for (const original of response.originals) {
        originalBytes.push(
          await fetchSavedBytes(original, ESTIMATE_HEADER_MAX_PDF_BYTES, active)
        );
        if (!active()) return;
      }
      for (const file of response.files) {
        fileBytes.push(
          await fetchSavedBytes(file, ESTIMATE_HEADER_MAX_OUTPUT_BYTES, active)
        );
        if (!active()) return;
      }
      const encode = (bytes: Uint8Array) => {
        let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 32768)
          binary += String.fromCharCode(
            ...Array.from(bytes.subarray(offset, offset + 32768))
          );
        return btoa(binary);
      };
      if (!active()) return;
      const snapshot: OpenedSwap = {
        ...response,
        id,
        originals: response.originals.map((original, index) => ({
          ...original,
          url: makeUrl(originalBytes[index]),
        })),
        files: response.files.map((file, index) => ({
          ...file,
          url: makeUrl(fileBytes[index]),
          base64: encode(fileBytes[index]),
        })),
      };
      openedRef.current = snapshot;
      setOpened(snapshot);
      setSavedId(id);
    } catch (failure) {
      if (active())
        setSavedError(
          `${message(failure, "Saved files could not be opened.")} No partial previews or downloads. Refresh access or retry opening the record. Uploaded originals are unchanged.`
        );
    } finally {
      if (active()) setOpening(false);
    }
  }
  async function downloadSavedCombined(snapshot: OpenedSwap) {
    const ownReview = savedReviewEpoch.current;
    const active = () =>
      mounted.current &&
      openedRef.current === snapshot &&
      savedReadyRef.current &&
      savedReviewEpoch.current === ownReview;
    if (!active() || combineLock.current) return;
    combineLock.current = true;
    setCombining(true);
    try {
      const { combineHeaderSwapPdfs } = await import(
        "@/lib/headerSwapCombined"
      );
      if (!active()) return;
      const estimate = snapshot.files.find(file => file.kind === "estimate")!,
        images = snapshot.files.find(file => file.kind === "imageReport")!;
      const bytes = await combineHeaderSwapPdfs(
        bytesFromBase64(estimate.base64, ESTIMATE_HEADER_MAX_OUTPUT_BYTES),
        bytesFromBase64(images.base64, ESTIMATE_HEADER_MAX_OUTPUT_BYTES)
      );
      if (!active()) return;
      downloadHeaderBytes(
        bytes,
        "application/pdf",
        snapshot.report.customerDetails?.some(receipt => receipt.naming)
          ? pdfCustomerCombinedFilename(snapshot.report.customerDetails)
          : `Whip_${snapshot.report.claimNumber.replace(/[^A-Za-z0-9._-]/g, "_")}_Estimate-and-Images.pdf`
      );
    } catch (failure) {
      if (active()) {
        savedReadyRef.current = false;
        savedReviewEpoch.current++;
        setSavedReviewed(false);
        setSavedRendered([]);
        setSavedError(message(failure, "Saved combined download failed."));
      }
    } finally {
      combineLock.current = false;
      if (mounted.current) setCombining(false);
    }
  }
  useEffect(() => {
    if (initialSavedId.current) void openSaved(initialSavedId.current);
    return () => {
      openEpoch.current++;
    };
    // Reopen only the saved scalar ID; never restore customer bytes or review state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const markSavedPreview = React.useCallback(
    (snapshot: OpenedSwap, key: string, failed: boolean) => {
      if (openedRef.current !== snapshot) return;
      if (failed) {
        savedReadyRef.current = false;
        savedReviewEpoch.current++;
        setSavedFailed(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
        setSavedRendered(previous =>
          previous.includes(key)
            ? previous.filter(value => value !== key)
            : previous
        );
        setSavedReviewed(false);
      } else {
        setSavedFailed(previous =>
          previous.includes(key)
            ? previous.filter(value => value !== key)
            : previous
        );
        setSavedRendered(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
      }
    },
    []
  );
  const savedPreviewsReady =
    !!opened && savedRendered.length === 4 && !savedFailed.length;
  const savedReady =
    !!opened &&
    openedRef.current === opened &&
    savedPreviewsReady &&
    savedReviewed &&
    !opening &&
    !savedQuery.error;
  savedReadyRef.current = savedReady;
  useEffect(() => {
    if (savedQuery.error) {
      savedReadyRef.current = false;
      savedReviewEpoch.current++;
      setSavedReviewed(false);
      setSavedRendered([]);
    }
  }, [savedQuery.error]);

  return (
    <section
      aria-label="Estimate header swap"
      className="min-w-0 space-y-5 text-foreground"
    >
      <header className="space-y-1">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <FileCheck2 aria-hidden="true" className="h-5 w-5 text-[#ff6221]" />
          Estimate header swap
        </h2>
        <p className="text-sm text-muted-foreground">
          Replace the CCC1 shop header with Whip’s header. Line items, numbers,
          notes, estimator, Workfile ID and photos stay unchanged.
        </p>
        <p className="text-xs text-muted-foreground">
          A warranty page is not required. Only a verified warranty-only page is
          deleted; pages containing estimate totals or versions are kept.
          Unsupported layouts stop without releasing either output.
        </p>
      </header>
      <details className="rounded-xl border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">
          Header settings{" "}
          <span className="font-normal text-muted-foreground">
            · {settings.companyName} · No logo
          </span>
        </summary>
        <div className="mt-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            One header for estimates, supplements and image reports.
            Administrators can save a later company change without a rebuild.
          </p>
          <label
            htmlFor="estimate-header-document-title"
            className="block text-sm font-semibold"
          >
            Document title / override
            <input
              id="estimate-header-document-title"
              className={inputClass}
              value={documentTitle}
              maxLength={80}
              placeholder="Keep the original title (for example, Final Bill)"
              disabled={saving || savingSettings}
              aria-describedby="estimate-header-document-title-help"
              onChange={event => {
                if (saveLock.current) return;
                invalidate();
                setDocumentTitle(event.target.value);
              }}
            />
          </label>
          <p
            id="estimate-header-document-title-help"
            className="text-xs text-muted-foreground"
          >
            Leave blank to keep the original document title. Or enter Final
            Bill, Estimate of Record, Supplement 1, Supplement 2, or any custom
            title. This applies only to this document, not shared company
            settings or the image report.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            {settingFields.map(([key, label]) => (
              <label
                key={key}
                htmlFor={`estimate-header-${key}`}
                className={`text-sm ${key === "supplementLine" ? "sm:col-span-2" : ""}`}
              >
                {label}
                <input
                  id={`estimate-header-${key}`}
                  className={inputClass}
                  value={
                    key === "addressLine1"
                      ? settings.addressLines[0]
                      : key === "addressLine2"
                        ? settings.addressLines[1]
                        : settings[key]
                  }
                  disabled={saving || savingSettings}
                  readOnly={!canEditSettings}
                  onChange={event => {
                    if (!canEditSettings) return;
                    const value = event.target.value;
                    invalidate();
                    settingsTouched.current = true;
                    setSettingsDirty(true);
                    setSettingsError("");
                    setSettingsNotice("");
                    setSettings(previous =>
                      key === "addressLine1"
                        ? {
                            ...previous,
                            addressLines: [value, previous.addressLines[1]],
                          }
                        : key === "addressLine2"
                          ? {
                              ...previous,
                              addressLines: [previous.addressLines[0], value],
                            }
                          : { ...previous, [key]: value }
                    );
                  }}
                />
              </label>
            ))}
          </div>
          <p className="text-sm">
            Logo: off. No logo is added. Estimator and Workfile ID are kept.
          </p>
          {canEditSettings ? (
            <Button
              type="button"
              variant="outline"
              disabled={!settingsDirty || savingSettings || saving}
              onClick={() => void saveSettings()}
            >
              {savingSettings ? "Saving settings…" : "Save header settings"}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">
              Header settings are managed by an administrator.
            </p>
          )}
          {settingsDirty && (
            <p className="text-xs text-muted-foreground">
              Unsaved header changes apply to this run only until saved.
            </p>
          )}
          {settingsNotice && (
            <p role="status" className="text-sm">
              {settingsNotice}
            </p>
          )}
          {settingsError && (
            <p role="alert" className="text-sm text-destructive">
              {settingsError}
            </p>
          )}
        </div>
      </details>
      {settingsQuery.isLoading && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading saved header settings…
        </p>
      )}
      {settingsQuery.error && (
        <p role="alert" className="text-sm text-destructive">
          Header settings could not be loaded.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => void settingsQuery.refetch()}
          >
            Retry settings
          </button>
        </p>
      )}
      <div className="grid min-w-0 gap-4 md:grid-cols-2">
        {kinds.map(kind => (
          <div
            key={kind}
            data-upload-slot={kind}
            className="min-w-0 space-y-3 rounded-xl border border-dashed border-border bg-card p-4"
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();
              if (!saving)
                void choose(kind, Array.from(event.dataTransfer.files));
            }}
          >
            <h3 className="flex items-center gap-2 font-semibold">
              <Upload
                aria-hidden="true"
                className="h-4 w-4 text-muted-foreground"
              />
              {labels[kind]} original
            </h3>
            <p className="text-sm text-muted-foreground">
              {kind === "estimate"
                ? "CCC1 Final Bill, exactly as printed."
                : "CCC1 Image Report, with all photos and comments."}{" "}
              Drop one PDF here or browse.
            </p>
            <label
              htmlFor={`estimate-header-${kind}-upload`}
              className="sr-only"
            >
              {labels[kind]} original PDF
            </label>
            <input
              id={`estimate-header-${kind}-upload`}
              type="file"
              accept=".pdf,application/pdf"
              disabled={saving}
              className="block w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-2 file:text-foreground"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length) void choose(kind, files);
              }}
            />
            {reading[kind] && (
              <p role="status" className="text-sm">
                Reading and hashing {labels[kind].toLowerCase()}…
              </p>
            )}
            {sources[kind] && (
              <div className="space-y-2 text-sm">
                <p className="break-words">
                  {sources[kind]!.filename}{" "}
                  <span className="text-muted-foreground">
                    · {sizeLabel(sources[kind]!.size)} · Original unchanged
                  </span>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadReceipt(
                        sources[kind]!.url,
                        sources[kind]!.filename
                      )
                    }
                  >
                    Download original {labels[kind].toLowerCase()}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => clearSource(kind)}
                  >
                    Clear {labels[kind].toLowerCase()}
                  </Button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {kinds.map(kind => (
          <PdfCustomerDetails
            key={kind}
            filename={sources[kind]?.filename ?? `${labels[kind]} PDF`}
            sourceSha256={sources[kind]?.sha256}
            edits={customer[kind]}
            disabled={saving}
            onChange={edits => {
              if (saveLock.current) return;
              invalidate();
              // Retire any outstanding read of this source: it cannot acquire edits made against old bytes.
              epochs.current[kind]++;
              setReading(previous => ({ ...previous, [kind]: false }));
              updateCustomer(kind, edits);
            }}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        PDF only · 20 MiB per file · 30 MiB combined. Uploaded bytes stay in
        this session, never in browser storage or saved drafts. Claim save
        retains untouched originals alongside the outputs.
      </p>
      <label
        htmlFor="estimate-header-claim-number"
        className="block max-w-xl text-sm font-medium"
      >
        Claim number / override (optional)
        <input
          id="estimate-header-claim-number"
          className={inputClass}
          value={claimNumber}
          maxLength={60}
          disabled={saving}
          aria-describedby="estimate-header-claim-help"
          placeholder="Use claim number from the original estimate"
          onChange={event => {
            invalidate();
            const override = event.target.value;
            setClaim({
              override,
              extracted: null,
              origin: override.trim()
                ? "Override edited. Transform again before reviewing or downloading."
                : defaultClaimHelp,
            });
          }}
        />
      </label>
      <p
        id="estimate-header-claim-help"
        className="text-sm text-muted-foreground"
      >
        {claim.origin}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          id="estimate-header-transform"
          type="button"
          disabled={
            !sources.estimate ||
            !sources.imageReport ||
            !kinds.every(
              kind =>
                !sources[kind] ||
                customerReady(customer[kind], sources[kind]!.sha256)
            ) ||
            busy ||
            saving ||
            savingSettings ||
            Object.values(reading).some(Boolean) ||
            settingsQuery.isLoading ||
            !!settingsQuery.error ||
            !!settingsError
          }
          onClick={() => void transform()}
        >
          {busy && (
            <Loader2 aria-hidden="true" className="mr-2 h-4 w-4 animate-spin" />
          )}
          {busy ? "Transforming and checking…" : "Transform both PDFs"}
        </Button>
        {busy && (
          <p role="status" className="text-sm text-muted-foreground">
            Verifying numbers, photos and removals. Edits discard this run’s
            result; originals stay selected.
          </p>
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="whitespace-pre-line rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {result ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-card p-4">
            <h3 className="font-semibold">
              Integrity checked · Claim {result.report.claimNumber}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Numbers match · Photos, dates and comments verified · Originals
              untouched. Review both document pairs below before downloading or
              saving.
            </p>
            <CustomerReceiptSummary receipts={result.report.customerDetails} />
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer font-medium">
                Removals and file integrity
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {result.report.removed.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
              <dl className="mt-3 space-y-3">
                {result.report.originals.map((original, index) => (
                  <div key={`original-${index}`}>
                    <dt className="font-medium break-words">
                      Original · {original.filename}
                    </dt>
                    <dd>
                      {original.pages} pages · {sizeLabel(original.size)}
                    </dd>
                    <dd className="break-all font-mono text-xs">
                      SHA-256 {original.sha256}
                    </dd>
                  </div>
                ))}
                {result.files.map(file => (
                  <div key={file.kind}>
                    <dt className="font-medium break-words">
                      Output · {file.filename}
                    </dt>
                    <dd>
                      {file.pages} pages · {sizeLabel(file.size)}
                    </dd>
                    <dd className="break-all font-mono text-xs">
                      SHA-256 {file.sha256}
                    </dd>
                  </div>
                ))}
              </dl>
            </details>
          </div>
          {kinds.map(kind => {
            const source = sources[kind]!,
              file = result.files.find(file => file.kind === kind)!;
            return (
              <section
                key={`${result.revision}-${kind}`}
                aria-label={`${labels[kind]} before and after`}
                className="space-y-2"
              >
                <h3 className="font-semibold">
                  {labels[kind]} · Before and after
                </h3>
                <div className="grid min-w-0 gap-3 xl:grid-cols-2">
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm text-muted-foreground">
                      Before · Original CCC1 PDF
                    </p>
                    <HeaderPdfPreview
                      key={source.url}
                      src={source.url}
                      title={`${labels[kind]} original preview`}
                      filename={source.filename}
                      allowDownload={false}
                      className="h-[65vh] min-h-[400px]"
                      proof={result}
                      proofKey={`${kind}:before`}
                      onProof={markPreview}
                    />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <p className="text-sm text-muted-foreground">
                      After · {settings.companyName}
                    </p>
                    <HeaderPdfPreview
                      key={file.url}
                      src={file.url}
                      title={`${labels[kind]} transformed preview`}
                      filename={file.filename}
                      allowDownload={false}
                      className="h-[65vh] min-h-[400px]"
                      proof={result}
                      proofKey={`${kind}:after`}
                      onProof={markPreview}
                    />
                  </div>
                </div>
              </section>
            );
          })}
          {!!previewFailed.length && (
            <p role="alert" className="text-sm text-destructive">
              A PDF preview could not be displayed. Retry that preview and
              review both pairs before downloading or saving. Originals remain
              available.
            </p>
          )}
          <div className="space-y-3 rounded-xl border border-border bg-card p-4">
            <label className="flex items-start gap-2 text-sm">
              <input
                id="estimate-header-reviewed"
                type="checkbox"
                className="mt-1 h-4 w-4 accent-[#ff6221]"
                checked={reviewed}
                disabled={!allPreviewsReady || busy || saving}
                onChange={event => {
                  downloadReadyRef.current = false;
                  setReviewed(event.target.checked);
                  setSaved(false);
                }}
              />
              I reviewed all pages of these exact before-and-after PDFs, the
              claim number and listed removals. Numbers, notes and photos are
              retained outside authorized customer updates; customer placements
              and added pages are verified.
            </label>
            {!allPreviewsReady && (
              <p className="text-xs text-muted-foreground">
                Wait for all four PDF previews to render before confirming
                review.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {kinds.map(kind => (
                <Button
                  key={kind}
                  type="button"
                  variant="outline"
                  disabled={!ready}
                  onClick={() => {
                    if (!ready || !result) return;
                    const file = result.files.find(file => file.kind === kind)!;
                    downloadReceipt(file.url, file.filename);
                  }}
                >
                  Download reviewed {labels[kind].toLowerCase()}
                </Button>
              ))}
              <Button
                id="estimate-header-download-combined"
                type="button"
                variant="outline"
                disabled={!ready || combining}
                onClick={() => void downloadCombined()}
              >
                {combining
                  ? "Combining reviewed PDFs…"
                  : "Download combined PDF"}
              </Button>
              <Button
                id="estimate-header-save"
                type="button"
                disabled={!ready || saveAttempted || saved}
                onClick={() => void save()}
              >
                {saving
                  ? "Saving to Claims Desk…"
                  : saved
                    ? "Saved to Claims Desk"
                    : "Save to Claims Desk claim file"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Saves originals, outputs and their integrity record to your Claims
              Desk claim file. This does not submit anything to Snapsheet, a
              carrier or another external system.
            </p>
            {saved && (
              <p role="status" className="text-sm">
                The originals, transformed PDFs and integrity record were saved
                to Claims Desk claim {result.report.claimNumber}. Reopen them in
                Saved files, including after reload.
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {kinds
            .filter(kind => !!sources[kind])
            .map(kind => (
              <section
                key={sources[kind]!.url}
                aria-label={`${labels[kind]} source preview`}
                className="space-y-2"
              >
                <h3 className="font-semibold">
                  Before · {labels[kind]} original
                </h3>
                <DocgenPdfPreview
                  src={sources[kind]!.url}
                  title={`${labels[kind]} original preview`}
                  filename={sources[kind]!.filename}
                  allowDownload={false}
                  className="h-[55vh] min-h-[360px]"
                />
              </section>
            ))}
        </div>
      )}
      <section
        aria-label="Saved header swap files"
        className="space-y-3 rounded-xl border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">Saved files</h3>
          <Button
            type="button"
            variant="outline"
            onClick={() => setShowSaved(value => !value)}
          >
            {showSaved ? "Hide saved files" : "Open saved files"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Your saved Claims Desk claim files only. Originals and verified
          outputs can be reopened after reload; no external claim submission.
        </p>
        {showSaved && (
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={savedQuery.isFetching}
              onClick={() => void savedQuery.refetch()}
            >
              Refresh saved files
            </Button>
            {savedQuery.isLoading && (
              <p role="status" className="text-sm">
                Loading your saved records…
              </p>
            )}
            {savedQuery.error && (
              <p role="alert" className="text-sm text-destructive">
                Your saved records could not be loaded. Refresh to retry.
              </p>
            )}
            {!savedQuery.isLoading &&
              !savedQuery.error &&
              savedQuery.data?.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No saved header swaps yet.
                </p>
              )}
            <ul className="space-y-2">
              {savedQuery.data?.map(record => (
                <li
                  key={record.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0 text-sm">
                    <p className="font-medium">Claim {record.claimNumber}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(record.createdAt).toLocaleString()} ·{" "}
                      {record.files.length} outputs · Originals retained
                    </p>
                    <p className="break-words text-xs text-muted-foreground">
                      {record.files.map(file => file.filename).join(" · ")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => void openSaved(record.id)}
                  >
                    Open claim {record.claimNumber}
                  </Button>
                </li>
              ))}
            </ul>
            {savedId && (
              <Button
                type="button"
                variant="outline"
                disabled={opening || saving}
                onClick={() => void openSaved(savedId)}
              >
                Reopen saved file #{savedId}
              </Button>
            )}
            {opening && (
              <p role="status" className="text-sm">
                Authorizing saved PDF access…
              </p>
            )}
            {savedError && (
              <p role="alert" className="text-sm text-destructive">
                {savedError}
              </p>
            )}
            {opened && (
              <section
                aria-label="Reopened saved header swap"
                className="space-y-4"
              >
                <h4 className="font-semibold">
                  Saved claim {opened.report.claimNumber} · File #{opened.id}
                </h4>
                <p className="text-sm text-muted-foreground">
                  Numbers and photos verified. Review the exact reopened PDFs
                  before downloading outputs.
                </p>
                <CustomerReceiptSummary
                  receipts={opened.report.customerDetails}
                />
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">
                    Saved removals and hashes
                  </summary>
                  <ul className="mt-2 list-disc pl-5">
                    {opened.report.removed.map((item, index) => (
                      <li key={index}>{item}</li>
                    ))}
                  </ul>
                  <dl className="mt-3 space-y-2">
                    {[...opened.originals, ...opened.files].map(
                      (file, index) => (
                        <div key={index}>
                          <dt className="break-words">
                            {file.filename} · {file.pages} pages ·{" "}
                            {sizeLabel(file.size)}
                          </dt>
                          <dd className="break-all font-mono text-xs">
                            SHA-256 {file.sha256}
                          </dd>
                        </div>
                      )
                    )}
                  </dl>
                </details>
                <div className="grid min-w-0 gap-3 xl:grid-cols-2">
                  {opened.originals.map((original, index) => (
                    <div
                      key={`${opened.id}-${original.url}`}
                      className="min-w-0 space-y-2"
                    >
                      <p className="break-words text-sm">
                        Before · {original.filename}
                      </p>
                      <HeaderPdfPreview
                        src={original.url}
                        title={`Saved original ${index + 1} preview`}
                        filename={original.filename}
                        allowDownload={false}
                        className="h-[55vh] min-h-[360px]"
                        proof={opened}
                        proofKey={`before:${index}`}
                        onProof={markSavedPreview}
                      />
                    </div>
                  ))}
                  {opened.files.map(file => (
                    <div
                      key={`${opened.id}-${file.url}`}
                      className="min-w-0 space-y-2"
                    >
                      <p className="break-words text-sm">
                        After · {file.filename}
                      </p>
                      <HeaderPdfPreview
                        src={file.url}
                        title={`Saved ${labels[file.kind].toLowerCase()} output preview`}
                        filename={file.filename}
                        allowDownload={false}
                        className="h-[55vh] min-h-[360px]"
                        proof={opened}
                        proofKey={`after:${file.kind}`}
                        onProof={markSavedPreview}
                      />
                    </div>
                  ))}
                </div>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    id="estimate-header-saved-reviewed"
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-[#ff6221]"
                    checked={savedReviewed}
                    disabled={!savedPreviewsReady}
                    onChange={event => {
                      savedReadyRef.current = false;
                      savedReviewEpoch.current++;
                      setSavedReviewed(event.target.checked);
                    }}
                  />
                  I reviewed all pages of these exact saved originals and
                  outputs, the claim number, listed removals, authorized
                  customer updates and placements; protected unrelated figures
                  and photos are retained.
                </label>
                <div className="flex flex-wrap gap-2">
                  {opened.files.map(file => (
                    <Button
                      key={file.kind}
                      type="button"
                      variant="outline"
                      disabled={!savedReady}
                      onClick={() => {
                        if (
                          !savedReadyRef.current ||
                          openedRef.current !== opened
                        )
                          return;
                        try {
                          downloadReceipt(file.url, file.filename);
                        } catch (failure) {
                          savedReadyRef.current = false;
                          savedReviewEpoch.current++;
                          setSavedReviewed(false);
                          setSavedRendered([]);
                          setSavedError(
                            message(failure, "Saved download failed.")
                          );
                        }
                      }}
                    >
                      Download saved {labels[file.kind].toLowerCase()}
                    </Button>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!savedReady || combining}
                    onClick={() => void downloadSavedCombined(opened)}
                  >
                    Download saved combined PDF
                  </Button>
                </div>
                {!savedPreviewsReady && (
                  <p className="text-xs text-muted-foreground">
                    Wait for all saved previews to render. If access has
                    expired, reopen the record to refresh it.
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </section>
    </section>
  );
}
