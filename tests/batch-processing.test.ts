import assert from "node:assert/strict";
import test from "node:test";
import { findDuplicateInvoice, addDuplicateReviewWarning, type ComparableInvoice, type DuplicateCandidate } from "../src/lib/duplicate-invoice";
import { processIndependently } from "../src/lib/independent-batch";

const fixtureInvoices: Record<string, ComparableInvoice> = {
  "invoice-a.pdf": {
    supplier_name: "Acme Office Supplies",
    invoice_number: "AC-501",
    invoice_date: "2026-11-01",
    due_date: "2026-12-01",
    currency: "USD",
    subtotal: "100.00",
    tax_amount: "8.25",
    total_amount: "108.25",
    line_items: [{ description: "Paper", quantity: 2, unit_price: 50, amount: 100 }],
  },
  "invoice-a-copy.png": {
    supplier_name: " acme   office supplies ",
    invoice_number: "ac-501",
    invoice_date: "2026-11-01",
    due_date: "2026-12-01",
    currency: "usd",
    subtotal: 100,
    tax_amount: 8.25,
    total_amount: 108.25,
    line_items: [{ description: "paper", quantity: 2, unit_price: 50, amount: 100 }],
  },
  "invoice-b.jpg": {
    supplier_name: "Northwind Stationery",
    invoice_number: "NW-9",
    invoice_date: "2026-11-03",
    due_date: "2026-12-03",
    currency: "USD",
    subtotal: 50,
    tax_amount: 4.13,
    total_amount: 54.13,
    line_items: [{ description: "Envelopes", quantity: 1, unit_price: 50, amount: 50 }],
  },
  "invoice-c.pdf": {
    supplier_name: "Contoso Services",
    invoice_number: "CT-200",
    invoice_date: "2026-11-04",
    due_date: "2026-12-04",
    currency: "EUR",
    subtotal: 300,
    tax_amount: 30,
    total_amount: 330,
    line_items: [{ description: "Monthly support", quantity: 3, unit_price: 100, amount: 300 }],
  },
};

test("five-file batch continues after malformed input and saves a duplicate for review", async () => {
  const files = [
    new File(["fixture invoice A"], "invoice-a.pdf", { type: "application/pdf" }),
    new File(["duplicate fixture A"], "invoice-a-copy.png", { type: "image/png" }),
    new File(["malformed document"], "malformed.pdf", { type: "application/pdf" }),
    new File(["fixture invoice B"], "invoice-b.jpg", { type: "image/jpeg" }),
    new File(["fixture invoice C"], "invoice-c.pdf", { type: "application/pdf" }),
  ];

  const stored: DuplicateCandidate[] = [];
  let saveCount = 0;
  const outcomes = await processIndependently(files, async (file) => {
    if (file.name === "malformed.pdf") {
      throw new Error("Gemini could not read this file. Check that it is a valid, unencrypted PDF or image.");
    }

    const invoice = fixtureInvoices[file.name];
    const duplicateMatch = findDuplicateInvoice(invoice, stored);
    const validation = duplicateMatch
      ? addDuplicateReviewWarning({ status: "PASS" as const, issues: [] }, duplicateMatch)
      : { status: "PASS" as const, issues: [] };

    // The mock save succeeds before the test reports a completed result.
    const id = `saved-${++saveCount}`;
    stored.push({ ...invoice, id });
    return { fileName: file.name, id, validationStatus: validation.status, duplicateMatch };
  });

  assert.equal(outcomes.length, 5);
  assert.equal(outcomes.filter((outcome) => outcome.success).length, 4);
  assert.equal(outcomes.filter((outcome) => !outcome.success).length, 1);
  assert.equal(saveCount, 4);

  const duplicate = outcomes.find((outcome) => outcome.success && outcome.item.name === "invoice-a-copy.png");
  assert.ok(duplicate?.success);
  assert.equal(duplicate.result.validationStatus, "REVIEW");
  assert.equal(duplicate.result.duplicateMatch?.kind, "EXACT");
  assert.equal(duplicate.result.duplicateMatch?.existingInvoiceId, "saved-1");

  const malformed = outcomes.find((outcome) => !outcome.success);
  assert.ok(malformed && !malformed.success);
  assert.match(malformed.error, /Gemini could not read this file/);

  assert.deepEqual(
    outcomes.filter((outcome) => outcome.success).map((outcome) => outcome.result.fileName),
    ["invoice-a.pdf", "invoice-a-copy.png", "invoice-b.jpg", "invoice-c.pdf"]
  );
});
