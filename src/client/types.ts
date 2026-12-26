export type MatchStatus =
  | "perfect_match"
  | "partial_match"
  | "mismatch"
  | "missing_document"
  | "duplicate_suspect"
  | "pending_review"
  | "exception";

export type ExceptionSeverity = "critical" | "high" | "medium" | "low" | "info";

export type WorkflowState =
  | "needs_review"
  | "approved"
  | "on_hold"
  | "rejected"
  | "escalated";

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

export interface VendorScorecard extends VendorProfile {
  invoice_count: number;
  total_spend: number;
  exception_count: number;
  exception_rate: number;
  perfect_match_rate: number;
  avg_match_score: number;
  high_risk_count: number;
}

export interface DuplicateVendorPair {
  vendor_a_id: string;
  vendor_a_name: string;
  vendor_b_id: string;
  vendor_b_name: string;
  similarity: number;
  reason: string;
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
  score: number;
  level: "low" | "moderate" | "elevated" | "critical";
  finding_summary: string;
  signals: RiskSignal[];
}

export interface MatchException {
  id: string;
  category: string;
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

export interface ActionPlanStep {
  priority: number;
  severity: string;
  title: string;
  action: string;
  auto_resolvable: boolean;
  evidence: string[];
  category: string;
}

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

export interface QueueSummary {
  total_invoices: number;
  total_value: number;
  open_exceptions: number;
  critical_count: number;
  high_risk_count: number;
  low_ocr_count: number;
  ready_count: number;
  approved_count: number;
  on_hold_count: number;
  rejected_count: number;
  escalated_count: number;
  value_at_risk: number;
  approved_value: number;
}

export interface ToleranceConfig {
  amount_tolerance_pct: number;
  amount_tolerance_abs: number;
  qty_tolerance: number;
  ocr_confidence_threshold: number;
  tax_tolerance_pct?: number;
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

export interface WorkspaceSnapshot {
  items: QueueItem[];
  summary: QueueSummary;
  tolerances: ToleranceConfig;
  approval_policy: ApprovalPolicy;
  pos: PurchaseOrder[];
  receipts: GoodsReceipt[];
  contracts: Contract[];
  vendors: VendorScorecard[];
  duplicate_vendors: DuplicateVendorPair[];
  ai_configured: boolean;
}

export interface AnalyticsData {
  total_invoices: number;
  total_value: number;
  matched_count: number;
  match_rate_pct: number;
  processing_success_rate_pct?: number;
  exception_invoices: number;
  duplicate_alerts: number;
  high_risk_invoices: number;
  ocr_accuracy_pct: number;
  outstanding_liability: number;
  overdue_count?: number;
  overdue_value?: number;
  upcoming_obligations_30d?: number;
  spend_by_vendor: Array<{ vendor: string; spend: number; invoices: number; exceptions: number }>;
  spend_by_department: Array<{ department: string; spend: number; invoices: number }>;
  exceptions_by_category: Array<{ category: string; count: number }>;
  monthly_trend: Array<{ month: string; value: number; invoices: number; exceptions: number }>;
  summary: QueueSummary;
}

export interface FlaggedRiskRecord {
  queue_id: string;
  invoice_number: string;
  vendor_name: string;
  currency: string;
  total: number;
  workflow_state: WorkflowState;
  risk: RiskAssessment;
}

export interface RiskListResponse {
  flagged: FlaggedRiskRecord[];
  total_flagged: number;
}

export interface CopilotCitation {
  id: string;
  invoice_number: string;
  vendor_name: string;
}

export interface CopilotQueryResponse {
  answer: string;
  cited_invoices: CopilotCitation[];
  timestamp: string;
  mode?: "gemini_ai" | "deterministic_query";
}

export interface ExceptionAnalytics {
  open_exception_invoices: number;
  total_exceptions: number;
  sla_breached: number;
  sla_at_risk: number;
  by_category: Array<{ category: string; count: number }>;
  by_root_cause: Array<{ root_cause: string; count: number }>;
  by_owner: Array<{ owner: string; count: number; critical: number }>;
  recurring_vendors: Array<{
    vendor: string;
    invoice_count: number;
    exception_count: number;
    invoices: string[];
  }>;
}

export interface AuditTrailEntry {
  id: string;
  timestamp: string;
  invoice_id: string;
  invoice_number: string;
  vendor_name: string;
  action: string;
  actor: string;
  note: string;
  source: "workflow" | "comment";
}

export interface SystemHealthData {
  status: string;
  version: string;
  node_version: string;
  uptime_seconds: number;
  memory_rss_mb: number;
  ai_configured: boolean;
  auth_enforced?: boolean;
  persistence_exists: boolean;
  persistence_bytes: number;
  upload_files: number;
  upload_bytes: number;
  integrations_total?: number;
  ai_decisions_count?: number;
  records: {
    invoices: number;
    vendors: number;
    pos: number;
    receipts: number;
    contracts: number;
  };
  tolerances: ToleranceConfig;
  approval_policy: ApprovalPolicy;
}

export interface RbacPermissionItem {
  key: string;
  group: string;
  label: string;
}

export interface RbacRoleDefinition {
  role: string;
  label: string;
  description: string;
  approval_ceiling_label: string;
  permissions: string[];
}

export interface RbacSodRule {
  id: string;
  title: string;
  description: string;
  conflicting_permissions: [string, string];
  severity: "critical" | "high";
}

export interface RbacMatrixResponse {
  auth_enforced: boolean;
  notice: string;
  permissions: RbacPermissionItem[];
  roles: RbacRoleDefinition[];
  sod_rules: RbacSodRule[];
  sod_evaluation: Array<{
    role: string;
    conflicts: Array<{
      rule_id: string;
      title: string;
      severity: "critical" | "high";
      reason: string;
    }>;
  }>;
}

export interface IntegrationAdapterDTO {
  id: string;
  name: string;
  category: "erp" | "storage" | "email" | "esign" | "payments" | "tax";
  description: string;
  capabilities: string[];
  required_env_vars: string[];
  sync_direction: "inbound" | "outbound" | "bidirectional";
  endpoint_url: string;
  company_code: string;
  enabled: boolean;
  status: "not_configured" | "configured_unverified" | "error";
  last_checked_at: string | null;
  last_message: string;
  env_present: string[];
  env_missing: string[];
}

export interface AiDecisionLogEntry {
  id: string;
  timestamp: string;
  kind: "copilot_query" | "resolution_draft" | "ocr_extraction";
  mode: "deterministic_query" | "gemini_ai" | "deterministic_ocr";
  prompt_version: string;
  duration_ms: number;
  subject: string;
  cited_count: number;
  requires_human_verification: boolean;
  summary: string;
}

export interface AiDecisionsResponse {
  prompt_versions: Record<string, string>;
  total: number;
  entries: AiDecisionLogEntry[];
}


