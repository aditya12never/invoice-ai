import { Prisma } from "../generated/prisma/client";

export type ComparableLineItem = {
  description: string;
  quantity: number | string | null;
  unit_price: number | string | null;
  amount: number | string | null;
};

export type ComparableInvoice = {
  id?: string;
  supplier_name: string | null;
  invoice_number: string | null;
  invoice_date: string | null;
  due_date: string | null;
  currency: string | null;
  subtotal: number | string | null;
  tax_amount: number | string | null;
  total_amount: number | string | null;
  line_items: ComparableLineItem[];
};

export type DuplicateCandidate = ComparableInvoice & { id: string };

type StoredDecimal = { toString(): string } | null;

export type StoredInvoiceForDuplicateCheck = {
  id: string;
  supplierName: string | null;
  invoiceNumber: string | null;
  invoiceDate: Date | null;
  dueDate: Date | null;
  currency: string | null;
  subtotal: StoredDecimal;
  tax: StoredDecimal;
  total: StoredDecimal;
  lineItems: {
    description: string;
    quantity: StoredDecimal;
    unitPrice: StoredDecimal;
    amount: StoredDecimal;
  }[];
};

export type DuplicateMatch = {
  existingInvoiceId: string;
  kind: "EXACT" | "POTENTIAL";
  reason: string;
};

type ValidationFinding = {
  issueType?: string;
  field: string;
  severity: "ERROR" | "WARNING";
  message: string;
};

export type InvoiceValidationResult = {
  status: "PASS" | "REVIEW" | "FAIL";
  issues: ValidationFinding[];
};

export function addDuplicateReviewWarning<T extends InvoiceValidationResult>(
  validation: T,
  match: DuplicateMatch
): Omit<T, "status" | "issues"> & { status: "REVIEW"; issues: ValidationFinding[] } {
  const label = match.kind === "EXACT" ? "Exact duplicate" : "Potential duplicate";

  return {
    ...validation,
    status: "REVIEW",
    issues: [
      ...validation.issues,
      {
        issueType: `DUPLICATE_INVOICE:${match.existingInvoiceId}`,
        field: "duplicate_invoice",
        severity: "WARNING",
        message: `${label} of existing invoice ${match.existingInvoiceId}. ${match.reason} Compare both records manually; this warning is not proof of fraud and does not approve or reject payment.`,
      },
    ],
  };
}

export function storedInvoiceToCandidate(
  record: StoredInvoiceForDuplicateCheck
): DuplicateCandidate {
  return {
    id: record.id,
    supplier_name: record.supplierName,
    invoice_number: record.invoiceNumber,
    invoice_date: record.invoiceDate?.toISOString().slice(0, 10) ?? null,
    due_date: record.dueDate?.toISOString().slice(0, 10) ?? null,
    currency: record.currency,
    subtotal: record.subtotal?.toString() ?? null,
    tax_amount: record.tax?.toString() ?? null,
    total_amount: record.total?.toString() ?? null,
    line_items: record.lineItems.map((item) => ({
      description: item.description,
      quantity: item.quantity?.toString() ?? null,
      unit_price: item.unitPrice?.toString() ?? null,
      amount: item.amount?.toString() ?? null,
    })),
  };
}

function normalizeText(value: string | null): string | null {
  if (!value) return null;
  const normalized = value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  return normalized || null;
}

function normalizeCurrency(value: string | null): string | null {
  const normalized = normalizeText(value);
  return normalized?.replace(/\s/g, "").toUpperCase() ?? null;
}

