import { randomUUID } from "node:crypto";

export enum DocumentType {
  INVOICE = "invoice",
  PURCHASE_ORDER = "purchase_order",
  RECEIPT = "receipt",
  UNKNOWN = "unknown",
}

export enum MatchStatus {
  PERFECT_MATCH = "perfect_match",
  PARTIAL_MATCH = "partial_match",
  MISMATCH = "mismatch",
  MISSING_DOCUMENT = "missing_document",
  DUPLICATE_SUSPECT = "duplicate_suspect",
  PENDING_REVIEW = "pending_review",
  EXCEPTION = "exception",
}

export enum ExceptionSeverity {
  CRITICAL = "critical",
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
  INFO = "info",
}

export enum ExceptionCategory {
  AMOUNT_MISMATCH = "amount_mismatch",
  QUANTITY_MISMATCH = "quantity_mismatch",
  PRICE_MISMATCH = "price_mismatch",
  VENDOR_MISMATCH = "vendor_mismatch",
  DATE_ANOMALY = "date_anomaly",
  MISSING_PO = "missing_po",
  MISSING_RECEIPT = "missing_receipt",
  DUPLICATE_INVOICE = "duplicate_invoice",
  OCR_LOW_CONFIDENCE = "ocr_low_confidence",
  LINE_ITEM_MISMATCH = "line_item_mismatch",
  TAX_MISMATCH = "tax_mismatch",
  CURRENCY_MISMATCH = "currency_mismatch",
  UNMATCHED_INVOICE = "unmatched_invoice",
  PO_OVERRECEIPT = "po_overreceipt",
  FRAUD_SIGNAL = "fraud_signal",
}

export interface LineItem {
  line_number: number;
  description: string;
  quantity: number;
  unit_price: number;
  amount: number;
  uom: string;
  sku?: string | null;
  confidence: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  vendor_name: string;
  vendor_id?: string | null;
  invoice_date: string;
  due_date?: string | null;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  po_number?: string | null;
  line_items: LineItem[];
  source_file?: string | null;
  ocr_confidence: number;
  raw_text?: string | null;
  extracted_at: string;
  metadata: Record<string, unknown>;
}

export interface PurchaseOrder {
  id: string;
  po_number: string;
  vendor_name: string;
  vendor_id?: string | null;
  order_date: string;
  currency: string;
  total: number;
  status: string;
  line_items: LineItem[];
  metadata: Record<string, unknown>;
}

export interface GoodsReceipt {
  id: string;
  receipt_number: string;
  po_number: string;
  receipt_date: string;
  vendor_name: string;
  line_items: LineItem[];
  total_received: number;
  metadata: Record<string, unknown>;
}

export interface MatchException {
  id: string;
  category: ExceptionCategory;
  severity: ExceptionSeverity;
  title: string;
  explanation: string;
  evidence: string[];
  recommended_action: string;
  related_fields: string[];
  confidence: number;
  auto_resolvable: boolean;
}

export interface ThreeWayMatchResult {
  id: string;
  invoice_id: string;
  po_number?: string | null;
  receipt_number?: string | null;
  status: MatchStatus;
  overall_score: number;
  exceptions: MatchException[];
  matched_fields: Record<string, unknown>;
  differences: Record<string, unknown>;
  explanation_summary: string;
  requires_human_review: boolean;
  created_at: string;
  audit_trail: string[];
}

export interface ProcessingResult {
  invoice: Invoice;
  match_result: ThreeWayMatchResult | null;
  extraction_notes: string[];
  processing_time_ms: number;
  success: boolean;
  error?: string | null;
}

export interface ActionPlanStep {
  priority: number;
  severity: string;
  title: string;
  action: string;
  auto_resolvable: boolean;
  evidence: string[];
  category: string;
}

export function createLineItem(partial: Partial<LineItem>): LineItem {
  return {
    line_number: partial.line_number ?? 1,
    description: partial.description ?? "",
    quantity: partial.quantity ?? 0.0,
    unit_price: partial.unit_price ?? 0.0,
    amount: partial.amount ?? 0.0,
    uom: partial.uom ?? "EA",
    sku: partial.sku ?? null,
    confidence: partial.confidence ?? 1.0,
  };
}

