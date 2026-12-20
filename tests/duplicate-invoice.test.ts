import assert from "node:assert/strict";
import test from "node:test";
import {
  addDuplicateReviewWarning,
  findDuplicateInvoice,
  type ComparableInvoice,
  type DuplicateCandidate,
} from "../src/lib/duplicate-invoice";

const baseline: ComparableInvoice = {
  supplier_name: "Acme Office Supplies",
  invoice_number: "AC-1042",
  invoice_date: "2026-12-01",
  due_date: "2026-12-31",
  currency: "USD",
  subtotal: 100,
  tax_amount: 8.25,
  total_amount: 108.25,
  line_items: [
    {
      description: "Printer paper case",
      quantity: 2,
      unit_price: 50,
      amount: 100,
    },
  ],
};

function candidate(
  overrides: Partial<ComparableInvoice> = {}
): DuplicateCandidate {
  return { ...baseline, ...overrides, id: "existing-invoice-1" };
}

function assertManualReview(
  match: ReturnType<typeof findDuplicateInvoice>
) {
  assert.ok(match);
  const validation = addDuplicateReviewWarning(
    { status: "PASS", issues: [] },
    match
  );
  assert.equal(validation.status, "REVIEW");
  assert.equal(validation.issues.at(-1)?.field, "duplicate_invoice");
  assert.equal(validation.issues.at(-1)?.severity, "WARNING");
}

test("exact repeated invoice is flagged for review after normalization", () => {
  const incoming: ComparableInvoice = {
    ...baseline,
    supplier_name: "  ACME   Office Supplies ",
    invoice_number: " ac-1042 ",
    subtotal: 100.004,
    tax_amount: "8.25",
    total_amount: "108.250",
    line_items: [
      {
        description: " PRINTER  PAPER CASE ",
        quantity: "2.000",
        unit_price: "50.00",
        amount: "100.000",
      },
    ],
  };

  const match = findDuplicateInvoice(incoming, [candidate()]);
  assert.equal(match?.kind, "EXACT");
  assert.equal(match?.existingInvoiceId, "existing-invoice-1");

  const validation = addDuplicateReviewWarning(
    { status: "PASS", issues: [], total_checks: 8 },
    match!
  );
  assert.equal(validation.status, "REVIEW");
  assert.equal(validation.issues[0].field, "duplicate_invoice");
  assert.equal(validation.issues[0].severity, "WARNING");
  assert.equal(
    validation.issues[0].issueType,
    "DUPLICATE_INVOICE:existing-invoice-1"
  );
});

test("same supplier and invoice number with a different total is potential", () => {
  const match = findDuplicateInvoice(
    { ...baseline, total_amount: 118.25 },
    [candidate()]
  );
  assert.equal(match?.kind, "POTENTIAL");
  assert.match(match?.reason ?? "", /supplier name and invoice number match/i);
  assertManualReview(match);
});

test("same supplier, date, currency, and total with another invoice number is potential", () => {
  const match = findDuplicateInvoice(
    { ...baseline, invoice_number: "AC-1042-REV" },
    [candidate()]
  );
  assert.equal(match?.kind, "POTENTIAL");
  assert.match(match?.reason ?? "", /invoice number differs or is missing/i);
  assertManualReview(match);
});

test("same supplier, date, currency, and total with a missing invoice number is potential", () => {
  const match = findDuplicateInvoice(
    { ...baseline, invoice_number: null },
    [candidate()]
  );
  assert.equal(match?.kind, "POTENTIAL");
  assertManualReview(match);
});

test("same invoice number with a different supplier alone is not a duplicate", () => {
  const match = findDuplicateInvoice(
    {
      ...baseline,
      supplier_name: "Northwind Stationery",
      invoice_date: "2026-10-10",
      due_date: "2026-11-10",
      currency: "EUR",
      subtotal: 275,
      tax_amount: 27.5,
      total_amount: 302.5,
      line_items: [{ description: "Envelope pack", quantity: 5, unit_price: 55, amount: 275 }],
    },
    [candidate()]
  );
  assert.equal(match, null);
});

test("different supplier, invoice number, and total is not a duplicate", () => {
  const match = findDuplicateInvoice(
    {
      ...baseline,
      supplier_name: "Northwind Stationery",
      invoice_number: "NW-889",
      subtotal: 275,
      tax_amount: 27.5,
      total_amount: 302.5,
      line_items: [{ description: "Envelope pack", quantity: 5, unit_price: 55, amount: 275 }],
    },
    [candidate()]
  );
  assert.equal(match, null);
});

test("two matching normalized line items flag a potential duplicate", () => {
  const existing = candidate({
    supplier_name: "Different supplier",
    invoice_number: "OTHER-22",
    invoice_date: "2026-11-15",
    line_items: [
      { description: "USB-C cable", quantity: 3, unit_price: 8, amount: 24 },
      { description: "Laptop stand", quantity: 1, unit_price: 42, amount: 42 },
    ],
  });
  const incoming: ComparableInvoice = {
    ...baseline,
    line_items: [
      { description: " usb-c   cable ", quantity: "3.000", unit_price: "8.00", amount: "24.00" },
      { description: "Laptop Stand", quantity: 1, unit_price: 42, amount: 42 },
    ],
  };

  const match = findDuplicateInvoice(incoming, [existing]);
  assert.equal(match?.kind, "POTENTIAL");
  assert.match(match?.reason ?? "", /line-item descriptions/i);
  assertManualReview(match);
});

test("similar descriptions without matching numeric detail do not trigger a line-only match", () => {
  const existing = candidate({
    supplier_name: "Different supplier",
    invoice_number: "OTHER-22",
    invoice_date: "2026-11-15",
    line_items: [
      { description: "Consulting service", quantity: null, unit_price: null, amount: null },
      { description: "Monthly support", quantity: null, unit_price: null, amount: null },
    ],
  });
  const incoming: ComparableInvoice = {
    ...baseline,
    line_items: [
      { description: "Consulting service", quantity: null, unit_price: null, amount: null },
      { description: "Monthly support", quantity: null, unit_price: null, amount: null },
    ],
  };

  assert.equal(findDuplicateInvoice(incoming, [existing]), null);
});

test("changed due date or line details with matching supplier and number stays a potential duplicate", () => {
  const match = findDuplicateInvoice(
    { ...baseline, due_date: "2027-01-15", line_items: [] },
    [candidate()]
  );
  assert.equal(match?.kind, "POTENTIAL");
  assertManualReview(match);
});
