
import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "../../../db";
import { Prisma } from "@/generated/prisma/client";
import {
  addDuplicateReviewWarning,
  findDuplicateInvoice,
  storedInvoiceToCandidate,
  type ComparableInvoice,
} from "@/lib/duplicate-invoice";

// ==========================================
// 1. INVOICE DATA SCHEMA
// ==========================================

const InvoiceSchema = z.object({
  supplier_name: z.string().nullable(),
  invoice_number: z.string().nullable(),
  invoice_date: z.string().nullable(),
  due_date: z.string().nullable(),
  currency: z.string().nullable(),

  subtotal: z.number().nullable(),
  tax_amount: z.number().nullable(),
  total_amount: z.number().nullable(),

  line_items: z.array(
    z.object({
      description: z.string(),
      quantity: z.number().nullable(),
      unit_price: z.number().nullable(),
      amount: z.number().nullable(),
    })
  ),

  payment_status: z.enum(["PAID", "UNPAID", "UNKNOWN"]),
  currency_inferred: z.boolean(),
  extraction_notes: z.array(z.string()),
});

// ==========================================
// 2. FILE SETTINGS
// ==========================================

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const ALLOWED_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
];

// ==========================================
// 3. VALIDATION ENGINE
// ==========================================

type ValidationIssue = {
  field: string;
  severity: "ERROR" | "WARNING";
  message: string;
};

function validateInvoice(
  invoice: z.infer<typeof InvoiceSchema>
) {
  const issues: ValidationIssue[] = [];
  let totalChecks = 0;
  let passedChecks = 0;

  function addCheck(
    passed: boolean,
    field: string,
    message: string,
    severity: "ERROR" | "WARNING" = "ERROR"
  ) {
    totalChecks++;

    if (passed) {
      passedChecks++;
    } else {
      issues.push({ field, severity, message });
    }
  }

  const requiredFields = [
    ["supplier_name", invoice.supplier_name],
    ["invoice_number", invoice.invoice_number],
    ["invoice_date", invoice.invoice_date],
    ["due_date", invoice.due_date],
    ["currency", invoice.currency],
    ["total_amount", invoice.total_amount],
  ] as const;

  for (const [field, value] of requiredFields) {
    addCheck(
      value !== null && value !== "",
      field,
      `${field} is missing.`,
      "WARNING"
    );
  }

  if (
    invoice.subtotal !== null &&
    invoice.tax_amount !== null &&
    invoice.total_amount !== null
  ) {
    const calculatedTotal =
      invoice.subtotal + invoice.tax_amount;

    addCheck(
      Math.abs(calculatedTotal - invoice.total_amount) <= 0.01,
      "total_amount",
      `Total mismatch. Expected ${calculatedTotal.toFixed(2)}, but found ${invoice.total_amount.toFixed(2)}.`
    );
  }

  invoice.line_items.forEach((item, index) => {
    if (
      item.quantity !== null &&
      item.unit_price !== null &&
      item.amount !== null
    ) {
      const expectedAmount =
        item.quantity * item.unit_price;

      addCheck(
        Math.abs(expectedAmount - item.amount) <= 0.01,
        `line_items[${index}]`,
        `Line item ${index + 1} amount does not match quantity × unit price.`
      );
    }
  });

  function isValidDate(value: string | null) {
    if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return false;
    }

    const [year, month, day] = value.split("-").map(Number);

    const date = new Date(Date.UTC(year, month - 1, day));

    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }

  if (invoice.invoice_date !== null) {
    addCheck(
      isValidDate(invoice.invoice_date),
      "invoice_date",
      "Invoice date is invalid."
    );
  }

  if (invoice.due_date !== null) {
    addCheck(
      isValidDate(invoice.due_date),
      "due_date",
      "Due date is invalid."
    );
  }

  if (
    isValidDate(invoice.invoice_date) &&
    isValidDate(invoice.due_date)
  ) {
    addCheck(
      invoice.invoice_date! <= invoice.due_date!,
      "due_date",
      "Due date is earlier than invoice date."
    );
  }

  addCheck(
    !invoice.currency_inferred,
    "currency",
    "Currency was inferred and requires manual verification.",
    "WARNING"
  );

  addCheck(
    invoice.payment_status !== "UNKNOWN",
    "payment_status",
    "Payment status could not be confirmed.",
    "WARNING"
  );

  addCheck(
    invoice.extraction_notes.length === 0,
    "extraction_notes",
    "Gemini reported extraction uncertainties. Review the extraction notes.",
    "WARNING"
  );

  const hasErrors = issues.some(
    (issue) => issue.severity === "ERROR"
  );

  const hasWarnings = issues.some(
    (issue) => issue.severity === "WARNING"
  );

  const status: "PASS" | "REVIEW" | "FAIL" = hasErrors
    ? "FAIL"
    : hasWarnings
      ? "REVIEW"
      : "PASS";

  return {
    status,
    total_checks: totalChecks,
    passed_checks: passedChecks,
    failed_checks: totalChecks - passedChecks,
    issues,
  };
}

