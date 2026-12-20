# Duplicate invoice and batch processing verification log

**Date:** 2026-12-20

## Duplicate matcher scenarios

Command: npx.cmd tsx --test tests/duplicate-invoice.test.ts tests/batch-processing.test.ts

Result: **10 passed, 0 failed.** Nine matcher cases use representative extracted invoice objects and existing-record objects. Matching totals are normalized to database two-decimal precision, quantities to three decimals, and text is normalized for case and whitespace.

| Scenario | Detector result | Validation result |
| --- | --- | --- |
| Exact repeated invoice | EXACT, with existing ID | REVIEW, duplicate_invoice, WARNING |
| Same supplier and number, different total | POTENTIAL | REVIEW / WARNING |
| Same supplier, date, currency, and total, different number | POTENTIAL | REVIEW / WARNING |
| Same supplier, date, currency, and total, missing number | POTENTIAL | REVIEW / WARNING |
| Same number but different supplier, no other matching signals | No duplicate | No duplicate issue |
| Different supplier, number, and total | No duplicate | No duplicate issue |
| Two or more strongly matching line items | POTENTIAL | REVIEW / WARNING |
| Similar descriptions without matching numeric detail | No duplicate | No duplicate issue |
| Same supplier and number with changed due date or line details | POTENTIAL | REVIEW / WARNING |

## Five-file batch scenario

The automated batch test creates five in-memory PDF/PNG/JPG File objects and runs them through the independent batch runner with mocked extraction and storage. Four valid invoices save in memory; the repeated invoice becomes REVIEW and links to the first record; one malformed file reports an error while processing continues. Result: **4 saved in memory, 1 failed, 0 batch cancellations.** This does not write to Neon or call Gemini.

A separate live test sent five generated PDF fixtures through POST /api/analyze:

- Alpha invoice: saved with PASS.
- Exact copy: Gemini returned 503 UNAVAILABLE; it was not saved, so live duplicate matching could not be confirmed.
- Beta invoice: saved with PASS.
- Gamma invoice: Gemini returned 503 UNAVAILABLE; it was not saved.
- Malformed PDF: returned the safe unreadable-file error; it was not saved.
- Cleanup deleted both successfully saved fixture rows. A follow-up GET /api/analyze found no database records with the live-batch-* fixture filenames.

This live test exercised per-file success and provider failure handling, but did not confirm a live duplicate match because Gemini was unavailable for the duplicate copy.

## Database and application checks

- npx.cmd tsc --noEmit - passed.
- npm.cmd run lint - passed with 4 existing unused-variable warnings in .github/modernize/.runtime/agent-hooks/guardModernizeDelegation.mjs.
- npm.cmd run build - passed; Next.js included /, /invoices, /verification, /api/analyze, and /api/invoices/[id].
- npx.cmd tsx scripts/verify-duplicate-transaction.ts - passed. A Serializable Prisma transaction read 2 Neon invoice records and made no writes.
- Production HTTP smoke check - /, /invoices, and /verification returned HTTP 200. GET /api/analyze returned success. No live-test fixture files remained.

## Limits

No successful live Gemini exact-duplicate upload was verified due to provider 503 errors. No concurrent-upload race was exercised. The Serializable transaction check confirms the installed Neon adapter accepts this transaction configuration; conflict retries are implemented for Prisma P2034 errors per the Prisma ORM v7 transaction guidance: https://www.prisma.io/docs/orm/v7/prisma-client/queries/transactions#transaction-timing-issues

Duplicate warnings require human comparison. They are not proof of fraud and do not approve or reject payment.
