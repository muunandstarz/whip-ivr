import React, { useEffect, useRef, useState, type ReactNode } from "react";
import { trpc } from "@/lib/trpc";
import {
  buildPdSubroLetter,
  newPdSubroLine,
  pdSubroProposalSchema,
  pdSubroTotals,
  pdSubroCents,
  restorePdSubroDraft,
  serializePdSubroDraft,
  PD_SUBRO_MAX_BYTES,
  PD_SUBRO_MAX_TEXT,
  PD_SUBRO_MAX_LINES,
  type PdSubroForm,
  type PdSubroInput,
  type PdSubroLine,
  type PdSubroProposal,
} from "@shared/pdSubroRebuttal";

export type PdSubroRebuttalProps = {
  initialDraft?: Record<string, unknown>;
  onDraftChange?: (draft: Record<string, string>) => void;
  renderPreview?: (
    text: string,
    filename: string,
    disabled: boolean
  ) => ReactNode;
  /** Optional request adapter; default is the real protected docgen RPC. */
  analyze?: (input: PdSubroInput) => Promise<PdSubroProposal>;
};
const fields: [keyof PdSubroForm, string][] = [
  ["date", "Letter date"],
  ["carrier", "Adverse carrier"],
  ["adjuster", "Carrier adjuster"],
  ["carrierAddress", "Carrier address or email"],
  ["carrierClaimNumber", "Carrier claim number (full)"],
  ["whipClaimNumber", "Whip claim number (full)"],
  ["dateOfLoss", "Date of loss"],
  ["insured", "Carrier insured"],
  ["vehicle", "Insured vehicle"],
  ["demandDate", "Demand date"],
  ["headerDemanded", "Source/header demand total"],
  ["priorPayments", "Verified prior payments (enter 0.00 if none)"],
  ["liabilityPosition", "Handler liability position"],
  ["payee", "Payment payee"],
  ["paymentAddress", "Payment address"],
  ["handler", "Signing handler"],
  ["approvedAmount", "Approved payment amount"],
];
const accepted = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;
const NOTE_MAX_CHARACTERS = 8000;
const NOTE_MAX_BYTES = 32 * 1024;
const noteExample =
  "Cover rear bumper repair and refinish. Do not cover front fender or hood repairs; those are unrelated.";
