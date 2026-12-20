
"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  FileText,
  Upload,
  ShieldCheck,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Plus,
  X,
  Loader2,
  CircleAlert,
  CircleCheck,
} from "lucide-react";
import { processIndependently } from "@/lib/independent-batch";

// ==========================================
// TYPES
// ==========================================

type InvoiceData = {
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  subtotal: number | null;
  tax_amount: number | null;
  total_amount: number | null;
  line_items: {
    description: string;
    quantity: number | null;
    unit_price: number | null;
    amount: number | null;
  }[];
  payment_status: "PAID" | "UNPAID" | "UNKNOWN";
  currency_inferred: boolean;
  extraction_notes: string[];
};

type ValidationIssue = {
  field: string;
  severity: "ERROR" | "WARNING";
  message: string;
};

type ValidationData = {
  status: "PASS" | "REVIEW" | "FAIL";
  total_checks: number;
  passed_checks: number;
  failed_checks: number;
  issues: ValidationIssue[];
};

type SavedInvoice = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  total_amount: string | null;
  payment_status: string | null;
  validation_status: "PASS" | "REVIEW" | "FAIL";
  original_file_name: string | null;
  created_at: string;
};

type DashboardStatistics = {
  total: number;
  passed: number;
  review: number;
  failed: number;
  potential_duplicates: number;
};

type ProcessingStatus =
  | "WAITING"
  | "UPLOADING"
  | "EXTRACTING"
  | "VALIDATING"
  | "CHECKING_DUPLICATES"
  | "COMPLETED"
  | "FAILED";

type DuplicateMatch = {
  invoice_id: string;
  kind: "EXACT" | "POTENTIAL";
  reason: string;
};

type ProcessedFileResult = {
  invoice: InvoiceData;
  validation: ValidationData;
  saved_invoice_id: string;
  duplicate_match: DuplicateMatch | null;
};

type UploadItem = {
  id: string;
  file: File;
  status: ProcessingStatus;
  error?: string;
  localError?: string;
  result?: ProcessedFileResult;
};

type ProgressEvent = {
  type: "progress";
  file_id?: string;
  status?: ProcessingStatus;
};

type ResultEvent = {
  type: "result";
  file_id?: string;
  success?: boolean;
  error?: string;
  invoice?: InvoiceData;
  validation?: ValidationData;
  saved_invoice_id?: string;
  duplicate_match?: DuplicateMatch | null;
};

type StreamEvent = ProgressEvent | ResultEvent;

const MAX_FILES_PER_BATCH = 10;
const MAX_INVOICE_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_INVOICE_TYPES = ["application/pdf", "image/png", "image/jpeg"];

const PROCESSING_LABELS: Record<ProcessingStatus, string> = {
  WAITING: "Waiting",
  UPLOADING: "Uploading",
  EXTRACTING: "Extracting",
  VALIDATING: "Validating",
  CHECKING_DUPLICATES: "Checking duplicates",
  COMPLETED: "Completed",
  FAILED: "Failed",
};

// ==========================================
// MAIN COMPONENT
// ==========================================

