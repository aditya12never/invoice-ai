"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  Loader2,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

type ValidationStatus = "PASS" | "REVIEW" | "FAIL";

type ValidationIssue = {
  id: string;
  field: string | null;
  severity: string;
  message: string;
};

type InvoiceRecord = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  total_amount: string | null;
  currency: string | null;
  validation_status: ValidationStatus;
  duplicate_invoice_id: string | null;
  validation_issues: ValidationIssue[];
};

type InvoiceListResponse = {
  success: boolean;
  error?: string;
  invoices?: InvoiceRecord[];
};

const groups: {
  status: ValidationStatus;
  title: string;
  description: string;
  icon: typeof CheckCircle2;
  color: string;
}[] = [
  {
    status: "PASS",
    title: "Passed checks",
    description: "No validation findings were recorded for these invoices.",
    icon: CheckCircle2,
    color: "text-emerald-700",
  },
  {
    status: "REVIEW",
    title: "Needs human review",
    description:
      "A missing, uncertain, or inconsistent value needs to be checked against the source document.",
    icon: CircleAlert,
    color: "text-amber-700",
  },
  {
    status: "FAIL",
    title: "Failed checks",
    description:
      "One or more validation rules found an error that should be resolved before processing.",
    icon: XCircle,
    color: "text-red-700",
  },
];

function formatAmount(amount: string | null, currency: string | null) {
  if (amount === null) return "Amount not provided";
  const value = Number(amount);
  const display = Number.isFinite(value)
    ? new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
    : amount;
  return [currency, display].filter(Boolean).join(" ");
}

function severityStyle(severity: string) {
  if (severity.toUpperCase() === "ERROR") {
    return "bg-red-50 text-red-700 ring-red-200";
  }
  return "bg-amber-50 text-amber-800 ring-amber-200";
}