function validateNote(text: string, allowEmpty = false) {
  if (
    text.length > NOTE_MAX_CHARACTERS ||
    new TextEncoder().encode(text).byteLength > NOTE_MAX_BYTES
  )
    throw new Error(
      "Coverage note must be at most 8000 characters and 32 KiB; nothing is truncated."
    );
  if (
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/.test(text) ||
    /[\ud800-\udbff](?![\udc00-\udfff])|(?:^|[^\ud800-\udbff])[\udc00-\udfff]/.test(
      text
    )
  )
    throw new Error("Coverage note must be UTF-8 plain text, not binary data.");
  if (!allowEmpty && !text.trim())
    throw new Error(
      "Choose or paste a nonempty UTF-8 plain-text coverage note."
    );
  if (!allowEmpty && /^(?:https?:\/\/|www\.)\S+$/i.test(text.trim()))
    throw new Error(
      "Paste coverage instructions, not a URL. Links are never fetched."
    );
  return text;
}
function readNote(file: File, readers: Set<FileReader>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    readers.add(reader);
    const finish = () => readers.delete(reader);
    reader.onerror = () => {
      finish();
      reject(new Error("The local coverage note could not be read."));
    };
    reader.onabort = () => {
      finish();
      reject(new Error("Coverage note reading was canceled."));
    };
    reader.onload = () => {
      finish();
      try {
        if (!(reader.result instanceof ArrayBuffer))
          throw new Error("The local coverage note could not be read.");
        const text = new TextDecoder("utf-8", {
          fatal: true,
          ignoreBOM: true,
        }).decode(reader.result);
        resolve(validateNote(text));
      } catch {
        reject(
          new Error(
            "Choose a nonempty UTF-8 plain-text .txt note up to 8000 characters and 32 KiB; binary, invalid encoding, and oversized notes are not accepted."
          )
        );
      }
    };
    reader.readAsArrayBuffer(file);
  });
}
function decisionLabel(decision: PdSubroLine["decision"]) {
  return {
    allow: "Allow — covered in full",
    exclude: "Not covered — excluded from payment",
    needs_review: "Needs review — unresolved",
    reduce: "Reduce per documented review",
  }[decision];
}
function readBase64(file: File, readers: Set<FileReader>): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    readers.add(reader);
    const finish = () => readers.delete(reader);
    reader.onerror = () => {
      finish();
      reject(
        new Error(
          "The local file could not be read; current rows were preserved."
        )
      );
    };
    reader.onabort = () => {
      finish();
      reject(
        new Error("Source reading was canceled; current rows were preserved.")
      );
    };
    reader.onload = () => {
      finish();
      const result = reader.result;
      if (
        typeof result !== "string" ||
        !result.startsWith("data:") ||
        !result.includes(";base64,")
      ) {
        reject(new Error("Local upload encoding failed."));
        return;
      }
      resolve(result.substring(result.indexOf(";base64,") + 8));
    };
    reader.readAsDataURL(file);
  });
}
export default function PdSubroRebuttal({
  initialDraft,
  onDraftChange,
  renderPreview,
  analyze,
}: PdSubroRebuttalProps) {
  const rpc = trpc.docgen.proposePdSubroRebuttal.useMutation();
  const initial = useRef(restorePdSubroDraft(initialDraft));
  const [form, setForm] = useState(initial.current.form);
  const [lines, setLines] = useState(initial.current.lines);
  const [manualSource, setManualSource] = useState("");
  const [sourceMode, setSourceMode] = useState<"upload" | "manual">("upload");
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState<{
    proposal: PdSubroProposal;
    revision: number;
    run: number;
    mode: PdSubroInput["mode"];
  } | null>(null);
  const [proposalReviewed, setProposalReviewed] = useState(false);
  const [handlerReviewed, setHandlerReviewed] = useState(false);
  const [authorityApproved, setAuthorityApproved] = useState(false);
  const [paymentIssuedConfirmed, setPaymentIssuedConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sourceBasis, setSourceBasis] = useState("");
  const [sourceWarnings, setSourceWarnings] = useState<string[]>([]);
  const [preview, setPreview] = useState<{
    text: string;
    filename: string;
    disabled: boolean;
  } | null>(null);
  const revision = useRef(0),
    run = useRef(0),
    mounted = useRef(true),
    nextId = useRef(0);
  const readers = useRef(new Set<FileReader>());
  const noteReaders = useRef(new Set<FileReader>());
  const noteEpoch = useRef(0);
  const [noteLoading, setNoteLoading] = useState(false);
  const callback = useRef(onDraftChange);
  callback.current = onDraftChange;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
      run.current++;
      readers.current.forEach(reader => reader.abort());
      readers.current.clear();
      noteEpoch.current++;
      noteReaders.current.forEach(reader => reader.abort());
      noteReaders.current.clear();
    };
  }, []);
  useEffect(() => {
    try {
      callback.current?.(serializePdSubroDraft(form, lines));
    } catch {
      /* Invalid in-progress input is not persisted. */
    }
  }, [form, lines]);
  const retireNoteRead = () => {
    noteEpoch.current++;
    noteReaders.current.forEach(reader => reader.abort());
    noteReaders.current.clear();
    setNoteLoading(false);
  };
  const invalidate = () => {
    retireNoteRead();
    revision.current++;
    setPending(null);
    setProposalReviewed(false);
    setPreview(null);
    setHandlerReviewed(false);
    setAuthorityApproved(false);
    setPaymentIssuedConfirmed(false);
    setBusy(false);
    setError("");
  };
  const updateForm = (key: keyof PdSubroForm, value: string) => {
    if (key === "reviewNote") {
      retireNoteRead();
      try {
        validateNote(value, true);
      } catch (failure) {
        setError(
          `${(failure as Error).message} Current note and rows were preserved.`
        );
        return;
      }
      if (value !== form.reviewNote)
        setLines(previous =>
          previous.map(row =>
            row.decisionSource === "coverage_note"
              ? {
                  ...row,
                  decision: "needs_review",
                  supported: row.demanded,
                  reason: "",
                  evidence: "",
                  aiReasoning: "",
                  evidenceConfirmed: false,
                }
              : { ...row, evidenceConfirmed: false }
          )
        );
    }
    invalidate();
    setForm(previous => ({ ...previous, [key]: value }));
  };
  const importNoteText = (text: string) => {
    retireNoteRead();
    try {
      updateForm("reviewNote", validateNote(text));
    } catch (failure) {
      setError(
        `${(failure as Error).message} Current note and rows were preserved.`
      );
    }
  };
  const importNoteFiles = async (files: File[]) => {
    retireNoteRead();
    const ownEpoch = noteEpoch.current;
    const ownRevision = revision.current;
    const current = () =>
      mounted.current &&
      noteEpoch.current === ownEpoch &&
      revision.current === ownRevision;
    const selected = files[0];
    if (
      files.length !== 1 ||
      !selected ||
      !/\.txt$/i.test(selected.name) ||
      (selected.type !== "" && selected.type !== "text/plain") ||
      selected.size < 1 ||
      selected.size > NOTE_MAX_BYTES
    ) {
      setError(
        "Choose one nonempty UTF-8 plain-text .txt note up to 8000 characters and 32 KiB. Current note and rows were preserved."
      );
      return;
    }
    setError("");
    setNoteLoading(true);
    try {
      const text = await readNote(selected, noteReaders.current);
      if (current()) updateForm("reviewNote", text);
    } catch (failure) {
      if (current())
        setError(
          `${(failure as Error).message} Current note and rows were preserved.`
        );
    } finally {
      if (current()) setNoteLoading(false);
    }
  };
  const receiveNoteTransfer = (transfer: DataTransfer | null) => {
    retireNoteRead();
    if (transfer?.files.length) {
      void importNoteFiles(Array.from(transfer.files));
      return;
    }
    if (!transfer || !Array.from(transfer.types).includes("text/plain")) {
      setError(
        "Paste or drop plain text or one .txt file, not HTML or a URL. Current note and rows were preserved."
      );
      return;
    }
    importNoteText(transfer.getData("text/plain"));
  };
  const updateLine = (id: string, patch: Partial<PdSubroLine>) => {
    invalidate();
    setLines(previous =>
      previous.map(row => {
        if (row.id !== id) return row;
        const result = { ...row, ...patch };
        const actualEdit = Object.entries(patch).some(
          ([key, value]) =>
            key !== "evidenceConfirmed" &&
            row[key as keyof PdSubroLine] !== value
        );
        if (actualEdit) {
          result.decisionSource = "manual";
          result.evidenceConfirmed = false;
        }
        if (patch.decision === "allow") result.supported = result.demanded;
        if (result.decision === "exclude") result.supported = "0.00";
        if (patch.demanded !== undefined && result.decision === "allow")
          result.supported = patch.demanded;
        return result;
      })
    );
  };
  const changeSource = (selected: File | null) => {
    invalidate();
    setSourceBasis("");
    setSourceWarnings([]);
    setFile(null);
    readers.current.forEach(reader => reader.abort());
    readers.current.clear();
    if (
      selected &&
      (!accepted.includes(selected.type as (typeof accepted)[number]) ||
        selected.size < 1 ||
        selected.size > PD_SUBRO_MAX_BYTES)
    ) {
      setError(
        "Choose one nonempty PDF, PNG, JPG, or WEBP up to 3 MiB. Current rows were preserved."
      );
      return;
    }
    setFile(selected);
  };
  const requestProposal = async (mode: PdSubroInput["mode"]) => {
    retireNoteRead();
    const ownRevision = revision.current,
      ownRun = ++run.current;
    setPending(null);
    setProposalReviewed(false);
    setBusy(true);
    setError("");
    setPreview(null);
    setHandlerReviewed(false);
    setAuthorityApproved(false);
    setPaymentIssuedConfirmed(false);
    const current = () =>
      mounted.current &&
      revision.current === ownRevision &&
      run.current === ownRun;
    try {
      if (mode === "coverage" && !form.reviewNote.trim())
        throw new Error(
          "Enter a coverage note describing what is and is not covered."
        );
      const input: PdSubroInput = {
        mode,
        manualSource: sourceMode === "manual" ? manualSource : "",
        reviewNote: form.reviewNote,
        instructions: form.instructions,
        lines,
        headerDemanded: form.headerDemanded,
      };
      if (sourceMode === "upload") {
        if (!file)
          throw new Error(
            "Upload the adverse demand or repair estimate, or choose manual source."
          );
        const base64 = await readBase64(file, readers.current);
        if (!current()) return;
        input.upload = {
          fileName: file.name,
          mimeType: file.type as NonNullable<
            PdSubroInput["upload"]
          >["mimeType"],
          base64,
        };
      }
      if (
        sourceMode === "manual" &&
        (!manualSource.trim() || manualSource.length > PD_SUBRO_MAX_TEXT)
      )
        throw new Error(
          `Enter complete manual source text up to ${PD_SUBRO_MAX_TEXT} characters; nothing is silently truncated.`
        );
      const result = pdSubroProposalSchema.parse(
        await (analyze ?? rpc.mutateAsync)(input)
      );
      if (!current()) return;
      setPending({
        proposal: result,
        revision: ownRevision,
        run: ownRun,
        mode,
      });
    } catch (failure) {
      if (current())
        setError(
          `${failure instanceof Error ? failure.message : "AI proposal failed."} Current rows and handler form were preserved; continue manually or retry.`
        );
    } finally {
      if (current()) setBusy(false);
    }
  };
  const applyProposal = () => {
    if (
      !pending ||
      !proposalReviewed ||
      pending.revision !== revision.current ||
      pending.run !== run.current ||
      !mounted.current
    )
      return;
    const proposal = pending.proposal;
    invalidate();
    const manualDecisions = lines.filter(
      row =>
        row.decisionSource !== "coverage_note" &&
        row.decision !== "needs_review"
    );
    const applied = proposal.lines.map(row => {
      const manual =
        pending.mode === "coverage"
          ? manualDecisions.find(previous => previous.id === row.id)
          : undefined;
      const original =
        pending.mode === "coverage"
          ? lines.find(previous => previous.id === row.id)
          : undefined;
      return {
        ...(manual ?? row),
        ...(original
          ? {
              description: original.description,
              demanded: original.demanded,
              sourcePage: original.sourcePage,
            }
          : {}),
        evidenceConfirmed: false,
      };
    });
    if (pending.mode === "coverage")
      for (const previous of lines)
        if (!applied.some(row => row.id === previous.id))
          applied.push({
            ...previous,
            ...(previous.decisionSource === "coverage_note"
              ? {
                  decision: "needs_review" as const,
                  supported: previous.demanded,
                  reason: "",
                  evidence: "",
                  aiReasoning: "",
                }
              : {}),
            evidenceConfirmed: false,
          });
    setLines(applied);
    setForm(previous => ({
      ...previous,
      headerDemanded: proposal.headerDemanded || previous.headerDemanded,
    }));
    setSourceBasis(proposal.sourceBasis);
    setSourceWarnings(proposal.warnings);
  };
  const totals = pdSubroTotals(lines, form.headerDemanded, form.priorPayments);
  const prepare = (final: boolean) => {
    setError("");
    try {
      const text = buildPdSubroLetter(
        form,
        lines,
        { handlerReviewed, authorityApproved, paymentIssuedConfirmed },
        final
      );
      const filename = `${final ? "" : "DRAFT_"}Whip_Subro_Response_${form.whipClaimNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
      setPreview({ text, filename, disabled: !final });
    } catch (failure) {
      setPreview(null);
      setError(
        failure instanceof Error
          ? failure.message
          : "Complete the required fields."
      );
    }
  };
  const dollar = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  const adjustment = (row: PdSubroLine) => {
    try {
      return dollar(pdSubroCents(row.demanded) - pdSubroCents(row.supported));
    } catch {
      return "Review";
    }
  };
  return (
    <section
      aria-label="Whip response to adverse subrogation demand"
      className="min-w-0 space-y-5 [&_input:not([type=checkbox]):not([type=file])]:min-h-11 [&_input:not([type=checkbox]):not([type=file])]:w-full [&_input:not([type=checkbox]):not([type=file])]:rounded-md [&_input:not([type=checkbox]):not([type=file])]:border [&_input:not([type=checkbox]):not([type=file])]:border-input [&_input:not([type=checkbox]):not([type=file])]:bg-background [&_input:not([type=checkbox]):not([type=file])]:px-3 [&_input]:text-foreground [&_select]:min-h-11 [&_select]:w-full [&_select]:rounded-md [&_select]:border [&_select]:border-input [&_select]:bg-background [&_select]:px-3 [&_select]:text-foreground [&_textarea]:w-full [&_textarea]:min-h-20 [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:border-input [&_textarea]:bg-background [&_textarea]:p-3 [&_textarea]:text-foreground [&_button]:min-h-11 [&_button]:rounded-md [&_button]:border [&_button]:border-input [&_button]:bg-background [&_button]:px-4 [&_button]:py-2 [&_button]:font-medium [&_button]:text-foreground [&_button:hover]:border-[#ff6221] [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-50 [&_th]:p-2 [&_th]:text-left [&_td]:p-2 [&_td]:align-top [&_fieldset]:min-w-0 [&_label]:min-w-0"
    >
      <header>
        <h2 className="text-lg font-semibold">
          Subro rebuttal — Whip responding to an adverse carrier
        </h2>
        <p className="text-sm text-muted-foreground">
          PD SOP page 17. Upload the adverse carrier’s full demand or a complete
          repair estimate, review the proposed lines, and apply your documented
          decisions before preparing the response.
        </p>
      </header>
      <fieldset className="min-w-0 border rounded-lg p-4 space-y-3">
        <legend>Demand / estimate source</legend>
        <label htmlFor="pd-subro-source-mode">Source mode</label>
        <select
          id="pd-subro-source-mode"
          value={sourceMode}
          onChange={event => {
            invalidate();
            setSourceMode(event.target.value as "upload" | "manual");
            setFile(null);
            setManualSource("");
            setSourceBasis("");
            setSourceWarnings([]);
            readers.current.forEach(reader => reader.abort());
          }}
        >
          <option value="upload">Local upload</option>
          <option value="manual">Manual source / no AI required</option>
        </select>
        {sourceMode === "upload" ? (
          <>
            <label htmlFor="pd-subro-file">
              Full demand OR repair estimate (one file)
            </label>
            <input
              id="pd-subro-file"
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              onChange={event => changeSource(event.target.files?.[0] ?? null)}
            />
            {file && <p>Selected: {file.name}. Not saved in the draft.</p>}
            <button
              type="button"
              onClick={() => {
                changeSource(null);
                const element = document.getElementById(
                  "pd-subro-file"
                ) as HTMLInputElement | null;
                if (element) element.value = "";
              }}
            >
              Clear source
            </button>
          </>
        ) : (
          <>
            <label htmlFor="pd-subro-manual-source">
              Complete manual source facts / estimate text (not saved)
            </label>
            <textarea
              id="pd-subro-manual-source"
              value={manualSource}
              onChange={event => {
                invalidate();
                setManualSource(event.target.value);
                setSourceBasis("");
                setSourceWarnings([]);
              }}
              rows={5}
            />
            <p>
              {manualSource.length} / {PD_SUBRO_MAX_TEXT} characters. Manual
              line entry works without Claude.
            </p>
          </>
        )}
        <p className="text-sm">
          One upload up to 3 MiB (4 MiB base64), PDF up to 80 pages / 60,000
          extracted characters. Every PDF page must be text-readable;
          scans/mixed image-only pages fail clearly, no OCR or silent
          truncation. Single PNG/JPG/WEBP images use only verified native Claude
          vision; otherwise use manual source. More than 60 meaningful lines or
          an incomplete model answer must be handled manually, never silently
          capped.
        </p>
      </fieldset>
      <div className="grid min-w-0 grid-cols-1 md:grid-cols-2 gap-3">
        {fields.map(([key, label]) => (
          <label key={key} htmlFor={`pd-subro-${key}`} className="text-sm">
            {label}
            <input
              type={
                ["date", "dateOfLoss", "demandDate"].includes(key)
                  ? "date"
                  : "text"
              }
              className="block w-full border rounded p-2"
              id={`pd-subro-${key}`}
              value={form[key]}
              onChange={event => updateForm(key, event.target.value)}
            />
          </label>
        ))}
      </div>
      <fieldset className="min-w-0 border rounded-lg p-4 space-y-3">
        <legend>Coverage note</legend>
        <label htmlFor="pd-subro-reviewNote" className="block">
          Coverage note — what is / is not covered
        </label>
        <textarea
          id="pd-subro-reviewNote"
          className="block w-full border rounded p-2"
          rows={4}
          value={form.reviewNote}
          placeholder={noteExample}
          aria-describedby="pd-subro-note-help"
          onChange={event => updateForm("reviewNote", event.target.value)}
          onPaste={event => {
            event.preventDefault();
            receiveNoteTransfer(event.clipboardData);
          }}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            receiveNoteTransfer(event.dataTransfer);
          }}
        />
        <p id="pd-subro-note-help" className="text-sm">
          Example: {noteExample} Paste or drop plain text to replace the exact
          note, or browse one UTF-8 .txt file. Up to 8000 characters / 32 KiB;
          no truncation, HTML rendering, URL fetching, PDF/Word import, or OCR.
          Only the note text is saved, never its file or bytes. Editing the note
          retires prior coverage-note decisions; manual overrides stay.
        </p>
        <p>
          {form.reviewNote.length} / {NOTE_MAX_CHARACTERS} characters
        </p>
        <label htmlFor="pd-subro-note-file">Browse .txt coverage note</label>
        <input
          id="pd-subro-note-file"
          type="file"
          accept=".txt,text/plain"
          aria-describedby="pd-subro-note-help"
          onChange={event => {
            const selected = Array.from(event.target.files ?? []);
            event.target.value = "";
            void importNoteFiles(selected);
          }}
        />
        <button
          id="pd-subro-note-clear"
          type="button"
          onClick={() => updateForm("reviewNote", "")}
        >
          Clear coverage note
        </button>
        {noteLoading && <p role="status">Reading local coverage note…</p>}
      </fieldset>
      <label htmlFor="pd-subro-instructions" className="block">
        Handler instructions: items to allow / not deduct / reduce / leave for
        review
        <textarea
          id="pd-subro-instructions"
          className="block w-full border rounded p-2"
          rows={3}
          value={form.instructions}
          onChange={event => updateForm("instructions", event.target.value)}
        />
      </label>
      <p className="text-sm">
        Enter binding allow/exclude/reduce/needs-review decisions below.
        Exclusions and reductions require your exact supported amount, exact
        note reason, and documented evidence confirmation. Claude may explain
        proposals, but cannot turn missing photos into proof or invent taxes,
        duplicates, policy, authority, or payments. A note is handler evidence,
        not a fresh legal opinion.
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          id="pd-subro-coverage"
          type="button"
          className="!border-[#ff6221] !bg-[#ff6221] !text-white"
          disabled={
            !form.reviewNote.trim() ||
            (sourceMode === "upload" ? !file : !manualSource.trim())
          }
          onClick={() => void requestProposal("coverage")}
        >
          Match coverage note to repairs with Claude
        </button>
        <button
          id="pd-subro-extract"
          type="button"
          onClick={() => void requestProposal("extract")}
        >
          Extract meaningful lines with Claude
        </button>
        <button
          id="pd-subro-review"
          type="button"
          disabled={!lines.length}
          onClick={() => void requestProposal("review")}
        >
          Propose instructed review with Claude
        </button>
        {busy && (
          <span role="status">
            Claude proposal pending… You may edit, change source, or start a
            replacement run; obsolete results cannot apply.
          </span>
        )}
      </div>
      {pending && (
        <aside
          className="min-w-0 border rounded p-4 space-y-3"
          aria-label="Pending AI proposal"
        >
          <h3>Pending proposal — not applied</h3>
          <p>{pending.proposal.sourceBasis}</p>
          {pending.proposal.warnings.map((warning, index) => (
            <p key={index}>{warning}</p>
          ))}
          <div className="min-w-0 max-w-full overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Line / page</th>
                  <th>Demanded</th>
                  <th>Supported</th>
                  <th>Decision</th>
                  <th>Exact reason / evidence / proposed reasoning</th>
                </tr>
              </thead>
              <tbody>
                {pending.proposal.lines.map(row => (
                  <tr key={row.id}>
                    <td>
                      {row.description} / {row.sourcePage}
                    </td>
                    <td>{row.demanded}</td>
                    <td>{row.supported}</td>
                    <td>{decisionLabel(row.decision)}</td>
                    <td>
                      {row.reason}
                      <br />
                      {row.evidence}
                      <br />
                      {row.aiReasoning}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <label>
            <input
              id="pd-subro-proposal-reviewed"
              type="checkbox"
              checked={proposalReviewed}
              onChange={event => setProposalReviewed(event.target.checked)}
            />
            I reviewed this proposal against the current source, coverage note,
            and handler instructions.
          </label>
          <button
            id="pd-subro-apply"
            type="button"
            disabled={!proposalReviewed}
            onClick={applyProposal}
          >
            Apply reviewed proposal to editable table
          </button>
          <button
            type="button"
            onClick={() => {
              setPending(null);
              setProposalReviewed(false);
            }}
          >
            Discard proposal
          </button>
        </aside>
      )}
      <fieldset className="min-w-0 border rounded p-4">
        <legend>Editable line decisions — manual entry always available</legend>
        <div className="min-w-0 max-w-full overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th>Line / source</th>
                <th>Demanded</th>
                <th>Supported</th>
                <th>Decision</th>
                <th>Exact reason / documented evidence</th>
                <th>Adjustment</th>
                <th>Remove</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((row, index) => (
                <tr key={row.id} data-line-id={row.id}>
                  <td>
                    <label>
                      Line {index + 1}
                      <input
                        aria-label={`Line ${index + 1} description`}
                        value={row.description}
                        onChange={event =>
                          updateLine(row.id, {
                            description: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Page/source
                      <input
                        aria-label={`Line ${index + 1} source`}
                        value={row.sourcePage}
                        onChange={event =>
                          updateLine(row.id, { sourcePage: event.target.value })
                        }
                      />
                    </label>
                  </td>
                  <td>
                    <input
                      aria-label={`Line ${index + 1} demanded`}
                      value={row.demanded}
                      onChange={event =>
                        updateLine(row.id, { demanded: event.target.value })
                      }
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Line ${index + 1} supported`}
                      value={row.supported}
                      onChange={event =>
                        updateLine(row.id, { supported: event.target.value })
                      }
                    />
                  </td>
                  <td>
                    <select
                      aria-label={`Line ${index + 1} decision`}
                      value={row.decision}
                      onChange={event =>
                        updateLine(row.id, {
                          decision: event.target
                            .value as PdSubroLine["decision"],
                        })
                      }
                    >
                      <option value="needs_review">
                        Needs review — no authorized deduction
                      </option>
                      <option value="allow">Allow — do not deduct</option>
                      <option value="reduce">
                        Reduce per documented review
                      </option>
                      <option value="exclude">
                        Not covered — excluded from payment
                      </option>
                    </select>
                    <p>{decisionLabel(row.decision)}</p>
                    <p>
                      {row.decisionSource === "coverage_note"
                        ? "Coverage-note proposal — editable; confirm evidence before finalizing"
                        : "Manual handler decision / override"}
                    </p>
                  </td>
                  <td>
                    <textarea
                      aria-label={`Line ${index + 1} exact reason`}
                      value={row.reason}
                      onChange={event =>
                        updateLine(row.id, { reason: event.target.value })
                      }
                    />
                    <textarea
                      aria-label={`Line ${index + 1} evidence`}
                      value={row.evidence}
                      onChange={event =>
                        updateLine(row.id, { evidence: event.target.value })
                      }
                    />
                    <label>
                      <input
                        aria-label={`Line ${index + 1} evidence confirmed`}
                        type="checkbox"
                        checked={row.evidenceConfirmed}
                        onChange={event =>
                          updateLine(row.id, {
                            evidenceConfirmed: event.target.checked,
                          })
                        }
                      />
                      I verified this documented evidence.
                    </label>
                    {row.aiReasoning && (
                      <p>AI proposal only: {row.aiReasoning}</p>
                    )}
                  </td>
                  <td>{adjustment(row)}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Remove line ${index + 1}`}
                      onClick={() => {
                        invalidate();
                        setLines(previous =>
                          previous.filter(item => item.id !== row.id)
                        );
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          id="pd-subro-add"
          type="button"
          disabled={lines.length >= PD_SUBRO_MAX_LINES}
          onClick={() => {
            invalidate();
            let id: string;
            do {
              id = `manual-${++nextId.current}`;
            } while (lines.some(row => row.id === id));
            setLines(previous => [...previous, newPdSubroLine(id)]);
          }}
        >
          Add manual line
        </button>
      </fieldset>
      {sourceBasis && (
        <p>
          Applied source basis: {sourceBasis}. Any later table edits are handler
          edits; verify them against the source.
        </p>
      )}
      {sourceWarnings.map((warning, index) => (
        <p key={`source-${index}`}>{warning}</p>
      ))}
      <p id="pd-subro-coverage-summary" aria-label="Applied coverage summary">
        Applied coverage: Covered{" "}
        {
          lines.filter(
            row => row.decision === "allow" || row.decision === "reduce"
          ).length
        }
        {" · "}Excluded {lines.filter(row => row.decision === "exclude").length}
        {" · "}Unresolved{" "}
        {lines.filter(row => row.decision === "needs_review").length}. Excluded
        demand rows remain in the table and demand total; supported payment is
        0.00. Undo an exclusion with Allow, or use Needs review / Reduce for a
        manual override.
      </p>
      <div aria-label="Exact cent totals">
        Demanded {dollar(totals.demanded)} · Supported{" "}
        {dollar(totals.supported)} · Less adjustments{" "}
        {dollar(totals.adjustments)} · Less prior payments{" "}
        {dollar(totals.priorPayments)} · Proposed payment{" "}
        {dollar(totals.payment)}
      </div>
      {[...totals.blockers, ...totals.warnings].map((warning, index) => (
        <p key={`total-${index}`} className="text-sm">
          {warning}
        </p>
      ))}
      <fieldset className="min-w-0 border rounded p-4 space-y-2">
        <legend>
          Handler review and payment status — never restored as confirmed
        </legend>
        <label className="block">
          <input
            id="pd-subro-handler-reviewed"
            type="checkbox"
            checked={handlerReviewed}
            onChange={event => {
              retireNoteRead();
              setHandlerReviewed(event.target.checked);
              setPreview(null);
            }}
          />
          I reviewed all current source lines, exact reasons, evidence, totals,
          prior payments, and handler instructions.
        </label>
        <label className="block">
          <input
            id="pd-subro-authority"
            type="checkbox"
            checked={authorityApproved}
            onChange={event => {
              retireNoteRead();
              setAuthorityApproved(event.target.checked);
              setPreview(null);
            }}
          />
          Payment authority is approved for the entered approved amount.
        </label>
        <label className="block">
          <input
            id="pd-subro-payment-confirmed"
            type="checkbox"
            checked={paymentIssuedConfirmed}
            onChange={event => {
              retireNoteRead();
              setPaymentIssuedConfirmed(event.target.checked);
              setPreview(null);
            }}
          />
          I explicitly confirm that payment is being issued to the stated
          payee/address.
        </label>
        <p>
          No payment is issued or recorded by this tool. Without approved
          authority, matching amount, and explicit payment confirmation, only
          neutral pending-payment draft wording is available, not final export.
        </p>
        <button
          id="pd-subro-draft"
          type="button"
          onClick={() => prepare(false)}
        >
          Build pending-payment draft
        </button>
        <button
          id="pd-subro-final"
          type="button"
          disabled={
            !handlerReviewed ||
            !authorityApproved ||
            !paymentIssuedConfirmed ||
            !!totals.blockers.length ||
            totals.headerMismatch
          }
          onClick={() => prepare(true)}
        >
          Build final payment-issued letter
        </button>
      </fieldset>
      {error && (
        <p role="alert" className="whitespace-pre-line">
          {error}
        </p>
      )}
      {preview && (
        <div aria-label="Subrogation letter preview">
          {renderPreview ? (
            renderPreview(preview.text, preview.filename, preview.disabled)
          ) : (
            <pre className="whitespace-pre-wrap">{preview.text}</pre>
          )}
        </div>
      )}
    </section>
  );
}
