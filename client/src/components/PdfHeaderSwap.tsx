import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import { trpc } from "@/lib/trpc";
import DocgenPdfPreview, {
  type DocgenPdfPreviewProps,
} from "./DocgenPdfPreview";
import PdfHeaderSelection from "./PdfHeaderSelection";
import PdfCustomerDetails, {
  emptyCustomerEdits,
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
import { downloadSubroBytes } from "@/lib/subroDownload";
import {
  defaultEstimateHeaderSettings,
  estimateHeaderSettingsSchema,
  isCanonicalEstimatePdfBase64,
  ESTIMATE_HEADER_MAX_PDF_BYTES,
  ESTIMATE_HEADER_MAX_OUTPUT_BYTES,
  type EstimateHeaderSettings,
} from "@shared/estimateHeaderSwap";
import {
  pdfHeaderSwapInputSchema,
  pdfHeaderSwapOutputSchema,
  pdfHeaderAnalysisSchema,
  PDF_HEADER_MAX_DOCUMENTS,
  PDF_HEADER_MAX_TOTAL_BYTES,
  PDF_HEADER_MAX_TOTAL_PAGES,
  type PdfHeaderSwapInput,
  type PdfHeaderSwapOutput,
  type PdfHeaderAnalysis,
  type PdfHeaderRect,
} from "@shared/pdfHeaderSwap";

const Classic = lazy(() => import("./EstimateHeaderSwap"));
export type PdfHeaderSwapProps = {
  initialDraft?: Record<string, unknown>;
  onDraftChange?: (draft: Record<string, string>) => void;
};
export type PdfHeaderSwapSaveRequest = {
  input: PdfHeaderSwapInput;
  expectedHashes: Record<string, string>;
  reviewed: true;
};
const fileMetadataSchema = pdfHeaderSwapOutputSchema.shape.files.element.omit({
  base64: true,
});
const originalSchema =
  pdfHeaderSwapOutputSchema.shape.report.shape.originals.element;
const openedSchema = z.object({
  id: z.number().int().positive().optional(),
  report: pdfHeaderSwapOutputSchema.shape.report,
  files: z
    .array(fileMetadataSchema.extend({ url: z.string().min(1) }))
    .min(1)
    .max(6),
  originals: z
    .array(originalSchema.extend({ url: z.string().min(1) }))
    .min(1)
    .max(6),
});
type SavedMetadata = {
  id: number;
  createdAt: string | Date;
  report: PdfHeaderSwapOutput["report"];
  files: z.infer<typeof fileMetadataSchema>[];
};
type Query<T> = {
  data?: T;
  error?: unknown;
  isLoading?: boolean;
  isFetching?: boolean;
  refetch: () => Promise<unknown>;
};
type Mutation<I, O> = {
  useMutation: (options?: { retry: false }) => {
    mutateAsync: (input: I) => Promise<O>;
  };
};
/** Narrow adapter keeps the additive UI buildable while the parent adds the matching router hooks. */
type Hooks = {
  estimateHeaderSettings: {
    useQuery: (
      input: undefined,
      options: { retry: false; refetchOnWindowFocus: false }
    ) => Query<{ settings: EstimateHeaderSettings; canEdit: boolean }>;
  };
  saveEstimateHeaderSettings: Mutation<EstimateHeaderSettings, unknown>;
  inspectPdfHeaders: Mutation<PdfHeaderSwapInput, unknown>;
  swapPdfHeaders: Mutation<PdfHeaderSwapInput, unknown>;
  savePdfHeaderSwap: Mutation<
    PdfHeaderSwapSaveRequest,
    { id: number; status: string }
  >;
  savedPdfHeaderSwaps: {
    useQuery: (
      input: undefined,
      options: { enabled: boolean; retry: false; refetchOnWindowFocus: false }
    ) => Query<SavedMetadata[]>;
  };
  openPdfHeaderSwap: Mutation<{ id: number }, unknown>;
};
type Source = {
  id: string;
  filename: string;
  base64: string;
  size: number;
  sha256: string;
  url: string;
  title: string;
  customer: CustomerEdits;
  description?: PdfHeaderAnalysis["documents"][number];
  manual: boolean;
  regions: Record<number, PdfHeaderRect | null>;
  confirmedHash?: string;
};
type LocalFile = PdfHeaderSwapOutput["files"][number] & { url: string };
type Proof = {
  files: LocalFile[];
  originals: (z.infer<typeof originalSchema> & { url: string })[];
  report: PdfHeaderSwapOutput["report"];
  epoch: number;
  fingerprint: string;
  input?: PdfHeaderSwapInput;
  savedId?: number;
};
const control =
  "min-h-11 rounded-md border border-input bg-background px-3 py-2 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const field = `${control} mt-1 block w-full`;
const box = "min-w-0 space-y-3 rounded-xl border border-border bg-card p-4";
const failureMessage = (failure: unknown, fallback: string) =>
  failure instanceof Error ? failure.message : fallback;
const sizeLabel = (size: number) => `${(size / 1024 / 1024).toFixed(2)} MiB`;
const scalarId = (value: unknown) => {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};
const safeTitle = (value: unknown) =>
  typeof value === "string" &&
  value.length <= 80 &&
  /^[\x20-\x7e]*$/.test(value)
    ? value
    : "";
function decode(
  base64: string,
  maxBytes = ESTIMATE_HEADER_MAX_OUTPUT_BYTES
): Uint8Array<ArrayBuffer> {
  if (
    base64.length > Math.ceil(maxBytes / 3) * 4 ||
    !isCanonicalEstimatePdfBase64(base64)
  )
    throw new Error("Invalid PDF encoding. No partial output is available.");
  const raw = atob(base64),
    bytes = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index++)
    bytes[index] = raw.charCodeAt(index);
  if (
    !bytes.byteLength ||
    bytes.byteLength > maxBytes ||
    new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-"
  )
    throw new Error("Choose actual PDF bytes, not a renamed file.");
  return bytes;
}
async function digest(bytes: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle)
    throw new Error(
      "Integrity checks require a secure HTTPS browser connection."
    );
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), value =>
    value.toString(16).padStart(2, "0")
  ).join("");
}
function read(file: File, readers: Set<FileReader>) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    readers.add(reader);
    const finish = () => readers.delete(reader);
    reader.onerror = () => {
      finish();
      reject(new Error("PDF reading failed; originals are retained."));
    };
    reader.onabort = () => {
      finish();
      reject(new Error("PDF reading canceled."));
    };
    reader.onload = () => {
      finish();
      const raw = reader.result;
      if (typeof raw !== "string" || !raw.includes(";base64,"))
        reject(new Error("PDF encoding failed."));
      else resolve(raw.slice(raw.indexOf(";base64,") + 8));
    };
    reader.readAsDataURL(file);
  });
}
function fingerprint(sources: Source[], settings: EstimateHeaderSettings) {
  return JSON.stringify({
    documents: sources.map(source => ({
      id: source.id,
      filename: source.filename,
      size: source.size,
      sha256: source.sha256,
      title: source.title.trim(),
      customer: source.customer,
      ...(source.manual
        ? { regions: source.regions, confirmedHash: source.confirmedHash }
        : {}),
    })),
    settings,
  });
}
function makeInput(
  sources: Source[],
  settings: EstimateHeaderSettings,
  includeCustomer = false
) {
  return pdfHeaderSwapInputSchema.parse({
    documents: sources.map(source => ({
      id: source.id,
      filename: source.filename,
      base64: source.base64,
      ...(includeCustomer
        ? customerPayload(source.customer, source.sha256)
        : {}),
      ...(source.title.trim() ? { title: source.title.trim() } : {}),
      ...(source.manual && source.confirmedHash === source.sha256
        ? {
            selection: {
              sourceSha256: source.sha256,
              reviewed: true,
              pages: Object.entries(source.regions)
                .map(([page, rect]) => ({ page: Number(page), rect }))
                .sort((a, b) => a.page - b.page),
            },
          }
        : {}),
    })),
    settings,
  });
}
function validateOriginals(
  receipts: z.infer<typeof originalSchema>[],
  sources: Source[]
) {
  if (
    receipts.length !== sources.length ||
    receipts.reduce((sum, original) => sum + original.pages, 0) >
      PDF_HEADER_MAX_TOTAL_PAGES
  )
    throw new Error(
      "The original receipt count or combined page limit is invalid."
    );
  receipts.forEach((original, index) => {
    const source = sources[index];
    if (
      original.id !== source.id ||
      original.filename !== source.filename ||
      original.sha256 !== source.sha256 ||
      original.size !== source.size ||
      (source.description && original.pages !== source.description.pages)
    )
      throw new Error(
        "The server receipt IDs, order, source hashes, sizes or pages do not match the originals."
      );
  });
}
function ProofPreview({
  proof,
  proofKey,
  onProof,
  ...props
}: DocgenPdfPreviewProps & {
  proof: Proof;
  proofKey: string;
  onProof: (proof: Proof, key: string, failed: boolean) => void;
}) {
  const rendered = useCallback(
    () => onProof(proof, proofKey, false),
    [proof, proofKey, onProof]
  );
  const failed = useCallback(
    () => onProof(proof, proofKey, true),
    [proof, proofKey, onProof]
  );
  return (
    <DocgenPdfPreview
      {...props}
      allowDownload={false}
      onFirstPageRendered={rendered}
      onPreviewError={failed}
    />
  );
}