// ==========================================
// 4. DATE CONVERSION
// ==========================================

function toDatabaseDate(value: string | null): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

function isSerializableConflict(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2034"
  );
}

async function persistInvoiceWithDuplicateCheck(
  invoice: z.infer<typeof InvoiceSchema>,
  originalValidation: ReturnType<typeof validateInvoice>,
  file: File
) {
  const incoming: ComparableInvoice = {
    supplier_name: invoice.supplier_name,
    invoice_number: invoice.invoice_number,
    invoice_date: invoice.invoice_date,
    due_date: invoice.due_date,
    currency: invoice.currency,
    subtotal: invoice.subtotal,
    tax_amount: invoice.tax_amount,
    total_amount: invoice.total_amount,
    line_items: invoice.line_items,
  };

  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const existingInvoices = await tx.invoice.findMany({
            orderBy: { createdAt: "asc" },
            include: { lineItems: true },
          });
          const duplicateMatch = findDuplicateInvoice(
            incoming,
            existingInvoices.map(storedInvoiceToCandidate)
          );
          const validation = duplicateMatch
            ? addDuplicateReviewWarning(originalValidation, duplicateMatch)
            : originalValidation;

          const savedInvoice = await tx.invoice.create({
            data: {
              supplierName: invoice.supplier_name,
              invoiceNumber: invoice.invoice_number,
              invoiceDate: toDatabaseDate(invoice.invoice_date),
              dueDate: toDatabaseDate(invoice.due_date),
              currency: invoice.currency,
              currencyInferred: invoice.currency_inferred,
              subtotal: invoice.subtotal,
              tax: invoice.tax_amount,
              total: invoice.total_amount,
              paymentStatus: invoice.payment_status,
              validationStatus: validation.status,
              extractionNotes: JSON.stringify(invoice.extraction_notes),
              originalFileName: file.name,
              mimeType: file.type,
              fileSize: file.size,
              storageKey: null,
              lineItems: {
                create: invoice.line_items.map((item) => ({
                  description: item.description,
                  quantity: item.quantity,
                  unitPrice: item.unit_price,
                  amount: item.amount,
                })),
              },
              validationIssues: {
                create: validation.issues.map((issue) => ({
                  issueType:
                    issue.field === "duplicate_invoice" && duplicateMatch
                      ? `DUPLICATE_INVOICE:${duplicateMatch.existingInvoiceId}`
                      : "INVOICE_VALIDATION",
                  severity: issue.severity,
                  field: issue.field,
                  message: issue.message,
                })),
              },
            },
          });

          return { savedInvoice, validation, duplicateMatch };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10000,
          timeout: 20000,
        }
      );
    } catch (error) {
      if (!isSerializableConflict(error) || attempt === 5) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 25));
    }
  }

  throw new Error("Invoice could not be saved after concurrent write retries.");
}

// ==========================================
// 5. POST - ANALYZE AND SAVE INVOICE
// ==========================================

function resolveFileMimeType(file: File): (typeof ALLOWED_TYPES)[number] | null {
  if (ALLOWED_TYPES.includes(file.type)) return file.type as (typeof ALLOWED_TYPES)[number];
  if (file.type) return null;
  const extension = file.name.toLowerCase().split('.').pop();
  if (extension === 'pdf') return 'application/pdf';
  if (extension === 'png') return 'image/png';
  if (extension === 'jpg' || extension === 'jpeg') return 'image/jpeg';
  return null;
}

class SafeProcessingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type AnalysisStage = 'EXTRACTING' | 'VALIDATING' | 'CHECKING_DUPLICATES';
type AnalysisSuccess = {
  success: true;
  message: string;
  invoice: z.infer<typeof InvoiceSchema>;
  validation: ReturnType<typeof validateInvoice>;
  duplicate_match: { invoice_id: string; kind: 'EXACT' | 'POTENTIAL'; reason: string } | null;
  saved_invoice_id: string;
};

