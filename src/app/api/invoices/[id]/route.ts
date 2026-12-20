
import { NextResponse } from "next/server";
import { prisma } from "@/db";
import { Prisma } from "@/generated/prisma/client";
import {
  addDuplicateReviewWarning,
  findDuplicateInvoice,
  storedInvoiceToCandidate,
  type ComparableInvoice,
  type DuplicateMatch,
  type InvoiceValidationResult,
} from "@/lib/duplicate-invoice";

type LineItemInput = {
  description: string;
  quantity: number | null;
  unit_price: number | null;
  amount: number | null;
};

type PaymentStatus =
  | "PAID"
  | "UNPAID"
  | "UNKNOWN"
  | "PARTIALLY_PAID"
  | "OVERDUE";

type UpdateInvoiceInput = {
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  currency_inferred: boolean;
  subtotal: number | null;
  tax_amount: number | null;
  total_amount: number | null;
  payment_status: PaymentStatus;
  line_items: LineItemInput[];
};

const PAYMENT_STATUSES: PaymentStatus[] = [
  "PAID",
  "UNPAID",
  "UNKNOWN",
  "PARTIALLY_PAID",
  "OVERDUE",
];

function validDate(value: string | null): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

function toDate(value: string | null): Date | null {
  if (!value) return null;

  if (!validDate(value)) {
    throw new Error("Invalid date. Use YYYY-MM-DD.");
  }

  return new Date(`${value}T00:00:00.000Z`);
}

