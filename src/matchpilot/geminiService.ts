import { GoogleGenAI } from "@google/genai";

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export interface AiExtractedInvoice {
  invoice_number: string;
  vendor_name: string;
  invoice_date: string;
  due_date: string | null;
  po_number: string | null;
  contract_number: string | null;
  currency: string;
  subtotal: number;
  tax: number;
  freight: number;
  total: number;
  payment_terms: string | null;
  bank_account_hint: string | null;
  language: string;
  overall_confidence: number;
  extraction_notes: string[];
  line_items: Array<{
    description: string;
    quantity: number;
    unit_price: number;
    amount: number;
  }>;
}

const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    invoice_number: { type: "string", description: "Extracted invoice number or empty string if illegible." },
    vendor_name: { type: "string", description: "Supplier/vendor name or UNKNOWN VENDOR if illegible." },
    invoice_date: { type: "string", description: "ISO date YYYY-MM-DD or empty string if missing." },
    due_date: { type: "string", description: "ISO due date YYYY-MM-DD or empty string if missing." },
    po_number: { type: "string", description: "Referenced Purchase Order number or empty string." },
    contract_number: { type: "string", description: "Referenced Contract number or empty string." },
    currency: { type: "string", description: "3-letter currency code (USD, EUR, GBP, INR)." },
    subtotal: { type: "number" },
    tax: { type: "number" },
    freight: { type: "number" },
    total: { type: "number" },
    payment_terms: { type: "string", description: "Payment terms such as Net 30 or empty string." },
    bank_account_hint: { type: "string", description: "Last 4 digits only if visible, e.g. ****1234, or empty string." },
    language: { type: "string", description: "ISO language code e.g. en, de, fr, es." },
    overall_confidence: { type: "number", description: "Confidence score between 0.0 and 1.0." },
    extraction_notes: {
      type: "array",
      items: { type: "string" },
      description: "Specific uncertainty warnings, garbled areas, or missing fields.",
    },
    line_items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          description: { type: "string" },
          quantity: { type: "number" },
          unit_price: { type: "number" },
          amount: { type: "number" },
        },
        required: ["description", "quantity", "unit_price", "amount"],
      },
    },
  },
  required: [
    "invoice_number",
    "vendor_name",
    "invoice_date",
    "currency",
    "subtotal",
    "tax",
    "total",
    "overall_confidence",
    "extraction_notes",
    "line_items",
  ],
};