function getPublicProcessingError(error: unknown): { status: number; message: string } {
  if (error instanceof SafeProcessingError) return { status: error.status, message: error.message };
  const providerStatus = typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' ? error.status : 500;
  if (providerStatus === 429) return { status: 429, message: 'Gemini API quota or rate limit reached. Retry this file later.' };
  if (providerStatus === 503) return { status: 503, message: 'Gemini service is temporarily unavailable. Retry this file later.' };
  if (providerStatus === 401 || providerStatus === 403) return { status: providerStatus, message: 'Gemini API authentication or permission failed.' };
  if (providerStatus === 400) return { status: 422, message: 'Gemini could not read this file. Check that it is a valid, unencrypted PDF or image.' };
  if (error instanceof Error && /Gemini returned (an empty response|invalid JSON)/i.test(error.message)) return { status: 422, message: error.message };
  return { status: 500, message: 'Invoice analysis or database save failed. Server logs contain diagnostic details; retry this file after checking the service.' };
}

async function analyzeAndSaveInvoice(
  file: File,
  ai: GoogleGenAI,
  onStage?: (stage: AnalysisStage) => void
): Promise<AnalysisSuccess> {
  const mimeType = resolveFileMimeType(file);
  if (!mimeType) throw new SafeProcessingError('Only PDF, PNG and JPG files are supported.');
  if (file.size === 0 || file.size > MAX_FILE_SIZE) throw new SafeProcessingError('File must be between 1 byte and 10 MB.');

  onStage?.('EXTRACTING');
  const buffer = Buffer.from(await file.arrayBuffer());
  const base64 = buffer.toString('base64');
  const instructions = `
You are an expert invoice data extraction and verification AI. Analyze only the uploaded invoice. Never combine information from another document or invent missing data.
Extract supplier_name, invoice_number, invoice_date, due_date, currency, subtotal, tax_amount, total_amount, line_items, payment_status, currency_inferred, and extraction_notes.
Use null for missing values, YYYY-MM-DD for dates, numbers without currency symbols, and ISO currency codes when known. Extract every visible line item. Explain uncertainty in extraction_notes.
Payment status is PAID only with clear evidence, UNPAID only with clear evidence, otherwise UNKNOWN. Bank details alone do not imply payment.
Currency explicitly printed means currency_inferred=false. Context-inferred currency means true and requires an extraction note. If uncertain, use null and true.
Return valid JSON only:
{"supplier_name":"string or null","invoice_number":"string or null","invoice_date":"YYYY-MM-DD or null","due_date":"YYYY-MM-DD or null","currency":"ISO currency code or null","subtotal":0,"tax_amount":0,"total_amount":0,"line_items":[{"description":"string","quantity":1,"unit_price":0,"amount":0}],"payment_status":"PAID, UNPAID, or UNKNOWN","currency_inferred":false,"extraction_notes":[]}
Use null for missing text and numeric values and missing line-item values.
`;

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash',
    contents: [{ role: 'user', parts: [{ text: instructions }, { inlineData: { mimeType, data: base64 } }] }],
    config: { responseMimeType: 'application/json', temperature: 0.1 },
  });
  if (!response.text) throw new Error('Gemini returned an empty response.');

  let extractedData: unknown;
  try {
    extractedData = JSON.parse(response.text);
  } catch {
    throw new Error('Gemini returned invalid JSON.');
  }

  onStage?.('VALIDATING');
  const parsed = InvoiceSchema.safeParse(extractedData);
  if (!parsed.success) {
    console.error('Invoice extraction schema validation failed:', parsed.error.issues);
    throw new SafeProcessingError('Gemini extraction did not match the required invoice fields. Check the file and retry.', 422);
  }

  const invoice = parsed.data;
  const baseValidation = validateInvoice(invoice);
  onStage?.('CHECKING_DUPLICATES');
  const { savedInvoice, validation, duplicateMatch } = await persistInvoiceWithDuplicateCheck(invoice, baseValidation, file);
  return {
    success: true,
    message: duplicateMatch ? 'Invoice analyzed and saved for manual duplicate verification.' : 'Invoice analyzed, validated and saved successfully.',
    invoice,
    validation,
    duplicate_match: duplicateMatch ? { invoice_id: duplicateMatch.existingInvoiceId, kind: duplicateMatch.kind, reason: duplicateMatch.reason } : null,
    saved_invoice_id: savedInvoice.id,
  };
}