/** Explicitly retain classic historical access without making the legacy workflow the flexible default. */
export default function PdfHeaderSwap(props: PdfHeaderSwapProps) {
  const [mode, setMode] = useState<"flexible" | "classic">(() =>
    props.initialDraft?.pdfHeaderSwapMode === "classic" ||
    (props.initialDraft?.pdfHeaderSwapMode !== "flexible" &&
      scalarId(props.initialDraft?.savedHeaderSwapId))
      ? "classic"
      : "flexible"
  );
  const drafts = useRef<
    Record<"flexible" | "classic", Record<string, unknown>>
  >({ flexible: props.initialDraft ?? {}, classic: props.initialDraft ?? {} });
  const callback = useRef(props.onDraftChange);
  callback.current = props.onDraftChange;
  const changeDraft = useCallback(
    (draft: Record<string, string>) => {
      drafts.current[mode] = draft;
      callback.current?.({ ...draft, pdfHeaderSwapMode: mode });
    },
    [mode]
  );
  return (
    <section
      aria-label="PDF header swap"
      className="min-w-0 space-y-4 text-foreground"
    >
      <div
        className="flex flex-wrap items-center gap-2"
        role="group"
        aria-label="Header swap mode"
      >
        <button
          type="button"
          className={control}
          aria-pressed={mode === "flexible"}
          onClick={() => setMode("flexible")}
        >
          Flexible PDFs
        </button>
        <button
          type="button"
          className={control}
          aria-pressed={mode === "classic"}
          onClick={() => setMode("classic")}
        >
          Classic estimate + image report
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        Switching modes clears unsaved PDFs and review; scalar titles and
        saved-record access are retained for this session.
      </p>
      {mode === "classic" ? (
        <Suspense fallback={<p role="status">Loading classic header swap…</p>}>
          <Classic
            initialDraft={drafts.current.classic}
            onDraftChange={changeDraft}
          />
        </Suspense>
      ) : (
        <FlexiblePdfHeaderSwap
          initialDraft={drafts.current.flexible}
          onDraftChange={changeDraft}
        />
      )}
    </section>
  );
}

