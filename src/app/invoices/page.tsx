"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, FileText, Loader2, RefreshCw } from "lucide-react";

type ValidationStatus = "PASS" | "REVIEW" | "FAIL";

type InvoiceRecord = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  currency: string | null;
  total_amount: string | null;
  payment_status: string | null;
  validation_status: ValidationStatus;
  duplicate_invoice_id: string | null;
};

type InvoiceListResponse = {
  success: boolean;
  error?: string;
  invoices?: InvoiceRecord[];
};

const statusStyles: Record<ValidationStatus, string> = {
  PASS: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  REVIEW: "bg-amber-50 text-amber-800 ring-amber-200",
  FAIL: "bg-red-50 text-red-700 ring-red-200",
};

function formatDate(value: string | null) {
  if (!value) return "Not provided";

  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}

function formatAmount(amount: string | null, currency: string | null) {
  if (amount === null) return "Not provided";

  const value = Number(amount);
  if (!Number.isFinite(value)) {
    return [currency, amount].filter(Boolean).join(" ");
  }

  const formatted = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(value);

  return [currency, formatted].filter(Boolean).join(" ");
}

export default function InvoicesPage() {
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
        throw new Error(result.error || "Unable to load invoices.");
      }

      setInvoices(result.invoices);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Unable to load invoices. Please try again."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => loadInvoices());
  }, [loadInvoices]);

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
            <div className="mb-7">
              <p className="mb-2 text-sm font-semibold text-emerald-700">
                INVOICE REGISTER
              </p>
              <h2 className="text-3xl font-bold tracking-tight">
                Saved invoices
              </h2>
              <p className="mt-2 text-sm text-gray-500">
                Invoice records saved to your SmartDocs workspace.
              </p>
            </div>

            {loading ? (
              <div className="rounded-2xl border border-gray-200 bg-white py-16 text-center text-sm text-gray-500">
                <Loader2 className="mx-auto mb-3 animate-spin" size={24} />
                Loading invoice records…
              </div>
            ) : error ? (
              <div
                role="alert"
                className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-800"
              >
                <p className="font-semibold">Invoices could not be loaded.</p>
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
                <div className="mx-auto mb-4 w-fit rounded-full bg-emerald-50 p-4 text-emerald-800">
                  <FileText size={25} />
                </div>
                <h3 className="font-semibold">No invoices found</h3>
                <p className="mt-2 text-sm text-gray-500">
                  Uploaded and saved invoices will appear here.
                </p>
                <Link
                  href="/"
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-900"
                >
                  Go to overview <ArrowUpRight size={16} />
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {invoices.map((invoice) => (
                  <article
                    key={invoice.id}
                    className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm shadow-gray-100 sm:p-6"
                  >
                    <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                      <div className="grid min-w-0 flex-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                            Supplier
                          </p>
                          <p className="mt-1 truncate font-semibold text-gray-900">
                            {invoice.supplier_name || "Unknown supplier"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                            Invoice number
                          </p>
                          <p className="mt-1 font-medium text-gray-800">
                            {invoice.invoice_number || "Not provided"}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                            Invoice date
                          </p>
                          <p className="mt-1 font-medium text-gray-800">
                            {formatDate(invoice.invoice_date)}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                            Total amount
                          </p>
                          <p className="mt-1 font-semibold text-gray-900">
                            {formatAmount(invoice.total_amount, invoice.currency)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4 lg:border-0 lg:pt-0">
                        {invoice.duplicate_invoice_id && (
                          <span className="rounded-full bg-orange-100 px-3 py-1.5 text-xs font-extrabold tracking-wide text-orange-900 ring-2 ring-orange-300">
                            POTENTIAL DUPLICATE
                          </span>
                        )}
                        <span
                          className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 ring-inset ${statusStyles[invoice.validation_status]}`}
                        >
                          {invoice.validation_status}
                        </span>
                        <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-gray-700">
                          Payment: {invoice.payment_status || "UNKNOWN"}
                        </span>
                        <Link
                          href={`/invoices/${encodeURIComponent(invoice.id)}`}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                        >
                          View details <ArrowUpRight size={16} />
                        </Link>
                      </div>
                    </div>
                    {invoice.duplicate_invoice_id && (
                      <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-950">
                        <p>
                          Compare this invoice with the existing record before any payment decision. A duplicate warning is a review signal, not proof of fraud.
                        </p>
                        <Link
                          href={`/invoices/${encodeURIComponent(invoice.duplicate_invoice_id)}`}
                          className="mt-2 inline-flex items-center gap-1 font-bold underline underline-offset-2"
                        >
                          View matching invoice <ArrowUpRight size={15} />
                        </Link>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
  );
}