function createProgressResponse(file: File, fileId: string, ai: GoogleGenAI): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`${JSON.stringify({ file_id: fileId, ...event })}\n`));
      try {
        const result = await analyzeAndSaveInvoice(file, ai, (status) => emit({ type: 'progress', status }));
        emit({ type: 'progress', status: 'COMPLETED' });
        emit({ type: 'result', ...result });
      } catch (error) {
        console.error(`Invoice processing failed for ${file.name}:`, error);
        emit({ type: 'progress', status: 'FAILED' });
        emit({ type: 'result', success: false, error: getPublicProcessingError(error).message });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no' } });
}

export async function POST(request: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ success: false, error: 'Gemini API key is missing.' }, { status: 500 });
    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) return NextResponse.json({ success: false, error: 'Please upload an invoice.' }, { status: 400 });

    const ai = new GoogleGenAI({ apiKey });
    if (request.headers.get('accept')?.includes('application/x-ndjson')) {
      const rawId = formData.get('file_id');
      return createProgressResponse(file, typeof rawId === 'string' ? rawId.slice(0, 120) : 'invoice', ai);
    }

    return NextResponse.json(await analyzeAndSaveInvoice(file, ai));
  } catch (error) {
    console.error('Invoice analysis or database persistence error:', error);
    const publicError = getPublicProcessingError(error);
    return NextResponse.json({ success: false, error: publicError.message }, { status: publicError.status });
  }
}

// ==========================================
// 6. GET - RETRIEVE SAVED INVOICES
// ==========================================

export async function GET() {
  try {
    const [
      invoices,
      total,
      passed,
      review,
      failed,
      potentialDuplicates,
    ] = await Promise.all([
      prisma.invoice.findMany({
        orderBy: {
          createdAt: "desc",
        },
        include: {
          lineItems: true,
          validationIssues: true,
        },
      }),

      prisma.invoice.count(),

      prisma.invoice.count({
        where: {
          validationStatus: "PASS",
        },
      }),

      prisma.invoice.count({
        where: {
          validationStatus: "REVIEW",
        },
      }),

      prisma.invoice.count({
        where: {
          validationStatus: "FAIL",
        },
      }),

      prisma.invoice.count({
        where: {
          validationIssues: {
            some: {
              field: "duplicate_invoice",
            },
          },
        },
      }),
    ]);

    const formattedInvoices = invoices.map((invoice) => ({
      id: invoice.id,
      supplier_name: invoice.supplierName,
      invoice_number: invoice.invoiceNumber,

      invoice_date: invoice.invoiceDate
        ?.toISOString()
        .slice(0, 10) ?? null,

      due_date: invoice.dueDate
        ?.toISOString()
        .slice(0, 10) ?? null,

      currency: invoice.currency,
      currency_inferred: invoice.currencyInferred,

      subtotal: invoice.subtotal?.toString() ?? null,
      tax_amount: invoice.tax?.toString() ?? null,
      total_amount: invoice.total?.toString() ?? null,

      payment_status: invoice.paymentStatus,
      validation_status: invoice.validationStatus,
      duplicate_invoice_id:
        invoice.validationIssues
          .find((issue) => issue.field === "duplicate_invoice")
          ?.issueType.replace(/^DUPLICATE_INVOICE:/, "") ?? null,

      original_file_name: invoice.originalFileName,
      created_at: invoice.createdAt,

      line_items: invoice.lineItems.map((item) => ({
        description: item.description,
        quantity: item.quantity?.toString() ?? null,
        unit_price: item.unitPrice?.toString() ?? null,
        amount: item.amount?.toString() ?? null,
      })),

      validation_issues: invoice.validationIssues.map(
        (issue) => ({
          id: issue.id,
          issue_type: issue.issueType,
          severity: issue.severity,
          field: issue.field,
          message: issue.message,
        })
      ),
    }));

    return NextResponse.json({
      success: true,

      statistics: {
        total,
        passed,
        review,
        failed,
        potential_duplicates: potentialDuplicates,
      },

      invoices: formattedInvoices,
    });

  } catch (error) {
    console.error(
      "Failed to retrieve invoices:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error: "Unable to retrieve saved invoices.",
      },
      { status: 500 }
    );
  }
}