function normalizeDate(value: string | null): string | null {
  if (!value) return null;
  const date = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function normalizeDecimal(
  value: number | string | null,
  scale: number
): string | null {
  if (value === null || (typeof value === "string" && !value.trim())) {
    return null;
  }

  try {
    const decimal = new Prisma.Decimal(value);
    if (!decimal.isFinite()) return null;
    return decimal.toDecimalPlaces(scale).toFixed(scale);
  } catch {
    return null;
  }
}

function lineItemSignature(item: ComparableLineItem): string {
  return JSON.stringify([
    normalizeText(item.description),
    normalizeDecimal(item.quantity, 3),
    normalizeDecimal(item.unit_price, 2),
    normalizeDecimal(item.amount, 2),
  ]);
}

function sortedLineSignatures(invoice: ComparableInvoice): string[] {
  return invoice.line_items.map(lineItemSignature).sort();
}

function sameNullable<T>(left: T | null, right: T | null): boolean {
  return left === right;
}

function normalizedAmountsMatch(
  left: ComparableInvoice,
  right: ComparableInvoice
): boolean {
  return (
    sameNullable(normalizeDecimal(left.subtotal, 2), normalizeDecimal(right.subtotal, 2)) &&
    sameNullable(normalizeDecimal(left.tax_amount, 2), normalizeDecimal(right.tax_amount, 2)) &&
    sameNullable(normalizeDecimal(left.total_amount, 2), normalizeDecimal(right.total_amount, 2))
  );
}

function sameNormalizedLines(
  left: ComparableInvoice,
  right: ComparableInvoice
): boolean {
  const leftLines = sortedLineSignatures(left);
  const rightLines = sortedLineSignatures(right);

  return (
    leftLines.length === rightLines.length &&
    leftLines.every((signature, index) => signature === rightLines[index])
  );
}

function matchingLineCount(
  left: ComparableInvoice,
  right: ComparableInvoice
): number {
  const rightCounts = new Map<string, number>();
  for (const signature of sortedLineSignatures(right)) {
    rightCounts.set(signature, (rightCounts.get(signature) ?? 0) + 1);
  }

  let matches = 0;
  for (const signature of sortedLineSignatures(left)) {
    const count = rightCounts.get(signature) ?? 0;
    if (count > 0) {
      matches++;
      rightCounts.set(signature, count - 1);
    }
  }
  return matches;
}

function hasNumericLineDetail(item: ComparableLineItem): boolean {
  return (
    normalizeDecimal(item.quantity, 3) !== null ||
    normalizeDecimal(item.unit_price, 2) !== null ||
    normalizeDecimal(item.amount, 2) !== null
  );
}

function matchingDetailedLineCount(
  left: ComparableInvoice,
  right: ComparableInvoice
): number {
  const rightCounts = new Map<string, number>();
  for (const item of right.line_items) {
    const signature = lineItemSignature(item);
    rightCounts.set(signature, (rightCounts.get(signature) ?? 0) + 1);
  }

  let matches = 0;
  for (const item of left.line_items) {
    const signature = lineItemSignature(item);
    const count = rightCounts.get(signature) ?? 0;
    if (count > 0 && hasNumericLineDetail(item)) {
      matches++;
      rightCounts.set(signature, count - 1);
    }
  }
  return matches;
}

function lineItemsStronglyMatch(
  incoming: ComparableInvoice,
  existing: ComparableInvoice
): boolean {
  if (incoming.line_items.length === 0 || existing.line_items.length === 0) {
    return false;
  }

  const matchingLines = matchingLineCount(incoming, existing);
  const detailedMatches = matchingDetailedLineCount(incoming, existing);
  const comparedLines = Math.max(incoming.line_items.length, existing.line_items.length);
  const matchRatio = matchingLines / comparedLines;

  if (matchingLines >= 2 && detailedMatches >= 2 && matchRatio >= 0.8) return true;

  // A single exact line needs an independent supplier/date/number/total anchor.
  return (
    matchingLines === 1 &&
    comparedLines === 1 &&
    detailedMatches === 1 &&
    normalizeText(incoming.supplier_name) !== null &&
    normalizeText(incoming.supplier_name) === normalizeText(existing.supplier_name) &&
    ((normalizeDate(incoming.invoice_date) !== null &&
      normalizeDate(incoming.invoice_date) === normalizeDate(existing.invoice_date)) ||
      (normalizeText(incoming.invoice_number) !== null &&
        normalizeText(incoming.invoice_number) === normalizeText(existing.invoice_number)) ||
      (normalizeDecimal(incoming.total_amount, 2) !== null &&
        normalizeDecimal(incoming.total_amount, 2) === normalizeDecimal(existing.total_amount, 2)))
  );
}

function getPotentialReason(
  incoming: ComparableInvoice,
  existing: DuplicateCandidate
): { reason: string; priority: number } | null {
  const supplierMatches =
    normalizeText(incoming.supplier_name) !== null &&
    normalizeText(incoming.supplier_name) === normalizeText(existing.supplier_name);
  const incomingNumber = normalizeText(incoming.invoice_number);
  const existingNumber = normalizeText(existing.invoice_number);

  if (supplierMatches && incomingNumber && incomingNumber === existingNumber) {
    return {
      priority: 3,
      reason:
        "The normalized supplier name and invoice number match, while one or more dates, currency, amounts, due date, or line items differ.",
    };
  }

  const supplierDateAndTotalMatch =
    supplierMatches &&
    normalizeDate(incoming.invoice_date) !== null &&
    normalizeDate(incoming.invoice_date) === normalizeDate(existing.invoice_date) &&
    normalizeCurrency(incoming.currency) !== null &&
    normalizeCurrency(incoming.currency) === normalizeCurrency(existing.currency) &&
    normalizeDecimal(incoming.total_amount, 2) !== null &&
    normalizeDecimal(incoming.total_amount, 2) === normalizeDecimal(existing.total_amount, 2);

  if (supplierDateAndTotalMatch && incomingNumber !== existingNumber) {
    return {
      priority: 2,
      reason:
        "The normalized supplier, invoice date, currency, and total amount match, but the invoice number differs or is missing.",
    };
  }

  if (lineItemsStronglyMatch(incoming, existing)) {
    return {
      priority: 1,
      reason:
        "The line-item descriptions, quantities, unit prices, and amounts strongly match an existing invoice.",
    };
  }

  return null;
}

export function findDuplicateInvoice(
  incoming: ComparableInvoice,
  existingInvoices: DuplicateCandidate[]
): DuplicateMatch | null {
  const supplier = normalizeText(incoming.supplier_name);
  const invoiceNumber = normalizeText(incoming.invoice_number);
  const invoiceDate = normalizeDate(incoming.invoice_date);
  const currency = normalizeCurrency(incoming.currency);
  const total = normalizeDecimal(incoming.total_amount, 2);

  const exactCandidate = existingInvoices.find((existing) => {
    const existingSupplier = normalizeText(existing.supplier_name);
    const existingNumber = normalizeText(existing.invoice_number);
    const existingDate = normalizeDate(existing.invoice_date);
    const existingCurrency = normalizeCurrency(existing.currency);
    const existingTotal = normalizeDecimal(existing.total_amount, 2);

    return (
      supplier !== null &&
      invoiceNumber !== null &&
      invoiceDate !== null &&
      currency !== null &&
      total !== null &&
      supplier === existingSupplier &&
      invoiceNumber === existingNumber &&
      invoiceDate === existingDate &&
      currency === existingCurrency &&
      total === existingTotal &&
      normalizeDate(incoming.due_date) === normalizeDate(existing.due_date) &&
      normalizedAmountsMatch(incoming, existing) &&
      sameNormalizedLines(incoming, existing)
    );
  });

  if (exactCandidate) {
    return {
      existingInvoiceId: exactCandidate.id,
      kind: "EXACT",
      reason:
        "The normalized supplier, invoice number, dates, currency, monetary amounts, and line items match.",
    };
  }

  const potentialCandidates = existingInvoices
    .map((existing) => ({ existing, result: getPotentialReason(incoming, existing) }))
    .filter(
      (candidate): candidate is {
        existing: DuplicateCandidate;
        result: { reason: string; priority: number };
      } => candidate.result !== null
    )
    .sort((left, right) => right.result.priority - left.result.priority);

  const potential = potentialCandidates[0];
  if (!potential) return null;

  return {
    existingInvoiceId: potential.existing.id,
    kind: "POTENTIAL",
    reason: potential.result.reason,
  };
}