export default function Home() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const processingRef = useRef(false);

  const [selectedFiles, setSelectedFiles] = useState<UploadItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadSuccess, setUploadSuccess] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [invoiceData, setInvoiceData] =
    useState<InvoiceData | null>(null);

  const [validationData, setValidationData] =
    useState<ValidationData | null>(null);

  const [savedInvoices, setSavedInvoices] = useState<SavedInvoice[]>([]);
  const [statistics, setStatistics] = useState<DashboardStatistics>({
    total: 0,
    passed: 0,
    review: 0,
    failed: 0,
    potential_duplicates: 0,
  });
  const [invoicesLoading, setInvoicesLoading] = useState(true);
  const [invoicesError, setInvoicesError] = useState("");

  async function loadInvoices() {
    setInvoicesLoading(true);
    setInvoicesError("");

    try {
      const response = await fetch("/api/analyze", {
        method: "GET",
        cache: "no-store",
      });

      const result: {
        success?: boolean;
        error?: string;
        invoices?: SavedInvoice[];
        statistics?: DashboardStatistics;
      } = await response.json();

      if (
        !response.ok ||
        !result.success ||
        !Array.isArray(result.invoices) ||
        !result.statistics
      ) {
        throw new Error(result.error || "Failed to retrieve invoices.");
      }

      setSavedInvoices(result.invoices);
      setStatistics(result.statistics);
    } catch (error) {
      console.error("Dashboard loading error:", error);
      setInvoicesError(
        error instanceof Error ? error.message : "Unable to load invoices."
      );
    } finally {
      setInvoicesLoading(false);
    }
  }

  useEffect(() => {
    // Defer the initial request to a microtask so state updates happen
    // after the effect body has completed.
    void Promise.resolve().then(() => loadInvoices());
  }, []);

  // ==========================================
  // FILE SELECTION
  // ==========================================

  function getLocalFileError(file: File): string | undefined {
    const extension = file.name.toLowerCase().split(".").pop();
    const typeIsAllowed =
      ALLOWED_INVOICE_TYPES.includes(file.type) ||
      (!file.type && ["pdf", "png", "jpg", "jpeg"].includes(extension ?? ""));

    if (!typeIsAllowed) return "Only PDF, PNG and JPG files are allowed.";
    if (file.size === 0 || file.size > MAX_INVOICE_FILE_SIZE) {
      return "File must be between 1 byte and 10 MB.";
    }
    return undefined;
  }

  function addFiles(files: File[]) {
    setUploadMessage("");
    setUploadSuccess(false);
    if (files.length === 0) return;

    if (selectedFiles.length + files.length > MAX_FILES_PER_BATCH) {
      setUploadMessage(`A batch can contain at most ${MAX_FILES_PER_BATCH} files. Remove files or clear completed entries to start another batch.`);
      return;
    }

    setSelectedFiles((current) => [
      ...current,
      ...files.map((file) => {
        const localError = getLocalFileError(file);
        return {
          id: crypto.randomUUID(),
          file,
          status: localError ? "FAILED" as const : "WAITING" as const,
          error: localError,
          localError,
        };
      }),
    ]);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = "";
  }

  function updateUploadItem(id: string, update: Partial<UploadItem>) {
    setSelectedFiles((current) =>
      current.map((item) => item.id === id ? { ...item, ...update } : item)
    );
  }

  async function processFiles(items: UploadItem[]) {
    if (processingRef.current || items.length === 0) return;
    const processable = items.filter((item) => !item.localError);
    if (processable.length === 0) return;

    processingRef.current = true;
    setLoading(true);
    setUploadMessage("");
    setUploadSuccess(false);
    let completedCount = 0;
    let failedCount = 0;
    const localFailureCount = selectedFiles.filter(
      (item) => item.status === "FAILED" && item.localError
    ).length;

    const outcomes = await processIndependently(processable, async (item) => {
      updateUploadItem(item.id, { status: "UPLOADING", error: undefined, result: undefined });
      let receivedResult = false;
      let savedResult: ProcessedFileResult | null = null;
      let failureMessage = "The invoice was not saved. Please retry this file.";

        const formData = new FormData();
        formData.append("file", item.file);
        formData.append("file_id", item.id);

        const response = await fetch("/api/analyze", {
          method: "POST",
          headers: { Accept: "application/x-ndjson" },
          body: formData,
        });

        const contentType = response.headers.get("content-type") ?? "";
        if (!contentType.includes("application/x-ndjson")) {
          const result: { success?: boolean; error?: string } = await response.json();
          throw new Error(result.error || "The invoice processing service returned an unexpected response.");
        }
        if (!response.body) throw new Error("The invoice processing stream was unavailable.");

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = "";

        const handleEvent = (line: string) => {
          if (!line.trim()) return;
          const event = JSON.parse(line) as StreamEvent;
          if (event.type === "progress") {
            if (event.status) updateUploadItem(item.id, { status: event.status });
            return;
          }

          receivedResult = true;
          if (
            event.success &&
            event.invoice &&
            event.validation &&
            event.saved_invoice_id
          ) {
            savedResult = {
              invoice: event.invoice,
              validation: event.validation,
              saved_invoice_id: event.saved_invoice_id,
              duplicate_match: event.duplicate_match ?? null,
            };
          } else {
            failureMessage = event.error || failureMessage;
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          pending += decoder.decode(value, { stream: !done });
          const lines = pending.split("\n");
          pending = lines.pop() ?? "";
          for (const line of lines) handleEvent(line);
          if (done) break;
        }
        if (pending.trim()) handleEvent(pending);
        if (!receivedResult) throw new Error("Processing ended before a save result was received.");
      if (!savedResult) throw new Error(failureMessage);
      return savedResult as ProcessedFileResult;
    });

    for (const outcome of outcomes) {
      if (outcome.success) {
        completedCount++;
        updateUploadItem(outcome.item.id, {
          status: "COMPLETED",
          error: undefined,
          result: outcome.result,
        });
        setInvoiceData(outcome.result.invoice);
        setValidationData(outcome.result.validation);
      } else {
        failedCount++;
        updateUploadItem(outcome.item.id, { status: "FAILED", error: outcome.error });
      }
    }

    processingRef.current = false;
    setLoading(false);
    const totalFailedCount = failedCount + localFailureCount;
    setUploadSuccess(totalFailedCount === 0);
    setUploadMessage(
      `${completedCount} invoice${completedCount === 1 ? "" : "s"} saved; ${totalFailedCount} failed. Failed files can be retried without reprocessing completed files.`
    );
    if (completedCount > 0) await loadInvoices();
  }

  function startWaitingFiles() {
    void processFiles(selectedFiles.filter((item) => item.status === "WAITING"));
  }

  function retryFailedFiles() {
    void processFiles(selectedFiles.filter((item) => item.status === "FAILED" && !item.localError));
  }

  function removeFile(id: string) {
    if (processingRef.current) return;
    setSelectedFiles((current) => current.filter((item) => item.id !== id));
    setUploadMessage("");
    setUploadSuccess(false);
  }

  // ==========================================
  // VALIDATION STATUS STYLING
  // ==========================================

  function getStatusStyle(status: string) {
    switch (status) {
      case "PASS":
        return {
          color: "text-emerald-700",
          background: "bg-emerald-50",
          border: "border-emerald-200",
          label: "All checks passed",
        };

      case "FAIL":
        return {
          color: "text-red-700",
          background: "bg-red-50",
          border: "border-red-200",
          label: "Validation failed",
        };

      default:
        return {
          color: "text-amber-700",
          background: "bg-amber-50",
          border: "border-amber-200",
          label: "Manual review required",
        };
    }
  }

  const invoiceFields = invoiceData
    ? [
        ["Supplier", invoiceData.supplier_name],
        ["Invoice Number", invoiceData.invoice_number],
        ["Invoice Date", invoiceData.invoice_date],
        ["Due Date", invoiceData.due_date],
        [
          "Currency",
          invoiceData.currency
            ? `${invoiceData.currency}${
                invoiceData.currency_inferred
                  ? " (Inferred)"
                  : ""
              }`
            : null,
        ],
        ["Subtotal", invoiceData.subtotal],
        ["Tax Amount", invoiceData.tax_amount],
        ["Total Amount", invoiceData.total_amount],
      ]
    : [];

  // ==========================================
  // RENDER
  // ==========================================

  return (
    <div className="p-5 sm:p-7 lg:p-10">

            {/* WELCOME */}

            <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="mb-2 text-sm font-semibold text-emerald-700">
                  DOCUMENT INTELLIGENCE
                </p>

                <h1 className="text-3xl font-bold tracking-tight">
                  Good morning.
                </h1>

                <p className="mt-2 text-sm text-gray-500">
                  Extract, validate and review supplier invoices.
                </p>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 font-semibold text-white hover:bg-emerald-900"
              >
                <Plus size={19} />
                New invoice
              </button>
            </div>

            {/* STATISTICS */}

            <div className="mb-8 grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard
                title="Total invoices"
                value={invoicesLoading || invoicesError ? "—" : String(statistics.total)}
                subtitle="Processed documents"
                icon={<FileText />}
              />

              <StatCard
                title="Passed checks"
                value={invoicesLoading || invoicesError ? "—" : String(statistics.passed)}
                subtitle="Invoices passing validation"
                icon={<CheckCircle2 />}
              />

              <StatCard
                title="Needs attention"
                value={
                  invoicesLoading || invoicesError
                    ? "—"
                    : String(statistics.review + statistics.failed)
                }
                subtitle="Review or failed validation"
                icon={<AlertTriangle />}
              />

              <StatCard
                title="Potential duplicates"
                value={
                  invoicesLoading || invoicesError
                    ? "—"
                    : String(statistics.potential_duplicates)
                }
                subtitle="Flagged for manual comparison"
                icon={<ShieldCheck />}
              />

            </div>

            {/* MULTI-FILE UPLOAD */}
<div className="mb-8 rounded-2xl border border-gray-200 bg-white p-6 sm:p-7">
  <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
    <div>
      <h2 className="text-lg font-bold">Upload invoices</h2>
      <p className="mt-1 text-sm text-gray-500">
        Select or drop up to 10 PDF, PNG or JPG files. Each file is extracted, validated and saved independently.
      </p>
      <p className="mt-1 text-xs text-gray-400">Maximum 10 MB per file. A duplicate warning always requires human review.</p>
    </div>
    <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-600">
      {selectedFiles.length}/{MAX_FILES_PER_BATCH} files
    </span>
  </div>

  <div
    role="region"
    aria-label="Invoice file drop area"
    onDragOver={(event) => { event.preventDefault(); setIsDragging(true); }}
    onDragLeave={() => setIsDragging(false)}
    onDrop={(event) => {
      event.preventDefault();
      setIsDragging(false);
      addFiles(Array.from(event.dataTransfer.files));
    }}
    className={`flex flex-col items-center rounded-xl border-2 border-dashed px-5 py-9 text-center transition ${isDragging ? "border-emerald-600 bg-emerald-50" : "border-gray-300 bg-gray-50"}`}
  >
    <div className="mb-3 rounded-xl bg-emerald-100 p-3 text-emerald-800">
      <Upload size={25} />
    </div>
    <h3 className="font-semibold">Drop multiple invoice files here</h3>
    <p className="mt-1 text-sm text-gray-500">PDF, PNG or JPG · up to 10 files per batch</p>
    <input
      ref={fileInputRef}
      type="file"
      accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
      multiple
      hidden
      disabled={loading}
      onChange={handleFileChange}
    />
    <button
      type="button"
      onClick={() => fileInputRef.current?.click()}
      disabled={loading}
      className="mt-4 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-gray-100 disabled:opacity-50"
    >
      Choose files
    </button>
  </div>

  {selectedFiles.length > 0 && (
    <div className="mt-5 space-y-3" aria-live="polite">
      {selectedFiles.map((item) => {
        const active = ["UPLOADING", "EXTRACTING", "VALIDATING", "CHECKING_DUPLICATES"].includes(item.status);
        const statusColor = item.status === "COMPLETED"
          ? "bg-emerald-50 text-emerald-800"
          : item.status === "FAILED"
            ? "bg-red-50 text-red-800"
            : active
              ? "bg-blue-50 text-blue-800"
              : "bg-gray-100 text-gray-700";

        return (
          <article key={item.id} className="rounded-xl border border-gray-200 bg-white p-4 text-left">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="rounded-lg bg-emerald-50 p-2.5 text-emerald-800">
                  <FileText size={20} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{item.file.name}</p>
                  <p className="text-xs text-gray-500">{(item.file.size / (1024 * 1024)).toFixed(2)} MB</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${statusColor}`}>
                  {active ? <Loader2 size={14} className="animate-spin" /> : item.status === "COMPLETED" ? <CheckCircle2 size={14} /> : item.status === "FAILED" ? <AlertTriangle size={14} /> : <Clock size={14} />}
                  {PROCESSING_LABELS[item.status]}
                </span>
                <button
                  type="button"
                  onClick={() => removeFile(item.id)}
                  disabled={loading}
                  aria-label={`Remove ${item.file.name} from this batch`}
                  className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600 disabled:opacity-40"
                >
                  <X size={17} />
                </button>
              </div>
            </div>

            {item.error && (
              <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{item.error}</p>
            )}

            {item.result && (
              <div className="mt-4 border-t border-gray-100 pt-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-3 py-1 text-xs font-bold ${item.result.validation.status === "PASS" ? "bg-emerald-50 text-emerald-800" : item.result.validation.status === "FAIL" ? "bg-red-50 text-red-800" : "bg-amber-50 text-amber-900"}`}>
                    Validation: {item.result.validation.status}
                  </span>
                  {item.result.duplicate_match && (
                    <span className="rounded-full bg-orange-100 px-3 py-1 text-xs font-extrabold tracking-wide text-orange-950 ring-2 ring-orange-300">
                      POTENTIAL DUPLICATE
                    </span>
                  )}
                  <Link href={`/invoices/${encodeURIComponent(item.result.saved_invoice_id)}`} className="text-xs font-bold text-emerald-800 underline underline-offset-2">
                    Open saved invoice
                  </Link>
                </div>

                <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                  <p><span className="text-gray-500">Supplier:</span> {item.result.invoice.supplier_name || "Not identified"}</p>
                  <p><span className="text-gray-500">Invoice number:</span> {item.result.invoice.invoice_number || "Not identified"}</p>
                  <p><span className="text-gray-500">Invoice date:</span> {item.result.invoice.invoice_date || "Not identified"}</p>
                  <p><span className="text-gray-500">Due date:</span> {item.result.invoice.due_date || "Not identified"}</p>
                  <p><span className="text-gray-500">Currency:</span> {item.result.invoice.currency || "Not identified"}</p>
                  <p><span className="text-gray-500">Subtotal:</span> {item.result.invoice.subtotal ?? "Not identified"}</p>
                  <p><span className="text-gray-500">Tax:</span> {item.result.invoice.tax_amount ?? "Not identified"}</p>
                  <p><span className="text-gray-500">Total:</span> {item.result.invoice.total_amount ?? "Not identified"}</p>
                </div>

                {item.result.duplicate_match && (
                  <p className="mt-3 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-950">
                    {item.result.duplicate_match.reason} Compare with{" "}
                    <Link href={`/invoices/${encodeURIComponent(item.result.duplicate_match.invoice_id)}`} className="font-bold underline underline-offset-2">the existing invoice</Link>. This warning is not proof of fraud or a payment decision.
                  </p>
                )}

                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-gray-700">
                    {item.result.invoice.line_items.length} line items · {item.result.validation.issues.length} validation findings
                  </summary>
                  <div className="mt-2 space-y-2">
                    {item.result.invoice.line_items.map((line, index) => (
                      <p key={`${item.id}-line-${index}`} className="rounded-lg bg-gray-50 p-2 text-gray-700">
                        {line.description} · Qty {line.quantity ?? "—"} · Unit {line.unit_price ?? "—"} · Amount {line.amount ?? "—"}
                      </p>
                    ))}
                    {item.result.validation.issues.map((issue, index) => (
                      <p key={`${item.id}-issue-${index}`} className="rounded-lg bg-amber-50 p-2 text-amber-900">
                        {issue.severity} · {issue.field}: {issue.message}
                      </p>
                    ))}
                  </div>
                </details>
              </div>
            )}
          </article>
        );
      })}
    </div>
  )}

  <div className="mt-5 flex flex-wrap gap-3">
    <button
      type="button"
      onClick={startWaitingFiles}
      disabled={loading || !selectedFiles.some((item) => item.status === "WAITING")}
      className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {loading ? <Loader2 size={17} className="animate-spin" /> : <Upload size={17} />}
      {loading ? "Processing batch…" : selectedFiles.filter((item) => item.status === "WAITING").length === 1 ? "Upload & analyze invoice" : `Process ${selectedFiles.filter((item) => item.status === "WAITING").length} waiting files`}
    </button>
    {selectedFiles.some((item) => item.status === "FAILED" && !item.localError) && (
      <button
        type="button"
        onClick={retryFailedFiles}
        disabled={loading}
        className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
      >
        Retry failed files
      </button>
    )}
  </div>

  {uploadMessage && (
    <div className={`mt-4 rounded-lg p-4 text-sm ${uploadSuccess ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`}>
      <div className="flex items-center gap-2">
        {uploadSuccess ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
        <p>{uploadMessage}</p>
      </div>
    </div>
  )}
</div>
{/* EXTRACTED INVOICE DETAILS */}

            {invoiceData && (
              <div className="mb-8 rounded-2xl border border-emerald-200 bg-white p-7">

                <div className="mb-6 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-emerald-700">
                      GEMINI AI EXTRACTION
                    </p>

                    <h2 className="mt-1 text-xl font-bold">
                      Extracted invoice details
                    </h2>
                  </div>

                  <CheckCircle2 className="text-emerald-600" size={28} />
                </div>

                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {invoiceFields.map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-xl bg-gray-50 p-4"
                    >
                      <p className="text-xs font-medium text-gray-500">
                        {label}
                      </p>

                      <p className="mt-2 font-semibold text-gray-900">
                        {value ?? "Not identified"}
                      </p>
                    </div>
                  ))}
                </div>

                {/* LINE ITEMS */}

                <div className="mt-8">
                  <h3 className="mb-4 font-bold">
                    Invoice line items
                  </h3>

                  {invoiceData.line_items.length > 0 ? (
                    <div className="space-y-3">
                      {invoiceData.line_items.map((item, index) => (
                        <div
                          key={index}
                          className="rounded-xl border border-gray-200 p-4"
                        >
                          <p className="font-semibold">
                            {item.description}
                          </p>

                          <p className="mt-2 text-sm text-gray-500">
                            Quantity: {item.quantity ?? "N/A"} ·
                            Unit price: {item.unit_price ?? "N/A"} ·
                            Amount: {item.amount ?? "N/A"}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">
                      No line items identified.
                    </p>
                  )}
                </div>

                {/* EXTRACTION NOTES */}

                {invoiceData.extraction_notes.length > 0 && (
                  <div className="mt-6 rounded-xl bg-amber-50 p-4">
                    <h3 className="font-semibold text-amber-800">
                      Extraction notes
                    </h3>

                    <ul className="mt-2 list-disc pl-5 text-sm text-amber-800">
                      {invoiceData.extraction_notes.map((note, index) => (
                        <li key={index}>{note}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* VALIDATION RESULTS */}

            {validationData && (
              <div className="mb-8 rounded-2xl border border-gray-200 bg-white p-7">

                <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-emerald-700">
                      SMARTDOCS VERIFICATION
                    </p>

                    <h2 className="mt-1 text-xl font-bold">
                      Invoice validation report
                    </h2>

                    <p className="mt-1 text-sm text-gray-500">
                      Automated checks performed on extracted invoice data.
                    </p>
                  </div>

                  <div
                    className={`rounded-xl border px-5 py-3 text-center ${
                      getStatusStyle(validationData.status).background
                    } ${
                      getStatusStyle(validationData.status).border
                    }`}
                  >
                    <p
                      className={`text-lg font-bold ${
                        getStatusStyle(validationData.status).color
                      }`}
                    >
                      {validationData.status}
                    </p>

                    <p
                      className={`text-xs ${
                        getStatusStyle(validationData.status).color
                      }`}
                    >
                      {getStatusStyle(validationData.status).label}
                    </p>
                  </div>
                </div>

                {/* SUMMARY CARDS */}

                <div className="grid gap-4 sm:grid-cols-3">

                  <div className="rounded-xl bg-gray-50 p-5">
                    <p className="text-sm text-gray-500">
                      Total checks
                    </p>

                    <h3 className="mt-2 text-3xl font-bold">
                      {validationData.total_checks}
                    </h3>
                  </div>

                  <div className="rounded-xl bg-emerald-50 p-5">
                    <p className="text-sm text-emerald-700">
                      Passed
                    </p>

                    <h3 className="mt-2 text-3xl font-bold text-emerald-800">
                      {validationData.passed_checks}
                    </h3>
                  </div>

                  <div className="rounded-xl bg-amber-50 p-5">
                    <p className="text-sm text-amber-700">
                      Warnings / failed checks
                    </p>

                    <h3 className="mt-2 text-3xl font-bold text-amber-800">
                      {validationData.failed_checks}
                    </h3>
                  </div>
                </div>

                {/* PROGRESS BAR */}

                <div className="mt-6">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-sm font-semibold">
                      Validation progress
                    </p>

                    <p className="text-sm font-semibold text-gray-500">
                      {validationData.total_checks > 0
                        ? Math.round(
                            (validationData.passed_checks /
                              validationData.total_checks) *
                              100
                          )
                        : 0}%
                    </p>
                  </div>

                  <div className="h-3 overflow-hidden rounded-full bg-gray-100">
                    <div
                      className="h-full rounded-full bg-emerald-600 transition-all"
                      style={{
                        width: `${
                          validationData.total_checks > 0
                            ? (validationData.passed_checks /
                                validationData.total_checks) *
                              100
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {/* VALIDATION ISSUES */}

                <div className="mt-8">
                  <h3 className="mb-4 font-bold">
                    Validation findings
                  </h3>

                  {validationData.issues.length === 0 ? (
                    <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
                      <CircleCheck className="mr-2 inline" size={18} />
                      No validation issues detected.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {validationData.issues.map((issue, index) => (
                        <div
                          key={`${issue.field}-${index}`}
                          className={`flex items-start gap-3 rounded-xl border p-4 ${
                            issue.severity === "ERROR"
                              ? "border-red-200 bg-red-50"
                              : "border-amber-200 bg-amber-50"
                          }`}
                        >
                          {issue.severity === "ERROR" ? (
                            <CircleAlert
                              className="mt-0.5 shrink-0 text-red-600"
                              size={20}
                            />
                          ) : (
                            <AlertTriangle
                              className="mt-0.5 shrink-0 text-amber-600"
                              size={20}
                            />
                          )}

                          <div>
                            <p
                              className={`font-semibold ${
                                issue.severity === "ERROR"
                                  ? "text-red-800"
                                  : "text-amber-800"
                              }`}
                            >
                              {issue.field.replaceAll("_", " ")}
                            </p>

                            <p
                              className={`mt-1 text-sm ${
                                issue.severity === "ERROR"
                                  ? "text-red-700"
                                  : "text-amber-700"
                              }`}
                            >
                              {issue.message}
                            </p>

                            <p className="mt-2 text-xs font-semibold">
                              {issue.severity}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* PAYMENT AND CURRENCY STATUS */}

                <div className="mt-8 grid gap-4 sm:grid-cols-2">

                  <div className="rounded-xl border border-gray-200 p-5">
                    <p className="text-sm text-gray-500">
                      Payment status
                    </p>

                    <div className="mt-3 flex items-center gap-2">
                      {invoiceData?.payment_status === "PAID"? (
                        <CheckCircle2
                          className="text-emerald-600"
                          size={21}
                        />
                      ) : (
                        <AlertTriangle
                          className="text-amber-600"
                          size={21}
                        />
                      )}

                      <span className="font-bold">
                        {invoiceData?.payment_status ?? "UNKNOWN"}
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-gray-500">
                      AI-detected from invoice content. Not independently verified.
                    </p>
                  </div>

                  <div className="rounded-xl border border-gray-200 p-5">
                    <p className="text-sm text-gray-500">
                      Currency confidence
                    </p>

                    <div className="mt-3 flex items-center gap-2">
                      {invoiceData?.currency_inferred ? (
                        <AlertTriangle
                          className="text-amber-600"
                          size={21}
                        />
                      ) : (
                        <CheckCircle2
                          className="text-emerald-600"
                          size={21}
                        />
                      )}

                      <span className="font-bold">
                        {invoiceData?.currency_inferred
                          ? "Inferred"
                          : "Explicitly detected"}
                      </span>
                    </div>

                    <p className="mt-2 text-xs text-gray-500">
                      Currency: {invoiceData?.currency ?? "Unknown"}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* RECENT INVOICES */}

            <div className="rounded-2xl border border-gray-200 bg-white p-7">

              <div className="mb-6 flex items-center justify-between">
                <div>
                  <h2 className="font-bold">
                    Recent invoices
                  </h2>

                  <p className="mt-1 text-sm text-gray-500">
                    Your latest processed documents
                  </p>
                </div>

                <Link
                  href="/invoices"
                  className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                >
                  View all
                </Link>
              </div>

              {invoicesLoading ? (
                <div className="py-12 text-center text-sm text-gray-500">
                  <Loader2 className="mx-auto mb-3 animate-spin" size={22} />
                  Loading invoices...
                </div>
              ) : invoicesError ? (
                <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">
                  {invoicesError}
                  <button
                    type="button"
                    onClick={() => {
                      setInvoicesError("");
                      setInvoicesLoading(true);
                      void loadInvoices();
                    }}
                    className="ml-3 font-semibold underline"
                  >
                    Retry
                  </button>
                </div>
              ) : savedInvoices.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-4 w-fit rounded-full bg-gray-100 p-4 text-gray-400">
                    <Clock size={25} />
                  </div>
                  <h3 className="font-semibold">No invoices yet</h3>
                  <p className="mt-2 text-sm text-gray-500">
                    Uploaded invoices will appear here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs uppercase tracking-wide text-gray-500">
                        <th className="p-3">Invoice</th>
                        <th className="p-3">Supplier</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Amount</th>
                        <th className="p-3">Status</th>
                        <th className="p-3">Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {savedInvoices.map((invoice) => (
                        <tr key={invoice.id} className="border-b last:border-0">
                          <td className="p-3 font-semibold">
                            {invoice.invoice_number ?? "Unknown"}
                          </td>
                          <td className="p-3">
                            {invoice.supplier_name ?? "Unknown"}
                          </td>
                          <td className="p-3">
                            {invoice.invoice_date ?? "N/A"}
                          </td>
                          <td className="p-3 font-medium">
                            {invoice.total_amount !== null
                              ? `${invoice.currency ?? ""} ${invoice.total_amount}`
                              : "N/A"}
                          </td>
                          <td className="p-3">
                            <span
                              className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                                invoice.validation_status === "PASS"
                                  ? "bg-emerald-50 text-emerald-700"
                                  : invoice.validation_status === "FAIL"
                                    ? "bg-red-50 text-red-700"
                                    : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {invoice.validation_status}
                            </span>
                          </td>
                          <td className="p-3">
                            <Link
                              href={`/invoices/${encodeURIComponent(invoice.id)}`}
                              className="font-semibold text-emerald-800 hover:underline"
                            >
                              View details
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* FOOTER */}

            <footer className="mt-8 flex items-center justify-between text-xs text-gray-400">
              <span>SmartDocs Invoice Intelligence</span>
              <span>AI-assisted · Human-verified</span>
            </footer>

          </div>
  );
}

// ==========================================
// STATISTICS CARD
// ==========================================

function StatCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="mb-5 flex items-center justify-between">
        <p className="text-sm text-gray-500">
          {title}
        </p>

        <div className="rounded-lg bg-emerald-50 p-2 text-emerald-800">
          {icon}
        </div>
      </div>

      <h3 className="text-3xl font-bold">
        {value}
      </h3>

      <p className="mt-2 text-xs text-gray-400">
        {subtitle}
      </p>
    </div>
  );
}
