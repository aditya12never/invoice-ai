
"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

type InvoiceLineItem = {
  description: string;
  quantity: string | number | null;
  unit_price: string | number | null;
  amount: string | number | null;
};

type ValidationIssue = {
  field?: string;
  message?: string;
  severity?: string;
  [key: string]: unknown;
};

type Invoice = {
  id: string;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  currency_inferred: boolean;
  subtotal: string | number | null;
  tax_amount: string | number | null;
  total_amount: string | number | null;
  payment_status: string;
  validation_status: string;
  original_file_name: string | null;
  line_items: InvoiceLineItem[];
  validation_issues: ValidationIssue[];
};

type ApiResponse = {
  success: boolean;
  invoices?: Invoice[];
  invoice?: Record<string, unknown>;
  message?: string;
};

type DraftLineItem = {
  description: string;
  quantity: string;
  unit_price: string;
  amount: string;
};

type InvoiceDraft = {
  supplier_name: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  currency: string;
  currency_inferred: boolean;
  subtotal: string;
  tax_amount: string;
  total_amount: string;
  payment_status: string;
  line_items: DraftLineItem[];
};

function dateInputValue(value: unknown): string {
  if (!value) return "";

  const date = new Date(String(value));

  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, 10);
  }

  return date.toISOString().slice(0, 10);
}

function normalizeInvoice(raw: Record<string, unknown>): Invoice {
  const rawItems = (
    raw.line_items ?? raw.lineItems ?? []
  ) as Record<string, unknown>[];

  const rawIssues = (
    raw.validation_issues ?? raw.validationIssues ?? []
  ) as Record<string, unknown>[];

  return {
    id: String(raw.id ?? ""),
    supplier_name: (raw.supplier_name ?? raw.supplierName ?? null) as string | null,
    invoice_number: (raw.invoice_number ?? raw.invoiceNumber ?? null) as string | null,
    invoice_date: (raw.invoice_date ?? raw.invoiceDate ?? null) as string | null,
    due_date: (raw.due_date ?? raw.dueDate ?? null) as string | null,
    currency: (raw.currency ?? null) as string | null,
    currency_inferred: Boolean(raw.currency_inferred ?? raw.currencyInferred),
    subtotal: (raw.subtotal ?? null) as string | number | null,
    tax_amount: (raw.tax_amount ?? raw.tax ?? null) as string | number | null,
    total_amount: (raw.total_amount ?? raw.total ?? null) as string | number | null,
    payment_status: String(raw.payment_status ?? raw.paymentStatus ?? "UNKNOWN"),
    validation_status: String(raw.validation_status ?? raw.validationStatus ?? "REVIEW"),
    original_file_name: (raw.original_file_name ?? raw.originalFileName ?? null) as string | null,
    line_items: rawItems.map((item) => ({
      description: String(item.description ?? ""),
      quantity: (item.quantity ?? null) as string | number | null,
      unit_price: (item.unit_price ?? item.unitPrice ?? null) as string | number | null,
      amount: (item.amount ?? null) as string | number | null,
    })),
    validation_issues: rawIssues.map((issue) => ({
      field: (issue.field ?? issue.issueType ?? undefined) as string | undefined,
      message: (issue.message ?? undefined) as string | undefined,
      severity: (issue.severity ?? undefined) as string | undefined,
    })),
  };
}

function createDraft(invoice: Invoice): InvoiceDraft {
  return {
    supplier_name: invoice.supplier_name ?? "",
    invoice_number: invoice.invoice_number ?? "",
    invoice_date: dateInputValue(invoice.invoice_date),
    due_date: dateInputValue(invoice.due_date),
    currency: invoice.currency ?? "INR",
    currency_inferred: invoice.currency_inferred,
    subtotal: invoice.subtotal == null ? "" : String(invoice.subtotal),
    tax_amount: invoice.tax_amount == null ? "" : String(invoice.tax_amount),
    total_amount: invoice.total_amount == null ? "" : String(invoice.total_amount),
    payment_status: invoice.payment_status || "UNKNOWN",
    line_items: invoice.line_items.map((item) => ({
      description: item.description,
      quantity: item.quantity == null ? "" : String(item.quantity),
      unit_price: item.unit_price == null ? "" : String(item.unit_price),
      amount: item.amount == null ? "" : String(item.amount),
    })),
  };
}