function FlexiblePdfHeaderSwap({
  initialDraft,
  onDraftChange,
}: PdfHeaderSwapProps) {
  const restoredDraft = useRef(initialDraft);
  const hooks = trpc.docgen as unknown as Hooks;
  const settingsQuery = hooks.estimateHeaderSettings.useQuery(undefined, {
    retry: false,
    refetchOnWindowFocus: false,
  });
  const settingsMutation = hooks.saveEstimateHeaderSettings.useMutation({
    retry: false,
  });
  const inspectMutation = hooks.inspectPdfHeaders.useMutation({ retry: false });
  const transformMutation = hooks.swapPdfHeaders.useMutation({ retry: false });
  const saveMutation = hooks.savePdfHeaderSwap.useMutation({ retry: false });
  const openMutation = hooks.openPdfHeaderSwap.useMutation({ retry: false });
  const [showSaved, setShowSaved] = useState(false);
  const savedQuery = hooks.savedPdfHeaderSwaps.useQuery(undefined, {
    enabled: showSaved,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [sources, setSources] = useState<Source[]>([]),
    sourcesRef = useRef<Source[]>([]);
  const hadSources = useRef(false);
  const nextId = useRef(0);
  const [settings, setSettings] = useState<EstimateHeaderSettings>({
    ...defaultEstimateHeaderSettings,
  });
  const settingsRef = useRef(settings),
    settingsTouched = useRef(false);
  const [settingsDirty, setSettingsDirty] = useState(false),
    [settingsError, setSettingsError] = useState("");
  const [settingsNotice, setSettingsNotice] = useState("");
  const [analysis, setAnalysis] = useState<{
      epoch: number;
      fingerprint: string;
    } | null>(null),
    analysisRef = useRef<typeof analysis>(null);
  const [result, setResult] = useState<Proof | null>(null),
    resultRef = useRef<Proof | null>(null);
  const [opened, setOpened] = useState<Proof | null>(null),
    openedRef = useRef<Proof | null>(null);
  const [savedId, setSavedId] = useState(() =>
    scalarId(initialDraft?.savedPdfHeaderSwapId)
  );
  const initialSavedId = useRef(savedId);
  const [error, setError] = useState(""),
    [savedError, setSavedError] = useState("");
  const [reading, setReading] = useState(false),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [savingSettings, setSavingSettings] = useState(false),
    [opening, setOpening] = useState(false),
    [combining, setCombining] = useState(false);
  const [rendered, setRendered] = useState<string[]>([]),
    [previewFailed, setPreviewFailed] = useState<string[]>([]),
    [reviewed, setReviewed] = useState(false);
  const [savedRendered, setSavedRendered] = useState<string[]>([]),
    [savedFailed, setSavedFailed] = useState<string[]>([]),
    [savedReviewed, setSavedReviewed] = useState(false);
  const [saved, setSaved] = useState(false),
    [attempted, setAttempted] = useState(false);
  const epoch = useRef(0),
    readEpoch = useRef(0),
    openEpoch = useRef(0),
    reviewEpoch = useRef(0),
    savedReviewEpoch = useRef(0);
  const alive = useRef(true),
    flight = useRef(false),
    saveLock = useRef(false),
    settingsLock = useRef(false),
    combineLock = useRef(false);
  const attempts = useRef(new Set<string>()),
    urls = useRef(new Set<string>()),
    readers = useRef(new Set<FileReader>()),
    fetches = useRef(new Set<AbortController>());
  const readyRef = useRef(false),
    savedReadyRef = useRef(false);
  const draftCallback = useRef(onDraftChange);
  draftCallback.current = onDraftChange;
  const createUrl = (bytes: Uint8Array<ArrayBuffer>) => {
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
  const clearOutput = () => {
    resultRef.current?.files.forEach(file => revoke(file.url));
    resultRef.current = null;
    setResult(null);
  };
  const invalidate = () => {
    epoch.current++;
    readEpoch.current++;
    reviewEpoch.current++;
    readyRef.current = false;
    readers.current.forEach(reader => reader.abort());
    readers.current.clear();
    setReading(false);
    analysisRef.current = null;
    setAnalysis(null);
    clearOutput();
    setRendered([]);
    setPreviewFailed([]);
    setReviewed(false);
    setSaved(false);
    setAttempted(false);
    setError("");
  };
  const updateSources = (next: Source[]) => {
    if (next.length) hadSources.current = true;
    sourcesRef.current = next;
    setSources(next);
  };
  const editSource = (id: string, edit: (source: Source) => Source) => {
    const previous = sourcesRef.current;
    const hadAnalysis =
      !!analysisRef.current &&
      analysisRef.current.epoch === epoch.current &&
      analysisRef.current.fingerprint ===
        fingerprint(previous, settingsRef.current);
    const next = previous.map(source =>
      source.id === id ? edit(source) : source
    );
    invalidate();
    updateSources(next);
    // Title/region/confirmation changes retire pending work and output, not byte-bound native analysis.
    if (
      hadAnalysis &&
      next.every(
        (source, index) =>
          source.description &&
          source.sha256 === previous[index].sha256 &&
          source.id === previous[index].id &&
          source.size === previous[index].size
      )
    ) {
      const proof = {
        epoch: epoch.current,
        fingerprint: fingerprint(next, settingsRef.current),
      };
      analysisRef.current = proof;
      setAnalysis(proof);
    }
  };
  const retireReview = (text: string) => {
    reviewEpoch.current++;
    readyRef.current = false;
    setReviewed(false);
    setRendered([]);
    setError(text);
  };
  const current = (ownEpoch: number) =>
    alive.current && epoch.current === ownEpoch;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      epoch.current++;
      readEpoch.current++;
      openEpoch.current++;
      reviewEpoch.current++;
      savedReviewEpoch.current++;
      readyRef.current = false;
      savedReadyRef.current = false;
      readers.current.forEach(reader => reader.abort());
      fetches.current.forEach(controller => controller.abort());
      urls.current.forEach(url => URL.revokeObjectURL(url));
      urls.current.clear();
    };
  }, []);
  useEffect(() => {
    const draft: Record<string, string> = {};
    sources.forEach((source, index) => {
      if (source.title.trim())
        draft[`pdfHeaderTitle${index + 1}`] = source.title;
      Object.assign(
        draft,
        customerScalarDraft(source.customer, `pdfCustomer${index + 1}`)
      );
    });
    // Only intentional bounded scalar edits and saved ID. No extraction, filenames, hashes, selections, bytes, URLs or proof.
    if (!sources.length && !hadSources.current)
      for (let index = 1; index <= 6; index++) {
        const title = safeTitle(
          restoredDraft.current?.[`pdfHeaderTitle${index}`]
        );
        if (title.trim()) draft[`pdfHeaderTitle${index}`] = title;
        Object.assign(
          draft,
          customerScalarDraft(
            restoreCustomerEdits(restoredDraft.current, `pdfCustomer${index}`),
            `pdfCustomer${index}`
          )
        );
      }
    if (savedId) draft.savedPdfHeaderSwapId = String(savedId);
    draftCallback.current?.(draft);
  }, [sources, savedId]);
  useEffect(() => {
    if (!settingsQuery.data || settingsTouched.current) return;
    const parsed = estimateHeaderSettingsSchema.safeParse(
      settingsQuery.data.settings
    );
    if (!parsed.success) {
      invalidate();
      setSettingsError(
        "Saved header settings are invalid. Ask an administrator to correct them."
      );
      return;
    }
    invalidate();
    settingsRef.current = parsed.data;
    setSettings(parsed.data);
    setSettingsError("");
    // The settings receipt itself is a current-input edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsQuery.data]);
  useEffect(() => {
    if (settingsQuery.error)
      retireReview(
        "Header settings could not load. Resolve the error and review current previews again."
      );
    // Query errors cannot silently revive an old review after a successful refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsQuery.error]);
  useEffect(() => {
    if (!savedQuery.error) return;
    savedReadyRef.current = false;
    savedReviewEpoch.current++;
    setSavedReviewed(false);
    setSavedRendered([]);
  }, [savedQuery.error]);

  async function upload(files: File[], replaceId?: string) {
    invalidate();
    if (replaceId)
      updateSources(
        sourcesRef.current.map(source =>
          source.id === replaceId
            ? {
                ...source,
                customer: { ...source.customer, confirmation: undefined },
              }
            : source
        )
      );
    const ownRead = ++readEpoch.current;
    const base = replaceId
      ? sourcesRef.current.filter(source => source.id !== replaceId)
      : sourcesRef.current;
    if (
      !files.length ||
      (replaceId && files.length !== 1) ||
      base.length + files.length > PDF_HEADER_MAX_DOCUMENTS ||
      files.some(
        file =>
          !/^[^/\\\x00-\x1f\x7f]+\.pdf$/i.test(file.name) ||
          file.name.length > 180 ||
          file.size < 8 ||
          file.size > ESTIMATE_HEADER_MAX_PDF_BYTES ||
          (file.type !== "" && file.type !== "application/pdf")
      )
    ) {
      setError(
        "Choose 1–6 actual PDFs, at most 20 MiB each; replacement accepts one PDF. Existing originals are retained."
      );
      return;
    }
    if (
      base.reduce((sum, source) => sum + source.size, 0) +
        files.reduce((sum, file) => sum + file.size, 0) >
      PDF_HEADER_MAX_TOTAL_BYTES
    ) {
      setError(
        "Uploads exceed 30 MiB combined. Existing originals are retained."
      );
      return;
    }
    setReading(true);
    const readCurrent = () => alive.current && ownRead === readEpoch.current;
    try {
      const checked: {
        file: File;
        base64: string;
        bytes: Uint8Array<ArrayBuffer>;
        sha256: string;
      }[] = [];
      for (const file of files) {
        const base64 = await read(file, readers.current);
        if (!readCurrent()) return;
        const bytes = decode(base64, ESTIMATE_HEADER_MAX_PDF_BYTES);
        if (bytes.byteLength !== file.size)
          throw new Error("PDF size changed while reading. Choose it again.");
        const sha256 = await digest(bytes);
        if (!readCurrent()) return;
        checked.push({ file, base64, bytes, sha256 });
      }
      if (!readCurrent()) return;
      const previous = replaceId
        ? sourcesRef.current.find(source => source.id === replaceId)
        : undefined;
      const additions = checked.map(
        ({ file, base64, bytes, sha256 }, index): Source => ({
          id: previous?.id ?? `pdf-${++nextId.current}`,
          filename: file.name,
          base64,
          size: bytes.byteLength,
          sha256,
          url: createUrl(bytes),
          title:
            previous?.title ??
            safeTitle(
              restoredDraft.current?.[
                `pdfHeaderTitle${base.length + index + 1}`
              ]
            ),
          customer:
            previous || hadSources.current
              ? emptyCustomerEdits()
              : restoreCustomerEdits(
                  restoredDraft.current,
                  `pdfCustomer${base.length + index + 1}`
                ),
          manual: false,
          regions: {},
        })
      );
      if (previous) {
        revoke(previous.url);
        updateSources(
          sourcesRef.current.map(source =>
            source.id === previous.id ? additions[0] : source
          )
        );
      } else updateSources([...sourcesRef.current, ...additions]);
    } catch (failure) {
      if (readCurrent())
        setError(
          failureMessage(
            failure,
            "PDF reading failed. Existing originals are retained."
          )
        );
    } finally {
      if (readCurrent()) setReading(false);
    }
  }
  function remove(id: string) {
    invalidate();
    const source = sourcesRef.current.find(source => source.id === id);
    if (source) revoke(source.url);
    updateSources(sourcesRef.current.filter(source => source.id !== id));
  }
  function move(id: string, offset: number) {
    const next = [...sourcesRef.current],
      index = next.findIndex(source => source.id === id),
      target = index + offset;
    if (target < 0 || target >= next.length) return;
    invalidate();
    [next[index], next[target]] = [next[target], next[index]];
    updateSources(next);
  }
  async function analyze() {
    if (flight.current || saveLock.current || settingsLock.current || reading)
      return;
    flight.current = true;
    setBusy(true);
    invalidate();
    const ownEpoch = epoch.current;
    try {
      if (settingsQuery.error || settingsError || settingsQuery.isLoading)
        throw new Error("Resolve header settings before analyzing.");
      const snapshot = sourcesRef.current,
        input = makeInput(snapshot, settingsRef.current);
      const response = pdfHeaderAnalysisSchema.parse(
        await inspectMutation.mutateAsync(input)
      );
      if (!current(ownEpoch)) return;
      validateOriginals(response.documents, snapshot);
      response.documents.forEach(document => {
        if (
          document.suggestions.length !== document.pages ||
          document.suggestions.some((page, index) => page.page !== index + 1) ||
          (!document.recognized &&
            document.suggestions.some(page => page.rect !== null)) ||
          (document.recognized &&
            !document.suggestions.some(page => page.rect !== null))
        )
          throw new Error(
            "Analysis must describe every page and match the automatic/manual status."
          );
      });
      updateSources(
        snapshot.map((source, index) => ({
          ...source,
          description: response.documents[index],
          manual: source.manual || !response.documents[index].recognized,
        }))
      );
      // Automatic/manual-required status is analysis metadata, not a user edit.
      const proof = {
        epoch: ownEpoch,
        fingerprint: fingerprint(sourcesRef.current, settingsRef.current),
      };
      analysisRef.current = proof;
      setAnalysis(proof);
    } catch (failure) {
      if (current(ownEpoch))
        setError(
          `${failureMessage(failure, "Analysis failed.")} Originals and settings are retained; no partial output is available.`
        );
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const manualReady = (source: Source) =>
    !source.manual ||
    (!!source.description &&
      source.confirmedHash === source.sha256 &&
      Object.keys(source.regions).length === source.description.pages &&
      Array.from(
        { length: source.description.pages },
        (_, index) => index + 1
      ).every(page => Object.hasOwn(source.regions, page)));
  const analysisCurrent =
    !!analysis &&
    analysisRef.current === analysis &&
    analysis.epoch === epoch.current &&
    analysis.fingerprint === fingerprint(sources, settings);
  async function transform() {
    if (
      flight.current ||
      saveLock.current ||
      settingsLock.current ||
      reading ||
      !analysisRef.current ||
      analysisRef.current.epoch !== epoch.current ||
      analysisRef.current.fingerprint !==
        fingerprint(sourcesRef.current, settingsRef.current) ||
      !sourcesRef.current.every(
        source =>
          manualReady(source) && customerReady(source.customer, source.sha256)
      )
    )
      return;
    flight.current = true;
    setBusy(true);
    clearOutput();
    reviewEpoch.current++;
    readyRef.current = false;
    setRendered([]);
    setPreviewFailed([]);
    setReviewed(false);
    setSaved(false);
    setError("");
    const ownEpoch = epoch.current,
      snapshot = sourcesRef.current,
      inputFingerprint = fingerprint(snapshot, settingsRef.current);
    try {
      const input = makeInput(snapshot, settingsRef.current, true);
      const output = pdfHeaderSwapOutputSchema.parse(
        await transformMutation.mutateAsync(input)
      );
      if (!current(ownEpoch)) return;
      validateOriginals(output.report.originals, snapshot);
      if (
        output.files.length !== snapshot.length ||
        output.files.reduce((sum, file) => sum + file.pages, 0) >
          PDF_HEADER_MAX_TOTAL_PAGES ||
        output.files.reduce((sum, file) => sum + file.size, 0) >
          ESTIMATE_HEADER_MAX_OUTPUT_BYTES
      )
        throw new Error(
          "The output count, page or combined 40 MiB limit does not match."
        );
      const customerReceipts = validateCustomerReceipts(
        output.report.customerDetails,
        snapshot.map((source, index) => ({
          id: source.id,
          sourceSha256: source.sha256,
          pages: output.report.originals[index].pages,
          outputPages: output.files[index].pages,
          expected: customerPayload(source.customer, source.sha256),
        })),
        true
      );
      const checked: {
        file: PdfHeaderSwapOutput["files"][number];
        bytes: Uint8Array<ArrayBuffer>;
      }[] = [];
      for (let index = 0; index < output.files.length; index++) {
        const file = output.files[index],
          original = output.report.originals[index],
          source = snapshot[index];
        if (
          file.id !== source.id ||
          file.filename !==
            pdfCustomerFilename({
              filename: source.filename,
              naming: input.documents[index].naming,
            }) ||
          file.pages !==
            original.pages + (customerReceipts[index]?.addedPages ?? 0)
        )
          throw new Error(
            "The output IDs, order, names or page counts do not match the exact request."
          );
        const bytes = decode(file.base64);
        if (
          bytes.byteLength !== file.size ||
          (await digest(bytes)) !== file.sha256
        )
          throw new Error(
            "Output hash or size verification failed. No partial output is available."
          );
        if (!current(ownEpoch)) return;
        checked.push({ file, bytes });
      }
      if (!current(ownEpoch)) return;
      const proof: Proof = {
        input,
        fingerprint: inputFingerprint,
        epoch: ownEpoch,
        report: output.report,
        originals: output.report.originals.map((original, index) => ({
          ...original,
          url: snapshot[index].url,
        })),
        files: checked.map(({ file, bytes }) => ({
          ...file,
          url: createUrl(bytes),
        })),
      };
      resultRef.current = proof;
      setResult(proof);
      setAttempted(attempts.current.has(inputFingerprint));
    } catch (failure) {
      if (current(ownEpoch)) {
        analysisRef.current = null;
        setAnalysis(null);
        setError(
          `${failureMessage(failure, "Transformation failed.")} Originals and settings are retained. No partial output can be downloaded.`
        );
      }
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const markPreview = useCallback(
    (proof: Proof, key: string, failed: boolean) => {
      if (resultRef.current !== proof || epoch.current !== proof.epoch) return;
      if (failed) {
        readyRef.current = false;
        reviewEpoch.current++;
        setReviewed(false);
        setPreviewFailed(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
        setRendered(previous => previous.filter(value => value !== key));
      } else {
        setPreviewFailed(previous => previous.filter(value => value !== key));
        setRendered(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
      }
    },
    []
  );
  const previewsReady =
    !!result &&
    !previewFailed.length &&
    result.files.every(
      file =>
        rendered.includes(`${file.id}:before`) &&
        rendered.includes(`${file.id}:after`)
    );
  const ready =
    !!result &&
    resultRef.current === result &&
    result.epoch === epoch.current &&
    result.fingerprint === fingerprint(sources, settings) &&
    previewsReady &&
    reviewed &&
    !busy &&
    !saving &&
    !savingSettings &&
    !settingsQuery.error &&
    !settingsError;
  readyRef.current = ready;
  async function download(file: LocalFile, proof: Proof, historical = false) {
    const readyNow = historical
      ? savedReadyRef.current && openedRef.current === proof
      : readyRef.current && resultRef.current === proof && current(proof.epoch);
    if (!readyNow) return;
    try {
      downloadReceipt(file.url, file.filename);
    } catch (failure) {
      if (historical) {
        savedReadyRef.current = false;
        savedReviewEpoch.current++;
        setSavedReviewed(false);
        setSavedRendered([]);
        setSavedError(failureMessage(failure, "Saved download failed."));
      } else
        retireReview(
          failureMessage(failure, "Download failed. Review the previews again.")
        );
    }
  }
  async function combine(proof: Proof, historical = false) {
    const ownReview = historical
      ? savedReviewEpoch.current
      : reviewEpoch.current;
    const isCurrent = () =>
      alive.current &&
      (historical
        ? openedRef.current === proof &&
          savedReadyRef.current &&
          savedReviewEpoch.current === ownReview
        : resultRef.current === proof &&
          readyRef.current &&
          current(proof.epoch) &&
          reviewEpoch.current === ownReview);
    if (combineLock.current || !isCurrent()) return;
    combineLock.current = true;
    setCombining(true);
    try {
      const { combinePdfHeaderSwapPdfs } = await import(
        "@/lib/pdfHeaderSwapCombined"
      );
      if (!isCurrent()) return;
      const bytes = await combinePdfHeaderSwapPdfs(
        proof.files.map(file => decode(file.base64))
      );
      if (!isCurrent()) return;
      downloadSubroBytes(
        bytes,
        "application/pdf",
        pdfCustomerCombinedFilename(proof.report.customerDetails ?? [])
      );
    } catch (failure) {
      if (isCurrent()) {
        if (historical) {
          savedReadyRef.current = false;
          savedReviewEpoch.current++;
          setSavedReviewed(false);
          setSavedRendered([]);
          setSavedError(
            failureMessage(failure, "Combined saved download failed.")
          );
        } else
          retireReview(
            failureMessage(
              failure,
              "Could not combine reviewed PDFs. Review again before downloading."
            )
          );
      }
    } finally {
      combineLock.current = false;
      if (alive.current) setCombining(false);
    }
  }
  async function save() {
    const proof = resultRef.current;
    if (
      !readyRef.current ||
      !proof?.input ||
      saveLock.current ||
      attempts.current.has(proof.fingerprint)
    )
      return;
    saveLock.current = true;
    attempts.current.add(proof.fingerprint);
    setAttempted(true);
    setSaving(true);
    setError("");
    try {
      const response = await saveMutation.mutateAsync({
        input: proof.input,
        expectedHashes: Object.fromEntries(
          proof.files.map(file => [file.id, file.sha256])
        ),
        reviewed: true,
      });
      if (
        !alive.current ||
        resultRef.current !== proof ||
        !current(proof.epoch)
      )
        return;
      if (!scalarId(response.id) || response.status !== "saved_to_claims_desk")
        throw new Error("The save receipt could not be confirmed.");
      setSavedId(response.id);
      setSaved(true);
      setShowSaved(true);
    } catch (failure) {
      if (
        alive.current &&
        resultRef.current === proof &&
        current(proof.epoch)
      ) {
        retireReview(
          `${failureMessage(failure, "Save could not be confirmed.")} No automatic retry. Refresh Saved files before another save; this exact input cannot be saved twice in this session.`
        );
        setShowSaved(true);
      }
    } finally {
      saveLock.current = false;
      if (alive.current) setSaving(false);
    }
  }
  async function saveSettings() {
    if (
      settingsQuery.data?.canEdit !== true ||
      settingsLock.current ||
      saveLock.current
    )
      return;
    settingsLock.current = true;
    setSavingSettings(true);
    setSettingsError("");
    setSettingsNotice("");
    const snapshot = settingsRef.current,
      ownEpoch = epoch.current;
    try {
      await settingsMutation.mutateAsync(
        estimateHeaderSettingsSchema.parse(snapshot)
      );
      if (current(ownEpoch) && settingsRef.current === snapshot) {
        setSettingsDirty(false);
        setSettingsNotice("Header settings saved for future runs.");
      }
    } catch (failure) {
      if (alive.current && settingsRef.current === snapshot) {
        invalidate();
        setSettingsError(
          `${failureMessage(failure, "Header settings save failed.")} Edits and originals are retained.`
        );
      }
    } finally {
      settingsLock.current = false;
      if (alive.current) setSavingSettings(false);
    }
  }

  function clearOpened() {
    openedRef.current?.files.forEach(file => revoke(file.url));
    openedRef.current?.originals.forEach(original => revoke(original.url));
    openedRef.current = null;
    setOpened(null);
    savedReadyRef.current = false;
    savedReviewEpoch.current++;
    setSavedRendered([]);
    setSavedFailed([]);
    setSavedReviewed(false);
  }
  async function fetchVerified(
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
      throw new Error("The saved PDF access link is invalid.");
    const controller = new AbortController();
    fetches.current.add(controller);
    try {
      const response = await fetch(url.href, {
        credentials: "same-origin",
        signal: controller.signal,
      });
      if (!response.ok)
        throw new Error("Saved PDF access expired or failed. Refresh access.");
      const declared = response.headers.get("content-length");
      if (declared && Number(declared) !== file.size)
        throw new Error("Saved PDF size receipt mismatch.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            size += chunk.value.byteLength;
            if (!active() || size > file.size || size > maxBytes) {
              controller.abort();
              throw new Error("Saved PDF read is stale or oversized.");
            }
            chunks.push(chunk.value);
          }
        } finally {
          reader.releaseLock();
        }
      } else {
        const chunk = new Uint8Array(await response.arrayBuffer());
        size = chunk.byteLength;
        chunks.push(chunk);
      }
      if (size !== file.size || size > maxBytes || !active())
        throw new Error("Saved PDF bytes do not match the current receipt.");
      const bytes = new Uint8Array(size);
      let offset = 0;
      chunks.forEach(chunk => {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      });
      if (
        new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-" ||
        (await digest(bytes)) !== file.sha256 ||
        !active()
      )
        throw new Error("Saved PDF bytes failed SHA-256 verification.");
      return bytes;
    } finally {
      fetches.current.delete(controller);
    }
  }
  async function openSaved(id: number) {
    if (!scalarId(id)) return;
    const ownOpen = ++openEpoch.current;
    fetches.current.forEach(controller => controller.abort());
    clearOpened();
    setShowSaved(true);
    setOpening(true);
    setSavedError("");
    const active = () => alive.current && openEpoch.current === ownOpen;
    try {
      const response = openedSchema.parse(
        await openMutation.mutateAsync({ id })
      );
      if (!active()) return;
      if (response.id !== undefined && response.id !== id)
        throw new Error("Saved record ID mismatch.");
      const originals = response.report.originals;
      if (
        response.files.length !== originals.length ||
        response.originals.length !== originals.length ||
        new Set(originals.map(original => original.id)).size !==
          originals.length ||
        originals.reduce((sum, original) => sum + original.pages, 0) > 150 ||
        originals.reduce((sum, original) => sum + original.size, 0) >
          PDF_HEADER_MAX_TOTAL_BYTES ||
        response.files.reduce((sum, file) => sum + file.size, 0) >
          ESTIMATE_HEADER_MAX_OUTPUT_BYTES
      )
        throw new Error("Saved record is incomplete or exceeds limits.");
      const customerReceipts = validateCustomerReceipts(
        response.report.customerDetails,
        originals.map((original, index) => ({
          id: original.id,
          sourceSha256: original.sha256,
          pages: original.pages,
          outputPages: response.files[index].pages,
        }))
      );
      for (let index = 0; index < originals.length; index++) {
        const original = originals[index],
          stored = response.originals[index],
          file = response.files[index];
        if (
          original.id !== stored.id ||
          original.sha256 !== stored.sha256 ||
          original.size !== stored.size ||
          original.pages !== stored.pages ||
          original.filename !== stored.filename ||
          file.id !== original.id ||
          file.filename !==
            pdfCustomerFilename({
              filename: original.filename,
              naming: customerReceipts[index]?.naming
                ? {
                    lastName: customerReceipts[index].naming!.lastName,
                    vin: customerReceipts[index].naming!.vin8,
                  }
                : undefined,
            }) ||
          file.pages !==
            original.pages + (customerReceipts[index]?.addedPages ?? 0)
        )
          throw new Error(
            "Saved IDs, order, hashes, sizes or pages do not match the record."
          );
      }
      // Verify all signed URL reads before exposing any preview or download; never preview unverified remote bytes.
      const originalBytes: Uint8Array<ArrayBuffer>[] = [],
        fileBytes: Uint8Array<ArrayBuffer>[] = [];
      for (const original of response.originals) {
        originalBytes.push(
          await fetchVerified(original, ESTIMATE_HEADER_MAX_PDF_BYTES, active)
        );
        if (!active()) return;
      }
      for (const file of response.files) {
        fileBytes.push(
          await fetchVerified(file, ESTIMATE_HEADER_MAX_OUTPUT_BYTES, active)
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
      const proof: Proof = {
        savedId: id,
        epoch: ownOpen,
        fingerprint: `saved:${id}:${ownOpen}`,
        report: response.report,
        originals: response.originals.map((original, index) => ({
          ...original,
          url: createUrl(originalBytes[index]),
        })),
        files: response.files.map((file, index) => ({
          ...file,
          base64: encode(fileBytes[index]),
          url: createUrl(fileBytes[index]),
        })),
      };
      openedRef.current = proof;
      setOpened(proof);
      setSavedId(id);
    } catch (failure) {
      if (active())
        setSavedError(
          `${failureMessage(failure, "Saved record could not be opened.")} No partial previews or downloads. Refresh access / reopen; current originals and settings are unchanged.`
        );
    } finally {
      if (active()) setOpening(false);
    }
  }
  useEffect(() => {
    if (initialSavedId.current) void openSaved(initialSavedId.current);
    return () => {
      openEpoch.current++;
    }; /* scalar historical access only */
  }, []);
  const markSavedPreview = useCallback(
    (proof: Proof, key: string, failed: boolean) => {
      if (openedRef.current !== proof || openEpoch.current !== proof.epoch)
        return;
      if (failed) {
        savedReadyRef.current = false;
        savedReviewEpoch.current++;
        setSavedReviewed(false);
        setSavedRendered(previous => previous.filter(value => value !== key));
        setSavedFailed(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
      } else {
        setSavedFailed(previous => previous.filter(value => value !== key));
        setSavedRendered(previous =>
          previous.includes(key) ? previous : [...previous, key]
        );
      }
    },
    []
  );
  const savedPreviewsReady =
    !!opened &&
    !savedFailed.length &&
    opened.files.every(
      file =>
        savedRendered.includes(`${file.id}:before`) &&
        savedRendered.includes(`${file.id}:after`)
    );
  const savedReady =
    !!opened &&
    openedRef.current === opened &&
    savedPreviewsReady &&
    savedReviewed &&
    !opening &&
    !savedQuery.error;
  savedReadyRef.current = savedReady;
  function proofView(proof: Proof, historical = false) {
    const allReady = historical ? savedPreviewsReady : previewsReady,
      downloadReady = historical ? savedReady : ready;
    return (
      <div
        className="space-y-4"
        data-header-proof={historical ? "saved" : "current"}
      >
        <div className={box}>
          <h3 className="font-semibold">
            {historical ? "Read-only saved files" : "Integrity checked"}
          </h3>
          <p>
            Numbers, photos and protected content verified. Originals untouched.
            Review every page of every before-and-after pair.
          </p>
          <CustomerReceiptSummary receipts={proof.report.customerDetails} />
          <details>
            <summary className="min-h-11 cursor-pointer">
              Removals and exact file receipts
            </summary>
            <ul>
              {proof.report.removed.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
            <dl>
              {[...proof.originals, ...proof.files].map((file, index) => (
                <div key={`${file.id}-${index}`} className="my-2">
                  <dt className="break-words">
                    {file.filename} · {file.pages} pages ·{" "}
                    {sizeLabel(file.size)}
                  </dt>
                  <dd className="break-all font-mono text-xs">
                    SHA-256 {file.sha256}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
        {proof.files.map((file, index) => (
          <section
            key={`${proof.fingerprint}-${file.id}`}
            className="space-y-2"
            aria-label={`${file.filename} before and after`}
          >
            <h4 className="break-words font-semibold">
              {index + 1}. {proof.originals[index].filename}
            </h4>
            <div className="grid min-w-0 gap-3 xl:grid-cols-2">
              <ProofPreview
                key={`before-${proof.fingerprint}-${file.id}`}
                src={proof.originals[index].url}
                filename={proof.originals[index].filename}
                title={`${historical ? "Saved " : ""}Before ${file.id}`}
                className="h-[65vh] min-h-[400px]"
                proof={proof}
                proofKey={`${file.id}:before`}
                onProof={historical ? markSavedPreview : markPreview}
              />
              <ProofPreview
                key={`after-${proof.fingerprint}-${file.id}`}
                src={file.url}
                filename={file.filename}
                title={`${historical ? "Saved " : ""}After ${file.id}`}
                className="h-[65vh] min-h-[400px]"
                proof={proof}
                proofKey={`${file.id}:after`}
                onProof={historical ? markSavedPreview : markPreview}
              />
            </div>
          </section>
        ))}
        <div className={box}>
          <label className="flex min-h-11 items-center gap-3">
            <input
              id={
                historical ? "pdf-header-saved-reviewed" : "pdf-header-reviewed"
              }
              type="checkbox"
              className="h-5 w-5"
              checked={historical ? savedReviewed : reviewed}
              disabled={!allReady || (!historical && (busy || saving))}
              onChange={event => {
                if (historical) {
                  savedReadyRef.current = false;
                  savedReviewEpoch.current++;
                  setSavedReviewed(event.target.checked);
                } else {
                  readyRef.current = false;
                  reviewEpoch.current++;
                  setReviewed(event.target.checked);
                }
              }}
            />
            I reviewed all pages of these exact before-and-after PDFs and listed
            removals, authorized customer updates and field placements.
            Protected unrelated figures and photos are retained.
          </label>
          {!allReady && (
            <p className="text-sm">
              Every current before and after first page must render successfully
              before review. All pages remain available in the actual PDF
              viewer.
            </p>
          )}
          {(historical ? savedFailed : previewFailed).length > 0 && (
            <p role="alert">
              A PDF preview failed. Retry that preview and review all pairs
              again. No download or save is available.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {proof.files.map(file => (
              <button
                key={file.id}
                type="button"
                className={control}
                disabled={!downloadReady}
                onClick={() => void download(file, proof, historical)}
              >
                Download {historical ? "saved" : "reviewed"} {file.filename}
              </button>
            ))}
            <button
              id={
                historical ? "pdf-header-saved-combined" : "pdf-header-combined"
              }
              type="button"
              className={control}
              disabled={!downloadReady || combining}
              onClick={() => void combine(proof, historical)}
            >
              Download {historical ? "saved " : ""}combined PDF
            </button>
            {!historical && (
              <button
                id="pdf-header-save"
                type="button"
                className={control}
                disabled={!downloadReady || attempted || saved}
                onClick={() => void save()}
              >
                {saving
                  ? "Saving to Claims Desk…"
                  : saved
                    ? "Saved to Claims Desk"
                    : attempted
                      ? "Save attempted — refresh Saved files"
                      : "Save reviewed PDFs to Claims Desk"}
              </button>
            )}
          </div>
          {historical && (
            <p>
              Read-only: opening or downloading does not transform or save
              another record.
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="min-w-0 space-y-5" aria-label="Flexible PDF header swap">
      <header>
        <h2 className="text-lg font-semibold">Flexible PDF header swap</h2>
        <p className="text-sm text-muted-foreground">
          Replace headers on 1–6 ordered PDFs. Leave titles blank to preserve
          their actual native labels. No claim fields are invented.
        </p>
      </header>
      <details className={box}>
        <summary className="min-h-11 cursor-pointer font-semibold">
          Header settings · {settings.companyName} · No logo
        </summary>
        <div className="grid gap-3 sm:grid-cols-2">
          {(
            [
              "companyName",
              "addressLine1",
              "addressLine2",
              "phone",
              "supplementLine",
            ] as const
          ).map(key => (
            <label key={key}>
              {
                {
                  companyName: "Company name",
                  addressLine1: "Address line 1",
                  addressLine2: "Address line 2",
                  phone: "Phone",
                  supplementLine: "Supplement line",
                }[key]
              }
              <input
                id={`pdf-header-${key}`}
                className={field}
                readOnly={settingsQuery.data?.canEdit !== true}
                value={
                  key === "addressLine1"
                    ? settings.addressLines[0]
                    : key === "addressLine2"
                      ? settings.addressLines[1]
                      : settings[key]
                }
                onChange={event => {
                  if (settingsQuery.data?.canEdit !== true) return;
                  invalidate();
                  settingsTouched.current = true;
                  setSettingsDirty(true);
                  setSettingsError("");
                  setSettingsNotice("");
                  const value = event.target.value,
                    previous = settingsRef.current;
                  const next =
                    key === "addressLine1"
                      ? {
                          ...previous,
                          addressLines: [value, previous.addressLines[1]] as [
                            string,
                            string,
                          ],
                        }
                      : key === "addressLine2"
                        ? {
                            ...previous,
                            addressLines: [previous.addressLines[0], value] as [
                              string,
                              string,
                            ],
                          }
                        : { ...previous, [key]: value };
                  settingsRef.current = next;
                  setSettings(next);
                }}
              />
            </label>
          ))}
        </div>
        <p>Logo is off. Shared settings never change document titles.</p>
        {settingsQuery.data?.canEdit === true && (
          <button
            type="button"
            className={control}
            disabled={!settingsDirty || savingSettings || saving}
            onClick={() => void saveSettings()}
          >
            Save header settings
          </button>
        )}
        {settingsNotice && <p role="status">{settingsNotice}</p>}
        {settingsError && <p role="alert">{settingsError}</p>}
      </details>
      {settingsQuery.isLoading && <p role="status">Loading header settings…</p>}
      {!!settingsQuery.error && (
        <p role="alert">
          Header settings could not load.{" "}
          <button
            className={control}
            type="button"
            onClick={() => void settingsQuery.refetch().catch(() => {})}
          >
            Retry settings
          </button>
        </p>
      )}
      <div
        className={`${box} border-dashed`}
        onDragOver={event => event.preventDefault()}
        onDrop={event => {
          event.preventDefault();
          void upload(Array.from(event.dataTransfer.files));
        }}
      >
        <label htmlFor="pdf-header-upload" className="block font-semibold">
          Add original PDFs in order
        </label>
        <input
          id="pdf-header-upload"
          type="file"
          multiple
          accept=".pdf,application/pdf"
          className={`${field} file:min-h-11`}
          onChange={event => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) void upload(files);
          }}
        />
        <p className="text-sm">
          1–6 PDFs · 20 MiB each · 30 MiB combined · up to 150 pages. Bytes,
          URLs, regions and review stay in this session only, never browser
          storage or drafts. Save retains untouched originals.
        </p>
        {reading && <p role="status">Reading and hashing originals…</p>}
      </div>
      <ol className="space-y-4">
        {sources.map((source, index) => (
          <li key={source.id} className={box} data-pdf-document={source.id}>
            <h3 className="break-words font-semibold">
              {index + 1}. {source.filename} · {sizeLabel(source.size)}
            </h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={control}
                aria-label={`Move ${source.filename} up`}
                disabled={index === 0}
                onClick={() => move(source.id, -1)}
              >
                Move up
              </button>
              <button
                type="button"
                className={control}
                aria-label={`Move ${source.filename} down`}
                disabled={index === sources.length - 1}
                onClick={() => move(source.id, 1)}
              >
                Move down
              </button>
              <button
                type="button"
                className={control}
                onClick={() => remove(source.id)}
              >
                Remove {source.filename}
              </button>
              <button
                type="button"
                className={control}
                onClick={() => {
                  try {
                    downloadReceipt(source.url, source.filename);
                  } catch (failure) {
                    invalidate();
                    setError(
                      failureMessage(failure, "Original download failed.")
                    );
                  }
                }}
              >
                Download original {source.filename}
              </button>
            </div>
            <label>
              Replace {source.filename}
              <input
                type="file"
                accept=".pdf,application/pdf"
                className={`${field} file:min-h-11`}
                aria-label={`Replace ${source.filename}`}
                onChange={event => {
                  const files = Array.from(event.target.files ?? []);
                  event.target.value = "";
                  if (files.length) void upload(files, source.id);
                }}
              />
            </label>
            <label>
              Document {index + 1} title / override
              <input
                className={field}
                aria-label={`Title for ${source.filename}`}
                maxLength={80}
                value={source.title}
                placeholder="Blank keeps the actual native label"
                onChange={event =>
                  editSource(source.id, previous => ({
                    ...previous,
                    title: event.target.value,
                  }))
                }
              />
            </label>
            <PdfCustomerDetails
              filename={source.filename}
              sourceSha256={source.sha256}
              edits={source.customer}
              extracted={source.description?.customerFields}
              disabled={saving}
              onChange={customer => {
                if (
                  saveLock.current ||
                  sourcesRef.current.find(item => item.id === source.id)
                    ?.sha256 !== source.sha256
                )
                  return;
                editSource(source.id, previous => ({ ...previous, customer }));
              }}
            />
            {source.description && (
              <div>
                <p>
                  {source.description.recognized
                    ? "Automatic header recognized"
                    : "Manual selection required"}{" "}
                  · {source.description.detectedTitle || "No detected title"} ·{" "}
                  {source.description.pages} pages
                </p>
                <p>{source.description.reason}</p>
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    className="h-5 w-5"
                    type="checkbox"
                    aria-label={`Manual selection for ${source.filename}`}
                    checked={source.manual}
                    disabled={!source.description.recognized}
                    onChange={event =>
                      editSource(source.id, previous => ({
                        ...previous,
                        manual: event.target.checked,
                        regions: {},
                        confirmedHash: undefined,
                      }))
                    }
                  />
                  Manually select headers
                </label>
              </div>
            )}
            {source.manual && source.description && (
              <PdfHeaderSelection
                key={`${source.sha256}:${source.description.pages}`}
                src={source.url}
                filename={source.filename}
                sourceSha256={source.sha256}
                pageCount={source.description.pages}
                pages={source.regions}
                confirmed={source.confirmedHash === source.sha256}
                onChange={(page, rect) => {
                  if (
                    sourcesRef.current.find(item => item.id === source.id)
                      ?.sha256 === source.sha256
                  )
                    editSource(source.id, previous => ({
                      ...previous,
                      regions: { ...previous.regions, [page]: rect },
                      confirmedHash: undefined,
                    }));
                }}
                onConfirm={hash => {
                  if (
                    sourcesRef.current.find(item => item.id === source.id)
                      ?.sha256 === hash
                  )
                    editSource(source.id, previous => ({
                      ...previous,
                      confirmedHash: hash,
                    }));
                }}
                onPreviewError={() => {
                  if (
                    sourcesRef.current.find(item => item.id === source.id)
                      ?.sha256 === source.sha256
                  )
                    editSource(source.id, previous => ({
                      ...previous,
                      confirmedHash: undefined,
                    }));
                }}
              />
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-3">
        <button
          id="pdf-header-analyze"
          type="button"
          className={control}
          disabled={
            !sources.length ||
            reading ||
            busy ||
            saving ||
            savingSettings ||
            settingsQuery.isLoading ||
            !!settingsQuery.error ||
            !!settingsError
          }
          onClick={() => void analyze()}
        >
          Analyze PDFs
        </button>
        <button
          id="pdf-header-transform"
          type="button"
          className={control}
          disabled={
            !analysisCurrent ||
            !sources.every(
              source =>
                manualReady(source) &&
                customerReady(source.customer, source.sha256)
            ) ||
            reading ||
            busy ||
            saving ||
            savingSettings ||
            !!settingsQuery.error ||
            !!settingsError
          }
          onClick={() => void transform()}
        >
          Transform all PDFs
        </button>
      </div>
      {busy && (
        <p role="status">
          Checking the exact current input. Edits discard late results;
          originals are retained.
        </p>
      )}
      {sources.some(source => source.manual && !manualReady(source)) && (
        <p>
          Confirm every page selection for the exact original before
          transforming.
        </p>
      )}
      {!!sources.length && !analysisCurrent && !busy && !reading && (
        <p>
          Analyze PDFs for the current sources, order and settings before
          transforming. Existing regions and originals are retained.
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive p-3 text-destructive"
        >
          {error}
        </p>
      )}
      {result && proofView(result)}
      <section className={box} aria-label="Saved PDF header swaps">
        <h3 className="font-semibold">Saved files</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={control}
            onClick={() => setShowSaved(value => !value)}
          >
            {showSaved ? "Hide saved files" : "Show saved files"}
          </button>
          <button
            type="button"
            className={control}
            disabled={savedQuery.isFetching}
            onClick={() => {
              setShowSaved(true);
              void savedQuery.refetch().catch(failure => {
                savedReadyRef.current = false;
                savedReviewEpoch.current++;
                setSavedReviewed(false);
                setSavedRendered([]);
                setSavedError(
                  failureMessage(failure, "Saved files refresh failed.")
                );
              });
            }}
          >
            Refresh saved files
          </button>
        </div>
        {showSaved && (
          <>
            <p className="text-sm">
              Explicit refresh only; an uncertain save is never automatically
              retried.
            </p>
            {savedQuery.isLoading && <p role="status">Loading saved files…</p>}
            {!!savedQuery.error && (
              <p role="alert">
                Saved files could not load. Refresh to try again.
              </p>
            )}
            <ul>
              {savedQuery.data?.map(record => (
                <li key={record.id} className="my-2">
                  <button
                    type="button"
                    className={control}
                    onClick={() => void openSaved(record.id)}
                  >
                    Open saved #{record.id} ·{" "}
                    {record.files.map(file => file.filename).join(", ")}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {savedId && (
          <button
            type="button"
            className={control}
            onClick={() => void openSaved(savedId)}
          >
            Refresh access to saved #{savedId}
          </button>
        )}
        {opening && <p role="status">Opening and verifying all saved bytes…</p>}
        {savedError && <p role="alert">{savedError}</p>}
        {opened && proofView(opened, true)}
      </section>
    </div>
  );
}
