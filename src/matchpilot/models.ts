import { randomUUID } from "node:crypto";

export enum DocumentType {
  INVOICE = "invoice",
  PURCHASE_ORDER = "purchase_order",
  RECEIPT = "receipt",
  CONTRACT = "contract",
  DELIVERY_NOTE = "delivery_note",
  SERVICE_ENTRY = "service_entry",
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

export enum WorkflowState {
  NEEDS_REVIEW = "needs_review",
  APPROVED = "approved",
  ON_HOLD = "on_hold",
  REJECTED = "rejected",
  ESCALATED = "escalated",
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
  freight?: number;
  total: number;
  po_number?: string | null;
  contract_number?: string | null;
  department?: string | null;
  payment_terms?: string | null;
  bank_account_hint?: string | null;
  language?: string | null;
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
  department?: string | null;
  contract_number?: string | null;
  line_items: LineItem[];
  metadata: Record<string, unknown>;
}

export interface GoodsReceipt {
  id: string;
  receipt_number: string;
  po_number: string;
  receipt_date: string;
  vendor_name: string;
  document_type?: "goods_receipt" | "delivery_note" | "service_entry";
  line_items: LineItem[];
  total_received: number;
  metadata: Record<string, unknown>;
}

export interface Contract {
  id: string;
  contract_number: string;
  vendor_name: string;
  title: string;
  start_date: string;
  end_date: string;
  currency: string;
  max_value: number;
  payment_terms: string;
  department?: string;
  status: "active" | "expired" | "pending";
}

export interface VendorCommunication {
  id: string;
  timestamp: string;
  author: string;
  channel: "email" | "phone" | "portal" | "internal";
  summary: string;
}

export interface VendorDocument {
  id: string;
  doc_type: "W-9" | "COI" | "MSA" | "NDA" | "Bank Letter" | "Other";
  reference: string;
  status: "verified" | "pending" | "expired";
  updated_at: string;
}

export interface VendorProfile {
  id: string;
  name: string;
  tax_id: string;
  payment_terms: string;
  department: string;
  preferred_currency: string;
  verification_status: "verified" | "pending" | "flagged";
  bank_account_masked: string;
  bank_routing_masked: string;
  bank_last_changed: string;
  notes: string;
  created_at: string;
  custom_amount_tolerance_pct?: number | null;
  require_po?: boolean;
  communications?: VendorCommunication[];
  documents?: VendorDocument[];
}

export interface RiskSignal {
  code: string;
  category: string;
  severity: "critical" | "high" | "medium" | "low";
  finding_type: "anomaly_alert" | "confirmed_finding";
  title: string;
  explanation: string;
  evidence: string[];
  investigation_steps: string[];
  points: number;
}

export interface RiskAssessment {
  score: number; // 0-100
  level: "low" | "moderate" | "elevated" | "critical";
  finding_summary: string;
  signals: RiskSignal[];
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
  root_cause?: string;
}

export interface ThreeWayMatchResult {
  id: string;
  invoice_id: string;
  po_number?: string | null;
  receipt_number?: string | null;
  receipt_numbers?: string[];
  contract_number?: string | null;
  suggested_po_number?: string | null;
  match_mode?: "3-way" | "4-way";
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

export interface ToleranceConfig {
  amount_tolerance_pct: number; // decimal, e.g. 0.02 = 2%
  amount_tolerance_abs: number; // currency units, e.g. 1.00 = $1
  qty_tolerance: number; // units, e.g. 0.01
  ocr_confidence_threshold: number; // decimal, e.g. 0.75 = 75%
  tax_tolerance_pct?: number; // decimal, e.g. 0.01 = 1%
}

export interface ApprovalDelegation {
  from_role: "AP Manager" | "Department Manager" | "CFO Approval";
  delegate_to: string;
  until_date: string;
  active: boolean;
}

export interface ApprovalPolicy {
  auto_approve_limit: number;
  manager_threshold: number;
  cfo_threshold: number;
  sla_hours_critical: number;
  sla_hours_standard: number;
  delegation?: ApprovalDelegation | null;
}

export const DEFAULT_TOLERANCES: ToleranceConfig = {
  amount_tolerance_pct: 0.02,
  amount_tolerance_abs: 1.0,
  qty_tolerance: 0.01,
  ocr_confidence_threshold: 0.75,
  tax_tolerance_pct: 0.01,
};

export const DEFAULT_APPROVAL_POLICY: ApprovalPolicy = {
  auto_approve_limit: 2500,
  manager_threshold: 5000,
  cfo_threshold: 25000,
  sla_hours_critical: 4,
  sla_hours_standard: 48,
};

export interface OcrFieldDiagnostic {
  field: string;
  label: string;
  value: string;
  confidence: number;
  issue?: string;
}

export interface OcrQualityReport {
  overall_score: number;
  is_garbled: boolean;
  noise_ratio: number;
  issues: string[];
  fields: OcrFieldDiagnostic[];
  extractor?: "deterministic" | "gemini_ai" | "manual";
  document_type?: "invoice" | "credit_memo" | "purchase_order" | "delivery_note" | "service_entry" | "unknown";
  page_count?: number;
  detected_language?: string;
}

export interface ResolutionEvent {
  id: string;
  timestamp: string;
  action: string;
  actor: string;
  note: string;
}

export interface CommentEntry {
  id: string;
  timestamp: string;
  author: string;
  body: string;
}

export interface SlaInfo {
  due_at: string;
  hours_remaining: number;
  status: "on_track" | "at_risk" | "breached" | "closed";
  approval_tier: "Auto-Approve" | "AP Clerk" | "Department Manager" | "CFO Approval";
}

export type PaymentReleaseStatus =
  | "not_ready"
  | "ready_for_release"
  | "authorized_staging"
  | "held"
  | "rejected";

export interface QueueItem {
  id: string;
  source_label: string;
  invoice: Invoice;
  match_result: ThreeWayMatchResult;
  explanation: string;
  action_plan: ActionPlanStep[];
  workflow_state: WorkflowState;
  assigned_owner: string;
  resolution_history: ResolutionEvent[];
  comments?: CommentEntry[];
  ocr_quality?: OcrQualityReport | null;
  risk_assessment?: RiskAssessment | null;
  sla?: SlaInfo | null;
  payment_release_status?: PaymentReleaseStatus;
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
    freight: partial.freight ?? 0.0,
    total: partial.total ?? 0.0,
    po_number: partial.po_number ?? null,
    contract_number: partial.contract_number ?? null,
    department: partial.department ?? "Operations",
    payment_terms: partial.payment_terms ?? null,
    bank_account_hint: partial.bank_account_hint ?? null,
    language: partial.language ?? "en",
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
    department: partial.department ?? "Operations",
    contract_number: partial.contract_number ?? null,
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
    document_type: partial.document_type ?? "goods_receipt",
    line_items: (partial.line_items ?? []).map(createLineItem),
    total_received: partial.total_received ?? 0.0,
    metadata: partial.metadata ?? {},
  };
}

export function createContract(
  partial: Partial<Contract> &
    Pick<Contract, "contract_number" | "vendor_name" | "title" | "start_date" | "end_date" | "max_value">
): Contract {
  return {
    id: partial.id ?? randomUUID(),
    contract_number: partial.contract_number,
    vendor_name: partial.vendor_name,
    title: partial.title,
    start_date: partial.start_date,
    end_date: partial.end_date,
    currency: partial.currency ?? "USD",
    max_value: partial.max_value,
    payment_terms: partial.payment_terms ?? "Net 30",
    department: partial.department ?? "Operations",
    status: partial.status ?? "active",
  };
}

export function createVendorProfile(
  partial: Partial<VendorProfile> & Pick<VendorProfile, "name">
): VendorProfile {
  return {
    id: partial.id ?? randomUUID(),
    name: partial.name,
    tax_id: partial.tax_id ?? "Pending",
    payment_terms: partial.payment_terms ?? "Net 30",
    department: partial.department ?? "Operations",
    preferred_currency: partial.preferred_currency ?? "USD",
    verification_status: partial.verification_status ?? "pending",
    bank_account_masked: partial.bank_account_masked ?? "Not on file",
    bank_routing_masked: partial.bank_routing_masked ?? "Not on file",
    bank_last_changed: partial.bank_last_changed ?? new Date().toISOString().slice(0, 10),
    notes: partial.notes ?? "",
    created_at: partial.created_at ?? new Date().toISOString(),
    custom_amount_tolerance_pct: partial.custom_amount_tolerance_pct ?? null,
    require_po: partial.require_po ?? false,
    communications: partial.communications ?? [],
    documents: partial.documents ?? [],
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
    root_cause: partial.root_cause,
  };
}

export function createMatchResult(
  partial: Omit<
    ThreeWayMatchResult,
    | "id"
    | "overall_score"
    | "exceptions"
    | "matched_fields"
    | "differences"
    | "explanation_summary"
    | "requires_human_review"
    | "created_at"
    | "audit_trail"
  > &
    Partial<
      Pick<
        ThreeWayMatchResult,
        | "id"
        | "overall_score"
        | "exceptions"
        | "matched_fields"
        | "differences"
        | "explanation_summary"
        | "requires_human_review"
        | "created_at"
        | "audit_trail"
      >
    >
): ThreeWayMatchResult {
  return {
    id: partial.id ?? randomUUID(),
    invoice_id: partial.invoice_id,
    po_number: partial.po_number ?? null,
    receipt_number: partial.receipt_number ?? null,
    receipt_numbers: partial.receipt_numbers ?? (partial.receipt_number ? [partial.receipt_number] : []),
    contract_number: partial.contract_number ?? null,
    suggested_po_number: partial.suggested_po_number ?? null,
    match_mode: partial.match_mode ?? "3-way",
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