export default function VerificationPage() {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/analyze", { cache: "no-store" });
      const result: InvoiceListResponse = await response.json();

      if (!response.ok || !result.success || !Array.isArray(result.invoices)) {
        throw new Error(result.error || "Unable to load verification records.");
      }

      setInvoices(result.invoices);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load verification records. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadInvoices());
  }, [loadInvoices]);

  const totalIssues = useMemo(
    () => invoices.reduce((total, invoice) => total + invoice.validation_issues.length, 0),
    [invoices]
  );

  return (
    <div className="p-5 sm:p-8 md:p-10">
      <div className="mb-5 flex justify-end">
        <button
          type="button"
          onClick={() => void loadInvoices()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-wait disabled:opacity-60"
        >
          <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="mb-2 text-sm font-semibold text-emerald-700">
                  VALIDATION WORKSPACE
                </p>
                <h2 className="text-3xl font-bold tracking-tight">
                  Review validation findings
                </h2>
                <p className="mt-2 max-w-2xl text-sm text-gray-500">
                  Check the rule results and resolve any findings against the original invoice.
                </p>
              </div>
              {!loading && !error && (
                <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
                  <span className="text-gray-500">Total validation issues</span>
                  <span className="ml-3 text-lg font-bold text-gray-900">
                    {totalIssues}
                  </span>
                </div>
              )}
            </div>

            <div className="mb-6 flex gap-3 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900 sm:p-5">
              <ShieldCheck className="mt-0.5 shrink-0" size={20} />
              <p>
                Validation status describes rule checks only. Successful AI extraction or a PASS result does not approve an invoice for payment. Duplicate warnings require a human comparison and are not proof of fraud.
              </p>
            </div>

            {loading ? (
              <div className="rounded-2xl border border-gray-200 bg-white py-16 text-center text-sm text-gray-500">
                <Loader2 className="mx-auto mb-3 animate-spin" size={24} />
                Loading validation records…
              </div>
            ) : error ? (
              <div
                role="alert"
                className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800"
              >
                <p className="font-semibold">Verification records could not be loaded.</p>
                <p className="mt-1">{error}</p>
                <button
                  type="button"
                  onClick={() => void loadInvoices()}
                  className="mt-4 rounded-lg border border-red-200 bg-white px-4 py-2 font-semibold hover:bg-red-100"
                >
                  Try again
                </button>
              </div>
            ) : invoices.length === 0 ? (
              <div className="rounded-2xl border border-gray-200 bg-white px-6 py-16 text-center">
                <div className="mx-auto mb-4 w-fit rounded-full bg-gray-100 p-4 text-gray-500">
                  <AlertTriangle size={25} />
                </div>
                <h3 className="font-semibold">No invoices to verify</h3>
                <p className="mt-2 text-sm text-gray-500">
                  Saved invoice validation results will appear here.
                </p>
                <Link
                  href="/"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900"
                >
                  Go to overview <ArrowUpRight size={16} />
                </Link>
              </div>
            ) : (
              <div className="space-y-6">
                {groups.map(({ status, title, description, icon: Icon, color }) => {
                  const matchingInvoices = invoices.filter(
                    (invoice) => invoice.validation_status === status
                  );

                  return (
                    <section
                      key={status}
                      aria-labelledby={`verification-${status.toLowerCase()}`}
                      className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm shadow-gray-100 sm:p-6"
                    >
                      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                        <div className="flex gap-3">
                          <Icon className={`mt-0.5 shrink-0 ${color}`} size={22} />
                          <div>
                            <h3
                              id={`verification-${status.toLowerCase()}`}
                              className="text-lg font-bold"
                            >
                              {title}
                            </h3>
                            <p className="mt-1 max-w-2xl text-sm text-gray-500">
                              {description}
                            </p>
                          </div>
                        </div>
                        <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-semibold text-gray-700">
                          {matchingInvoices.length} {matchingInvoices.length === 1 ? "invoice" : "invoices"}
                        </span>
                      </div>

                      {matchingInvoices.length === 0 ? (
                        <p className="rounded-xl bg-gray-50 px-4 py-5 text-sm text-gray-500">
                          No invoices in this category.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {matchingInvoices.map((invoice) => (
                            <article
                              key={invoice.id}
                              className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 sm:p-5"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <p className="truncate font-semibold text-gray-900">
                                    {invoice.supplier_name || "Unknown supplier"}
                                  </p>
                                  <p className="mt-1 text-sm text-gray-600">
                                    Invoice {invoice.invoice_number || "number not provided"}
                                    {invoice.invoice_date ? ` · ${invoice.invoice_date}` : ""}
                                  </p>
                                  <p className="mt-1 text-sm font-medium text-gray-700">
                                    {formatAmount(invoice.total_amount, invoice.currency)}
                                  </p>
                                </div>
                                <Link
                                  href={`/invoices/${encodeURIComponent(invoice.id)}`}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100"
                                >
                                  Invoice details <ArrowUpRight size={16} />
                                </Link>
                              </div>

                              {status === "REVIEW" && (
                                <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                                  Human review is required because the checks found an uncertainty, missing value, or warning. Compare the findings below with the source invoice before deciding what to do next.
                                </p>
                              )}
                              {status === "FAIL" && (
                                <p className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
                                  One or more validation errors were found. Resolve them against the source invoice before processing.
                                </p>
                              )}

                              {invoice.duplicate_invoice_id && (
                                <div className="mt-4 rounded-lg border-2 border-orange-300 bg-orange-50 p-3 text-sm text-orange-950">
                                  <p className="font-extrabold tracking-wide">
                                    POTENTIAL DUPLICATE
                                  </p>
                                  <p className="mt-1">
                                    Compare both records manually. Do not use this similarity warning alone to approve or reject payment.
                                  </p>
                                  <Link
                                    href={`/invoices/${encodeURIComponent(invoice.duplicate_invoice_id)}`}
                                    className="mt-2 inline-flex items-center gap-1 font-bold underline underline-offset-2"
                                  >
                                    View matching invoice <ArrowUpRight size={15} />
                                  </Link>
                                </div>
                              )}

                              {invoice.validation_issues.length === 0 ? (
                                <p className="mt-4 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-600">
                                  No validation findings were recorded for this invoice.
                                  {status !== "PASS" &&
                                    " Open the invoice details and verify its extracted fields against the original document."}
                                </p>
                              ) : (
                                <ul className="mt-4 space-y-2" aria-label="Validation findings">
                                  {invoice.validation_issues.map((issue) => (
                                    <li
                                      key={issue.id}
                                      className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-white p-3 sm:flex-row sm:items-start"
                                    >
                                      <span
                                        className={`w-fit shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${severityStyle(issue.severity)}`}
                                      >
                                        {issue.severity || "WARNING"}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-sm font-medium text-gray-900">
                                          {issue.message}
                                        </p>
                                        <p className="mt-1 text-xs text-gray-500">
                                          Affected field: {issue.field || "General validation"}
                                        </p>
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </article>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
  );
}