function numericOrNull(value: string): number | null {
  if (value.trim() === "") return null;

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

function InvoiceDetailContent() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const router = useRouter();

  const [deleting, setDeleting] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [draft, setDraft] = useState<InvoiceDraft | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let cancelled = false;

    async function fetchInvoice() {
      try {
        const response = await fetch("/api/analyze", {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Unable to load invoices.");
        }

        const result: ApiResponse = await response.json();

        const found = result.invoices?.find(
          (item) => item.id === id
        );

        if (!found) {
          throw new Error("Invoice not found.");
        }

        if (!cancelled) {
          setInvoice(found);
          setDraft(createDraft(found));
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Something went wrong."
          );
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void fetchInvoice();

    return () => {
      cancelled = true;
    };
  }, [id]);

  function updateDraft<K extends keyof InvoiceDraft>(
    field: K,
    value: InvoiceDraft[K]
  ) {
    setDraft((current) =>
      current ? { ...current, [field]: value } : current
    );
  }

  function updateLineItem(
    index: number,
    field: keyof DraftLineItem,
    value: string
  ) {
    setDraft((current) => {
      if (!current) return current;

      const items = [...current.line_items];

      items[index] = {
        ...items[index],
        [field]: value,
      };

      return {
        ...current,
        line_items: items,
      };
    });
  }

  function addLineItem() {
    setDraft((current) => {
      if (!current) return current;

      return {
        ...current,
        line_items: [
          ...current.line_items,
          {
            description: "",
            quantity: "",
            unit_price: "",
            amount: "",
          },
        ],
      };
    });
  }

  function removeLineItem(index: number) {
    setDraft((current) => {
      if (!current) return current;

      return {
        ...current,
        line_items: current.line_items.filter(
          (_, itemIndex) => itemIndex !== index
        ),
      };
    });
  }

  function startEditing() {
    if (!invoice) return;

    setDraft(createDraft(invoice));
    setEditing(true);
    setSaveMessage("");
    setSaveError("");
  }

  function cancelEditing() {
    if (invoice) {
      setDraft(createDraft(invoice));
    }

    setEditing(false);
    setSaveError("");
    setSaveMessage("");
  }

  async function saveInvoice() {
    if (!draft || !invoice) return;

    if (!draft.supplier_name.trim()) {
      setSaveError("Supplier name is required.");
      return;
    }

    if (!draft.invoice_number.trim()) {
      setSaveError("Invoice number is required.");
      return;
    }

    if (!draft.invoice_date) {
      setSaveError("Invoice date is required.");
      return;
    }

    const invalidLineItem = draft.line_items.some(
      (item) => !item.description.trim()
    );

    if (invalidLineItem) {
      setSaveError("Every line item must have a description.");
      return;
    }

    setSaving(true);
    setSaveError("");
    setSaveMessage("");

    try {
      const payload = {
        supplier_name: draft.supplier_name.trim(),
        invoice_number: draft.invoice_number.trim(),
        invoice_date: draft.invoice_date,
        due_date: draft.due_date || null,
        currency: draft.currency.trim() || null,
        currency_inferred: draft.currency_inferred,
        subtotal: numericOrNull(draft.subtotal),
        tax_amount: numericOrNull(draft.tax_amount),
        total_amount: numericOrNull(draft.total_amount),
        payment_status: draft.payment_status,
        line_items: draft.line_items.map((item) => ({
          description: item.description.trim(),
          quantity: numericOrNull(item.quantity),
          unit_price: numericOrNull(item.unit_price),
          amount: numericOrNull(item.amount),
        })),
      };

      const response = await fetch(`/api/invoices/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to save invoice changes."
        );
      }

      const updatedRaw = result.invoice as
        | Record<string, unknown>
        | undefined;

      if (!updatedRaw) {
        throw new Error(
          "The API did not return the updated invoice."
        );
      }

      const updatedInvoice = normalizeInvoice(updatedRaw);

      setInvoice(updatedInvoice);
      setDraft(createDraft(updatedInvoice));
      setEditing(false);
      setSaveMessage("Invoice updated successfully.");
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : "Something went wrong while saving."
      );
    } finally {
      setSaving(false);
    }
  }

  async function deleteInvoice() {
    if (!invoice || deleting) return;

    setDeleting(true);
    setDeleteError("");

    try {
      const response = await fetch(`/api/invoices/${id}`, {
        method: "DELETE",
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(
          result.message || "Unable to delete invoice."
        );
      }

      setShowDeleteDialog(false);
      router.replace("/");
      router.refresh();
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Something went wrong while deleting."
      );
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-full bg-slate-50 p-8">
        <p className="text-slate-500">
          Loading invoice details...
        </p>
      </div>
    );
  }

  if (error || !invoice) {
    return (
      <div className="min-h-full bg-slate-50 p-8">
        <Link
          href="/"
          className="text-emerald-700 hover:underline"
        >
          ← Back to dashboard
        </Link>

        <div className="mt-8 rounded-xl border border-red-200 bg-white p-6">
          <h1 className="text-xl font-semibold text-red-700">
            Unable to display invoice
          </h1>

          <p className="mt-2 text-slate-600">{error}</p>
        </div>
      </div>
    );
  }

  const statusColor =
    invoice.validation_status === "PASS"
      ? "bg-green-100 text-green-700"
      : invoice.validation_status === "FAIL"
        ? "bg-red-100 text-red-700"
        : "bg-amber-100 text-amber-700";

  return (
    <div className="min-h-full bg-slate-50 px-5 py-8 md:px-10">
      <div className="mx-auto max-w-6xl">

        <Link
          href="/"
          className="text-sm font-medium text-emerald-700 hover:underline"
        >
          ← Back to dashboard
        </Link>

        <header className="mt-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-emerald-700">
              Invoice management
            </p>

            <h1 className="mt-2 text-3xl font-bold text-slate-900">
              {invoice.invoice_number || "Invoice details"}
            </h1>

            <p className="mt-2 text-slate-500">
              {invoice.supplier_name || "Unknown supplier"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`rounded-full px-4 py-2 text-sm font-semibold ${statusColor}`}
            >
              {invoice.validation_status}
            </span>

            {!editing && (
              <>
                <button
                  onClick={startEditing}
                  className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700"
                >
                  Edit invoice
                </button>

                <button
                  onClick={() => {
                    setDeleteError("");
                    setShowDeleteDialog(true);
                  }}
                  className="rounded-lg border border-red-200 bg-red-50 px-5 py-2.5 text-sm font-semibold text-red-700 transition hover:bg-red-100"
                >
                  Delete invoice
                </button>
              </>
            )}
          </div>
        </header>

        {saveMessage && (
          <div className="mt-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-medium text-green-700">
            {saveMessage}
          </div>
        )}

        {saveError && (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
            {saveError}
          </div>
        )}

        {editing && draft && (
          <section className="mt-8 rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Edit invoice
                </h2>

                <p className="mt-1 text-sm text-slate-500">
                  Update invoice information and line items.
                </p>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={cancelEditing}
                  disabled={saving}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  onClick={saveInvoice}
                  disabled={saving}
                  className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </div>

            <div className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <EditField
                label="Supplier name"
                value={draft.supplier_name}
                onChange={(value) =>
                  updateDraft("supplier_name", value)
                }
              />

              <EditField
                label="Invoice number"
                value={draft.invoice_number}
                onChange={(value) =>
                  updateDraft("invoice_number", value)
                }
              />

              <EditField
                label="Invoice date"
                type="date"
                value={draft.invoice_date}
                onChange={(value) =>
                  updateDraft("invoice_date", value)
                }
              />

              <EditField
                label="Due date"
                type="date"
                value={draft.due_date}
                onChange={(value) =>
                  updateDraft("due_date", value)
                }
              />

              <EditField
                label="Currency"
                value={draft.currency}
                onChange={(value) =>
                  updateDraft("currency", value)
                }
              />

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Payment status
                </label>

                <select
                  value={draft.payment_status}
                  onChange={(event) =>
                    updateDraft("payment_status", event.target.value)
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500"
                >
                  <option value="UNKNOWN">Unknown</option>
                  <option value="PAID">Paid</option>
                  <option value="UNPAID">Unpaid</option>
                  <option value="PARTIALLY_PAID">Partially paid</option>
                  <option value="OVERDUE">Overdue</option>
                </select>
              </div>

              <EditField
                label="Subtotal"
                type="number"
                value={draft.subtotal}
                onChange={(value) =>
                  updateDraft("subtotal", value)
                }
              />

              <EditField
                label="Tax amount"
                type="number"
                value={draft.tax_amount}
                onChange={(value) =>
                  updateDraft("tax_amount", value)
                }
              />

              <EditField
                label="Total amount"
                type="number"
                value={draft.total_amount}
                onChange={(value) =>
                  updateDraft("total_amount", value)
                }
              />

              <label className="flex items-center gap-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={draft.currency_inferred}
                  onChange={(event) =>
                    updateDraft(
                      "currency_inferred",
                      event.target.checked
                    )
                  }
                  className="h-4 w-4 accent-emerald-600"
                />

                Currency was inferred
              </label>
            </div>

            <div className="mt-9 border-t border-slate-200 pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-slate-900">
                  Edit line items
                </h3>

                <button
                  onClick={addLineItem}
                  className="rounded-lg border border-emerald-600 px-4 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  + Add line item
                </button>
              </div>

              {draft.line_items.length === 0 && (
                <p className="mt-4 text-sm text-slate-500">
                  No line items. Add one to continue.
                </p>
              )}

              <div className="mt-5 space-y-4">
                {draft.line_items.map((item, index) => (
                  <div
                    key={index}
                    className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                  >
                    <div className="mb-4 flex items-center justify-between">
                      <p className="text-sm font-semibold text-slate-700">
                        Line item {index + 1}
                      </p>

                      <button
                        onClick={() => removeLineItem(index)}
                        className="text-sm font-semibold text-red-600 hover:text-red-700"
                      >
                        Remove
                      </button>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <EditField
                        label="Description"
                        value={item.description}
                        onChange={(value) =>
                          updateLineItem(index, "description", value)
                        }
                      />

                      <EditField
                        label="Quantity"
                        type="number"
                        value={item.quantity}
                        onChange={(value) =>
                          updateLineItem(index, "quantity", value)
                        }
                      />

                      <EditField
                        label="Unit price"
                        type="number"
                        value={item.unit_price}
                        onChange={(value) =>
                          updateLineItem(index, "unit_price", value)
                        }
                      />

                      <EditField
                        label="Amount"
                        type="number"
                        value={item.amount}
                        onChange={(value) =>
                          updateLineItem(index, "amount", value)
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-7 flex justify-end gap-3 border-t border-slate-200 pt-5">
              <button
                onClick={cancelEditing}
                disabled={saving}
                className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>

              <button
                onClick={saveInvoice}
                disabled={saving}
                className="rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save changes"}
              </button>
            </div>
          </section>
        )}

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Invoice information
          </h2>

          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            <Info label="Supplier" value={invoice.supplier_name} />
            <Info label="Invoice number" value={invoice.invoice_number} />
            <Info label="Invoice date" value={invoice.invoice_date} />
            <Info label="Due date" value={invoice.due_date} />

            <Info
              label="Currency"
              value={`${invoice.currency || "Unknown"}${invoice.currency_inferred ? " (Inferred)" : ""}`}
            />

            <Info label="Payment status" value={invoice.payment_status} />
            <Info label="Subtotal" value={invoice.subtotal} />
            <Info label="Tax amount" value={invoice.tax_amount} />
            <Info label="Total amount" value={invoice.total_amount} />
            <Info label="Original file" value={invoice.original_file_name} />
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Invoice line items
          </h2>

          {invoice.line_items?.length ? (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="p-3">Description</th>
                    <th className="p-3">Quantity</th>
                    <th className="p-3">Unit price</th>
                    <th className="p-3">Amount</th>
                  </tr>
                </thead>

                <tbody>
                  {invoice.line_items.map((item, index) => (
                    <tr
                      key={index}
                      className="border-b border-slate-100"
                    >
                      <td className="p-3 font-medium text-slate-800">
                        {item.description}
                      </td>

                      <td className="p-3">
                        {item.quantity ?? "—"}
                      </td>

                      <td className="p-3">
                        {item.unit_price ?? "—"}
                      </td>

                      <td className="p-3 font-semibold">
                        {item.amount ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-4 text-slate-500">
              No line items found.
            </p>
          )}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-slate-900">
            Validation findings
          </h2>

          {invoice.validation_issues?.length ? (
            <div className="mt-5 space-y-3">
              {invoice.validation_issues.map((issue, index) => (
                <div
                  key={index}
                  className="rounded-xl border border-amber-200 bg-amber-50 p-4"
                >
                  <p className="font-semibold text-amber-800">
                    {issue.field || "Validation issue"}
                  </p>

                  <p className="mt-1 text-sm text-amber-700">
                    {issue.message ||
                      "Review this validation finding."}
                  </p>

                  {issue.severity && (
                    <p className="mt-2 text-xs font-bold uppercase text-amber-800">
                      {issue.severity}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 text-slate-500">
              No validation findings recorded.
            </p>
          )}
        </section>

        {showDeleteDialog && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="delete-dialog-title"
              className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600">
                <span className="text-2xl">!</span>
              </div>

              <h2
                id="delete-dialog-title"
                className="mt-5 text-xl font-bold text-slate-900"
              >
                Delete this invoice?
              </h2>

              <p className="mt-3 text-sm leading-6 text-slate-600">
                Are you sure you want to delete invoice{" "}
                <strong>{invoice.invoice_number || invoice.id}</strong>?
                This action cannot be undone. Its associated line items
                and validation issues will also be deleted.
              </p>

              {deleteError && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {deleteError}
                </div>
              )}

              <div className="mt-7 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteDialog(false);
                    setDeleteError("");
                  }}
                  disabled={deleting}
                  className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={deleteInvoice}
                  disabled={deleting}
                  className="rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {deleting ? "Deleting..." : "Yes, delete invoice"}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default function InvoiceDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-full bg-slate-50 p-8">
          <p className="text-slate-500">
            Loading invoice details...
          </p>
        </div>
      }
    >
      <InvoiceDetailContent />
    </Suspense>
  );
}

function Info({
  label,
  value,
}: {
  label: string;
  value: string | number | null | undefined;
}) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}
      </p>

      <p className="mt-2 break-words font-semibold text-slate-900">
        {value ?? "Not identified"}
      </p>
    </div>
  );
}

function EditField({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <div>
      <label className="mb-2 block text-sm font-medium text-slate-700">
        {label}
      </label>

      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        step={type === "number" ? "any" : undefined}
        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
      />
    </div>
  );
}