export function createInvoice(
  partial: Partial<Invoice> & Pick<Invoice, "invoice_number" | "vendor_name" | "invoice_date">
): Invoice {
  return {
    id: partial.id ?? randomUUID(),
    invoice_number: partial.invoice_number,
    vendor_name: partial.vendor_name,
    vendor_id: partial.vendor_id ?? null,
    invoice_date: partial.invoice_date,
    due_date: partial.due_date ?? null,
    currency: partial.currency ?? "USD",
    subtotal: partial.subtotal ?? 0.0,
    tax: partial.tax ?? 0.0,
    total: partial.total ?? 0.0,
    po_number: partial.po_number ?? null,
    line_items: (partial.line_items ?? []).map(createLineItem),
    source_file: partial.source_file ?? null,
    ocr_confidence: partial.ocr_confidence ?? 1.0,
    raw_text: partial.raw_text ?? null,
    extracted_at: partial.extracted_at ?? new Date().toISOString(),
    metadata: partial.metadata ?? {},
  };
}

export function createPurchaseOrder(
  partial: Partial<PurchaseOrder> & Pick<PurchaseOrder, "po_number" | "vendor_name" | "order_date">
): PurchaseOrder {
  return {
    id: partial.id ?? randomUUID(),
    po_number: partial.po_number,
    vendor_name: partial.vendor_name,
    vendor_id: partial.vendor_id ?? null,
    order_date: partial.order_date,
    currency: partial.currency ?? "USD",
    total: partial.total ?? 0.0,
    status: partial.status ?? "open",
    line_items: (partial.line_items ?? []).map(createLineItem),
    metadata: partial.metadata ?? {},
  };
}

export function createGoodsReceipt(
  partial: Partial<GoodsReceipt> &
    Pick<GoodsReceipt, "receipt_number" | "po_number" | "receipt_date" | "vendor_name">
): GoodsReceipt {
  return {
    id: partial.id ?? randomUUID(),
    receipt_number: partial.receipt_number,
    po_number: partial.po_number,
    receipt_date: partial.receipt_date,
    vendor_name: partial.vendor_name,
    line_items: (partial.line_items ?? []).map(createLineItem),
    total_received: partial.total_received ?? 0.0,
    metadata: partial.metadata ?? {},
  };
}

export function createMatchException(
  partial: Omit<MatchException, "id" | "evidence" | "related_fields" | "confidence" | "auto_resolvable"> &
    Partial<Pick<MatchException, "id" | "evidence" | "related_fields" | "confidence" | "auto_resolvable">>
): MatchException {
  return {
    id: partial.id ?? randomUUID(),
    category: partial.category,
    severity: partial.severity,
    title: partial.title,
    explanation: partial.explanation,
    evidence: partial.evidence ?? [],
    recommended_action: partial.recommended_action,
    related_fields: partial.related_fields ?? [],
    confidence: partial.confidence ?? 1.0,
    auto_resolvable: partial.auto_resolvable ?? false,
  };
}

export function createMatchResult(
  partial: Omit<
    ThreeWayMatchResult,
    "id" | "overall_score" | "exceptions" | "matched_fields" | "differences" | "explanation_summary" | "requires_human_review" | "created_at" | "audit_trail"
  > &
    Partial<
      Pick<
        ThreeWayMatchResult,
        "id" | "overall_score" | "exceptions" | "matched_fields" | "differences" | "explanation_summary" | "requires_human_review" | "created_at" | "audit_trail"
      >
    >
): ThreeWayMatchResult {
  return {
    id: partial.id ?? randomUUID(),
    invoice_id: partial.invoice_id,
    po_number: partial.po_number ?? null,
    receipt_number: partial.receipt_number ?? null,
    status: partial.status,
    overall_score: partial.overall_score ?? 0.0,
    exceptions: partial.exceptions ?? [],
    matched_fields: partial.matched_fields ?? {},
    differences: partial.differences ?? {},
    explanation_summary: partial.explanation_summary ?? "",
    requires_human_review: partial.requires_human_review ?? true,
    created_at: partial.created_at ?? new Date().toISOString(),
    audit_trail: partial.audit_trail ?? [],
  };
}