export async function extractInvoiceWithAI(input: {
  text?: string;
  mimeType?: string;
  base64Data?: string;
}): Promise<AiExtractedInvoice> {
  const ai = getClient();
  if (!ai) {
    throw new Error(
      "AI extraction is not configured on this server. Add GEMINI_API_KEY in Settings > Secrets, or use standard deterministic extraction."
    );
  }

  const prompt =
    "Extract structured invoice data from the provided document. " +
    "CRITICAL RULES: Never fabricate or guess missing/illegible values. " +
    "If a number or vendor name is garbled or unreadable, leave it empty or 0, lower overall_confidence accordingly, and explain the issue clearly in extraction_notes. " +
    "Only return the last 4 digits for bank_account_hint (never full account numbers).";

  const contentBlocks: Array<
    | { type: "text"; text: string }
    | { type: "image"; mime_type: string; data: string }
    | { type: "document"; mime_type: string; data: string }
  > = [];

  if (input.base64Data && input.mimeType) {
    const cleanData = input.base64Data.replace(/^data:[^;]+;base64,/, "");
    if (input.mimeType.startsWith("image/")) {
      contentBlocks.push({
        type: "image",
        mime_type: input.mimeType,
        data: cleanData,
      });
    } else {
      contentBlocks.push({
        type: "document",
        mime_type: input.mimeType,
        data: cleanData,
      });
    }
  }

  contentBlocks.push({
    type: "text",
    text: input.text ? `${prompt}\n\nDocument text:\n${input.text.slice(0, 12000)}` : prompt,
  });

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: contentBlocks,
    system_instruction:
      "You are an Accounts Payable document extraction specialist. Return strictly accurate JSON matching the schema. Never invent financial figures.",
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: EXTRACTION_SCHEMA,
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim();
  if (!rawJson) {
    throw new Error("AI extraction returned an empty response.");
  }

  const parsed = JSON.parse(rawJson) as Partial<AiExtractedInvoice>;
  return {
    invoice_number: typeof parsed.invoice_number === "string" ? parsed.invoice_number : "",
    vendor_name: typeof parsed.vendor_name === "string" ? parsed.vendor_name : "UNKNOWN VENDOR",
    invoice_date: typeof parsed.invoice_date === "string" ? parsed.invoice_date : "",
    due_date: typeof parsed.due_date === "string" && parsed.due_date ? parsed.due_date : null,
    po_number: typeof parsed.po_number === "string" && parsed.po_number ? parsed.po_number : null,
    contract_number:
      typeof parsed.contract_number === "string" && parsed.contract_number
        ? parsed.contract_number
        : null,
    currency:
      typeof parsed.currency === "string" && ["USD", "EUR", "GBP", "INR"].includes(parsed.currency)
        ? parsed.currency
        : "USD",
    subtotal: Number.isFinite(Number(parsed.subtotal)) ? Number(parsed.subtotal) : 0,
    tax: Number.isFinite(Number(parsed.tax)) ? Number(parsed.tax) : 0,
    freight: Number.isFinite(Number(parsed.freight)) ? Number(parsed.freight) : 0,
    total: Number.isFinite(Number(parsed.total)) ? Number(parsed.total) : 0,
    payment_terms:
      typeof parsed.payment_terms === "string" && parsed.payment_terms
        ? parsed.payment_terms
        : null,
    bank_account_hint:
      typeof parsed.bank_account_hint === "string" && parsed.bank_account_hint
        ? parsed.bank_account_hint
        : null,
    language: typeof parsed.language === "string" && parsed.language ? parsed.language : "en",
    overall_confidence: Number.isFinite(Number(parsed.overall_confidence))
      ? Math.max(0.05, Math.min(1, Number(parsed.overall_confidence)))
      : 0.5,
    extraction_notes: Array.isArray(parsed.extraction_notes)
      ? parsed.extraction_notes.map(String).slice(0, 10)
      : [],
    line_items: Array.isArray(parsed.line_items)
      ? parsed.line_items.slice(0, 50).map((li) => ({
          description: String(li.description ?? ""),
          quantity: Number.isFinite(Number(li.quantity)) ? Number(li.quantity) : 0,
          unit_price: Number.isFinite(Number(li.unit_price)) ? Number(li.unit_price) : 0,
          amount: Number.isFinite(Number(li.amount)) ? Number(li.amount) : 0,
        }))
      : [],
  };
}

export async function askFinanceCopilot(params: {
  question: string;
  contextJson: string;
}): Promise<string> {
  const ai = getClient();
  if (!ai) {
    throw new Error(
      "AI Finance Copilot is not configured on this server. Add GEMINI_API_KEY in Settings > Secrets to enable conversational analysis."
    );
  }

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    system_instruction:
      "You are the MATCHPILOT AP Finance Operations Copilot. " +
      "Answer strictly using the authorized workspace data JSON provided below. " +
      "Cite exact invoice numbers (e.g., INV-9002), PO numbers, vendor names, amounts, and risk scores. " +
      "Never fabricate invoices, amounts, dates, or payment confirmations. " +
      "Never recommend silently approving critical exceptions (duplicates, vendor mismatches, or bank account changes). " +
      "Keep answers concise, crisp, and actionable for finance teams using short bullet points where helpful.",
    input: `Authorized AP workspace snapshot:\n${params.contextJson.slice(0, 18000)}\n\nUser question: ${params.question}`,
    store: false,
  });

  const answer = interaction.output_text?.trim();
  if (!answer) {
    throw new Error("Copilot returned an empty response.");
  }
  return answer;
}

export async function suggestExceptionResolution(params: {
  invoiceJson: string;
}): Promise<string> {
  const ai = getClient();
  if (!ai) {
    throw new Error(
      "AI resolution suggestions require GEMINI_API_KEY in Settings > Secrets. Use the deterministic action playbook in the meantime."
    );
  }

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    system_instruction:
      "You are an AP Exception Resolution Specialist for MATCHPILOT AP. " +
      "Draft a concise, actionable resolution plan (root cause, verification checklist, and short vendor outreach email draft if appropriate). " +
      "CRITICAL: Never silently approve critical exceptions (duplicates, vendor mismatches, bank changes, critical risk scores). Never invent numbers or PO references not present in the JSON.",
    input: `Draft a resolution plan for this invoice exception record:\n${params.invoiceJson.slice(0, 12000)}`,
    store: false,
  });

  const suggestion = interaction.output_text?.trim();
  if (!suggestion) {
    throw new Error("AI resolution suggestion returned an empty response.");
  }
  return suggestion;
}