function isNullableNumber(value: unknown): boolean {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function validateInvoice(data: UpdateInvoiceInput) {
  const issues: {
    issueType: string;
    severity: "ERROR" | "WARNING";
    field: string;
    message: string;
  }[] = [];

  const addIssue = (
    field: string,
    severity: "ERROR" | "WARNING",
    message: string
  ) => {
    issues.push({
      issueType: "INVOICE_VALIDATION",
      severity,
      field,
      message,
    });
  };

  if (!data.supplier_name?.trim()) {
    addIssue("supplier_name", "WARNING", "Supplier name is missing.");
  }

  if (!data.invoice_number?.trim()) {
    addIssue("invoice_number", "WARNING", "Invoice number is missing.");
  }

  if (!validDate(data.invoice_date)) {
    addIssue("invoice_date", "ERROR", "Invoice date is missing or invalid.");
  }

  if (!data.due_date) {
    addIssue("due_date", "WARNING", "Due date is missing.");
  } else if (!validDate(data.due_date)) {
    addIssue("due_date", "ERROR", "Due date is invalid.");
  }

  if (
    validDate(data.invoice_date) &&
    validDate(data.due_date) &&
    data.invoice_date! > data.due_date!
  ) {
    addIssue(
      "due_date",
      "ERROR",
      "Due date is earlier than invoice date."
    );
  }

  if (!data.currency?.trim()) {
    addIssue("currency", "WARNING", "Currency is missing.");
  } else if (data.currency_inferred) {
    addIssue(
      "currency",
      "WARNING",
      "Currency was inferred and requires manual verification."
    );
  }

  if (
    data.subtotal !== null &&
    data.tax_amount !== null &&
    data.total_amount !== null
  ) {
    const expected = data.subtotal + data.tax_amount;

    if (Math.abs(expected - data.total_amount) > 0.01) {
      addIssue(
        "total_amount",
        "ERROR",
        `Total mismatch. Expected ${expected.toFixed(2)} but found ${data.total_amount.toFixed(2)}.`
      );
    }
  }

  data.line_items.forEach((item, index) => {
    if (
      item.quantity !== null &&
      item.unit_price !== null &&
      item.amount !== null
    ) {
      const expected = item.quantity * item.unit_price;

      if (Math.abs(expected - item.amount) > 0.01) {
        addIssue(
          `line_items[${index}]`,
          "ERROR",
          `Line item ${index + 1} amount does not match quantity × unit price.`
        );
      }
    }
  });

  if (data.payment_status === "UNKNOWN") {
    addIssue(
      "payment_status",
      "WARNING",
      "Payment status could not be confirmed."
    );
  }

  const status: "PASS" | "REVIEW" | "FAIL" = issues.some(
    (issue) => issue.severity === "ERROR"
  )
    ? "FAIL"
    : issues.length > 0
      ? "REVIEW"
      : "PASS";

  return { status, issues };
}

function isSerializableConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

// ==========================================
// PATCH: UPDATE INVOICE
// ==========================================

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body: unknown = await request.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, message: "Invalid request body." },
        { status: 400 }
      );
    }

    const data = body as Partial<UpdateInvoiceInput>;

    if (
      typeof data.supplier_name !== "string" &&
      data.supplier_name !== null
    ) {
      throw new Error("Invalid supplier name.");
    }

    if (
      typeof data.invoice_number !== "string" &&
      data.invoice_number !== null
    ) {
      throw new Error("Invalid invoice number.");
    }

    if (
      typeof data.invoice_date !== "string" &&
      data.invoice_date !== null
    ) {
      throw new Error("Invalid invoice date.");
    }

    if (
      typeof data.due_date !== "string" &&
      data.due_date !== null
    ) {
      throw new Error("Invalid due date.");
    }

    if (
      !isNullableNumber(data.subtotal) ||
      !isNullableNumber(data.tax_amount) ||
      !isNullableNumber(data.total_amount)
    ) {
      throw new Error("Invoice amounts must be valid numbers or null.");
    }

    if (
      typeof data.currency_inferred !== "boolean" ||
      !PAYMENT_STATUSES.includes(data.payment_status as PaymentStatus) ||
      !Array.isArray(data.line_items)
    ) {
      throw new Error("Invalid invoice fields.");
    }

    if (
      typeof data.currency !== "string" &&
      data.currency !== null
    ) {
      throw new Error("Invalid currency.");
    }

    const lineItems = data.line_items;

    for (const item of lineItems) {
      if (
        !item ||
        typeof item.description !== "string" ||
        !item.description.trim() ||
        !isNullableNumber(item.quantity) ||
        !isNullableNumber(item.unit_price) ||
        !isNullableNumber(item.amount)
      ) {
        throw new Error("One or more line items are invalid.");
      }

      if (item.quantity !== null && item.quantity < 0) {
        throw new Error("Line item quantity cannot be negative.");
      }

      if (item.unit_price !== null && item.unit_price < 0) {
        throw new Error("Unit price cannot be negative.");
      }

      if (item.amount !== null && item.amount < 0) {
        throw new Error("Line item amount cannot be negative.");
      }
    }

    if (
      [data.subtotal, data.tax_amount, data.total_amount].some(
        (value) => value !== null && value! < 0
      )
    ) {
      throw new Error("Invoice amounts cannot be negative.");
    }

    const completeData = data as UpdateInvoiceInput;
    const baseValidation = validateInvoice(completeData);
    const comparable: ComparableInvoice = {
      supplier_name: completeData.supplier_name,
      invoice_number: completeData.invoice_number,
      invoice_date: completeData.invoice_date,
      due_date: completeData.due_date,
      currency: completeData.currency,
      subtotal: completeData.subtotal,
      tax_amount: completeData.tax_amount,
      total_amount: completeData.total_amount,
      line_items: lineItems,
    };

    let validation: InvoiceValidationResult = baseValidation;
    let duplicateMatch: DuplicateMatch | null = null;

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const transactionResult = await prisma.$transaction(
          async (tx) => {
            const existingInvoices = await tx.invoice.findMany({
              where: { id: { not: id } },
              orderBy: { createdAt: "asc" },
              include: { lineItems: true },
            });
            const match = findDuplicateInvoice(
              comparable,
              existingInvoices.map(storedInvoiceToCandidate)
            );
            const checkedValidation = match
              ? addDuplicateReviewWarning(baseValidation, match)
              : baseValidation;

            await tx.invoice.update({
              where: { id },
              data: {
                supplierName: completeData.supplier_name?.trim() || null,
                invoiceNumber: completeData.invoice_number?.trim() || null,
                invoiceDate: toDate(completeData.invoice_date),
                dueDate: toDate(completeData.due_date),
                currency: completeData.currency?.trim().toUpperCase() || null,
                currencyInferred: completeData.currency_inferred,
                subtotal: completeData.subtotal,
                tax: completeData.tax_amount,
                total: completeData.total_amount,
                paymentStatus: completeData.payment_status,
                validationStatus: checkedValidation.status,
              },
            });

            await tx.invoiceLineItem.deleteMany({ where: { invoiceId: id } });
            if (lineItems.length > 0) {
              await tx.invoiceLineItem.createMany({
                data: lineItems.map((item) => ({
                  invoiceId: id,
                  description: item.description.trim(),
                  quantity: item.quantity,
                  unitPrice: item.unit_price,
                  amount: item.amount,
                })),
              });
            }

            await tx.validationIssue.deleteMany({ where: { invoiceId: id } });
            if (checkedValidation.issues.length > 0) {
              await tx.validationIssue.createMany({
                data: checkedValidation.issues.map((issue) => ({
                  invoiceId: id,
                  issueType:
                    issue.field === "duplicate_invoice" && match
                      ? `DUPLICATE_INVOICE:${match.existingInvoiceId}`
                      : issue.issueType ?? "INVOICE_VALIDATION",
                  severity: issue.severity,
                  field: issue.field,
                  message: issue.message,
                })),
              });
            }

            return { validation: checkedValidation, duplicateMatch: match };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            maxWait: 10000,
            timeout: 20000,
          }
        );

        validation = transactionResult.validation;
        duplicateMatch = transactionResult.duplicateMatch;
        break;
      } catch (error) {
        if (!isSerializableConflict(error) || attempt === 5) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 25));
      }
    }

    const updatedInvoice = await prisma.invoice.findUnique({
      where: { id },
      include: {
        lineItems: true,
        validationIssues: true,
      },
    });

    if (!updatedInvoice) {
      throw new Error("Updated invoice could not be retrieved.");
    }

    return NextResponse.json({
      success: true,
      message: duplicateMatch
        ? "Invoice updated and saved for manual duplicate verification."
        : "Invoice updated and revalidated successfully.",
      invoice: updatedInvoice,
      validation,
      duplicate_match: duplicateMatch
        ? {
            invoice_id: duplicateMatch.existingInvoiceId,
            kind: duplicateMatch.kind,
            reason: duplicateMatch.reason,
          }
        : null,
    });
  } catch (error) {
    console.error("Invoice update error:", error);

    const prismaCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error
        ? String(error.code)
        : undefined;

    if (prismaCode === "P2025") {
      return NextResponse.json(
        { success: false, message: "Invoice not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Unable to update invoice.",
        code: prismaCode,
      },
      { status: 500 }
    );
  }
}

// ==========================================
// DELETE: DELETE INVOICE
// ==========================================

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;

    const deletedInvoice = await prisma.invoice.delete({
      where: { id },
      select: {
        id: true,
        invoiceNumber: true,
        supplierName: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Invoice deleted successfully.",
      deleted_invoice: deletedInvoice,
    });
  } catch (error) {
    console.error("Invoice deletion error:", error);

    const prismaCode =
      typeof error === "object" &&
      error !== null &&
      "code" in error
        ? String(error.code)
        : undefined;

    if (prismaCode === "P2025") {
      return NextResponse.json(
        {
          success: false,
          message: "Invoice not found.",
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: "Unable to delete invoice.",
        code: prismaCode,
      },
      { status: 500 }
    );
  }
}
