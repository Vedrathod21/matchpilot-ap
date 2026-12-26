import type {
  AiDecisionsResponse,
  AnalyticsData,
  ApprovalPolicy,
  AuditTrailEntry,
  CommentEntry,
  Contract,
  CopilotQueryResponse,
  DuplicateVendorPair,
  ExceptionAnalytics,
  GoodsReceipt,
  IntegrationAdapterDTO,
  LineItem,
  PurchaseOrder,
  QueueItem,
  QueueSummary,
  RbacMatrixResponse,
  RiskListResponse,
  SystemHealthData,
  ToleranceConfig,
  VendorCommunication,
  VendorDocument,
  VendorProfile,
  VendorScorecard,
  WorkspaceSnapshot,
} from "./types";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === "string" ? data.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export function fetchWorkspace(): Promise<WorkspaceSnapshot> {
  return requestJson<WorkspaceSnapshot>("/api/queue");
}

export function fetchAnalytics(): Promise<AnalyticsData> {
  return requestJson<AnalyticsData>("/api/analytics");
}

export function fetchRisks(): Promise<RiskListResponse> {
  return requestJson<RiskListResponse>("/api/risks");
}

export function fetchVendors(): Promise<{
  vendors: VendorScorecard[];
  duplicates: DuplicateVendorPair[];
}> {
  return requestJson("/api/vendors");
}

export function createVendor(payload: {
  name: string;
  tax_id?: string;
  payment_terms?: string;
  department?: string;
  preferred_currency?: string;
  verification_status?: "verified" | "pending" | "flagged";
  bank_account?: string;
  bank_routing?: string;
  notes?: string;
}): Promise<{
  vendor: VendorProfile;
  vendors: VendorScorecard[];
  duplicates: DuplicateVendorPair[];
}> {
  return requestJson("/api/vendors", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateVendor(
  id: string,
  payload: Partial<
    Pick<
      VendorProfile,
      "verification_status" | "payment_terms" | "notes" | "custom_amount_tolerance_pct" | "require_po"
    >
  > & { bank_account?: string }
): Promise<{ vendor: VendorProfile }> {
  return requestJson(`/api/vendors/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function addVendorCommunication(
  vendorId: string,
  payload: { channel: VendorCommunication["channel"]; summary: string; author?: string }
): Promise<{ entry: VendorCommunication; vendor: VendorProfile }> {
  return requestJson(`/api/vendors/${encodeURIComponent(vendorId)}/communications`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function addVendorDocument(
  vendorId: string,
  payload: { doc_type: VendorDocument["doc_type"]; reference: string; status: VendorDocument["status"] }
): Promise<{ document: VendorDocument; vendor: VendorProfile }> {
  return requestJson(`/api/vendors/${encodeURIComponent(vendorId)}/documents`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteVendorDocument(
  vendorId: string,
  docId: string
): Promise<{ deleted: boolean; vendor: VendorProfile }> {
  return requestJson(
    `/api/vendors/${encodeURIComponent(vendorId)}/documents/${encodeURIComponent(docId)}`,
    { method: "DELETE" }
  );
}

export function deleteVendor(id: string): Promise<{ deleted: boolean }> {
  return requestJson(`/api/vendors/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function bulkApproveQueue(
  ids: string[],
  note?: string
): Promise<{
  approved_ids: string[];
  skipped: Array<{ id: string; invoice_number: string; reason: string }>;
  summary: QueueSummary;
}> {
  return requestJson("/api/queue/bulk-approve", {
    method: "POST",
    body: JSON.stringify({ ids, note }),
  });
}

export function setPaymentRelease(
  id: string,
  action: "authorize" | "hold",
  note?: string
): Promise<{ item: QueueItem }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}/payment-release`, {
    method: "POST",
    body: JSON.stringify({ action, note }),
  });
}

export function fetchAuditTrail(): Promise<{ entries: AuditTrailEntry[]; total: number }> {
  return requestJson("/api/audit-trail");
}

export function fetchSystemHealth(): Promise<SystemHealthData> {
  return requestJson("/api/system/health");
}

export function createContract(payload: {
  contract_number: string;
  vendor_name: string;
  title: string;
  start_date: string;
  end_date: string;
  currency: string;
  max_value: number;
  payment_terms?: string;
  department?: string;
  status?: "active" | "expired" | "pending";
}): Promise<{ contract: Contract; summary: QueueSummary }> {
  return requestJson("/api/contracts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteContract(
  contractNumber: string
): Promise<{ deleted: boolean; summary: QueueSummary }> {
  return requestJson(`/api/contracts/${encodeURIComponent(contractNumber)}`, {
    method: "DELETE",
  });
}

export function updateQueueItemFields(
  id: string,
  payload: {
    invoice_number?: string;
    vendor_name?: string;
    invoice_date?: string;
    currency?: string;
    po_number?: string | null;
    contract_number?: string | null;
    department?: string;
    total?: number;
    subtotal?: number;
    tax?: number;
    ocr_confidence?: number;
    mark_verified?: boolean;
    note?: string;
  }
): Promise<{ item: QueueItem; summary: QueueSummary }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function addQueueComment(
  id: string,
  payload: { body: string; author?: string }
): Promise<{ comment: CommentEntry; item: QueueItem }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}/comments`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function assignQueueOwner(
  id: string,
  owner: string
): Promise<{ item: QueueItem }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}/assign`, {
    method: "POST",
    body: JSON.stringify({ owner }),
  });
}

export function suggestResolution(
  id: string
): Promise<{ suggestion: string; generated_at: string }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}/suggest-resolution`, {
    method: "POST",
  });
}

export function fetchExceptionAnalytics(): Promise<ExceptionAnalytics> {
  return requestJson<ExceptionAnalytics>("/api/exceptions/analytics");
}

export function runQueueAction(
  id: string,
  payload: {
    action: "approve" | "hold" | "reject" | "escalate" | "reopen";
    note?: string;
    owner?: string;
    override?: boolean;
  }
): Promise<{ item: QueueItem; summary: QueueSummary }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}/action`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteQueueItem(id: string): Promise<{ deleted: boolean; summary: QueueSummary }> {
  return requestJson(`/api/queue/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function submitTextInvoice(payload: {
  text: string;
  source_file?: string;
  use_ai?: boolean;
}): Promise<{ item: QueueItem; summary: QueueSummary }> {
  return requestJson("/api/process-text", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function submitManualInvoice(payload: {
  invoice_number: string;
  vendor_name: string;
  invoice_date: string;
  currency: string;
  po_number: string | null;
  contract_number?: string | null;
  department?: string;
  bank_account_hint?: string | null;
  subtotal: number;
  tax: number;
  total: number;
  line_items: Array<Pick<LineItem, "line_number" | "description" | "quantity" | "unit_price" | "amount">>;
}): Promise<{ item: QueueItem; summary: QueueSummary }> {
  return requestJson("/api/process-invoice", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function uploadDocument(payload: {
  filename: string;
  mime_type?: string;
  data_base64: string;
  use_ai?: boolean;
}): Promise<{
  item: QueueItem;
  extractor?: string;
  extracted_length: number;
  scanned_pdf: boolean;
  summary: QueueSummary;
}> {
  return requestJson("/api/upload-document", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createPo(payload: {
  po_number: string;
  vendor_name: string;
  order_date: string;
  currency: string;
  total: number;
  department?: string;
  contract_number?: string | null;
  line_items: Array<Pick<LineItem, "line_number" | "description" | "quantity" | "unit_price" | "amount">>;
}): Promise<{ po: PurchaseOrder; summary: QueueSummary }> {
  return requestJson("/api/pos", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deletePo(poNumber: string): Promise<{ deleted: boolean; summary: QueueSummary }> {
  return requestJson(`/api/pos/${encodeURIComponent(poNumber)}`, {
    method: "DELETE",
  });
}

export function createReceipt(payload: {
  receipt_number: string;
  po_number: string;
  receipt_date: string;
  vendor_name: string;
  document_type?: "goods_receipt" | "delivery_note" | "service_entry";
  total_received: number;
  line_items: Array<Pick<LineItem, "line_number" | "description" | "quantity" | "unit_price" | "amount">>;
}): Promise<{ receipt: GoodsReceipt; summary: QueueSummary }> {
  return requestJson("/api/receipts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteReceipt(
  receiptNumber: string
): Promise<{ deleted: boolean; summary: QueueSummary }> {
  return requestJson(`/api/receipts/${encodeURIComponent(receiptNumber)}`, {
    method: "DELETE",
  });
}

export function saveTolerances(
  config: Partial<ToleranceConfig>
): Promise<{ tolerances: ToleranceConfig; summary: QueueSummary; items: QueueItem[] }> {
  return requestJson("/api/tolerances", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export function saveApprovalPolicy(
  policy: Partial<ApprovalPolicy>
): Promise<{ approval_policy: ApprovalPolicy; summary: QueueSummary; items: QueueItem[] }> {
  return requestJson("/api/policy", {
    method: "PUT",
    body: JSON.stringify(policy),
  });
}

export function askCopilot(question: string): Promise<CopilotQueryResponse> {
  return requestJson("/api/copilot/query", {
    method: "POST",
    body: JSON.stringify({ question }),
  });
}

export function resetDemoWorkspace(): Promise<WorkspaceSnapshot> {
  return requestJson<WorkspaceSnapshot>("/api/reset-demo", {
    method: "POST",
  });
}

export function fetchRbacMatrix(): Promise<RbacMatrixResponse> {
  return requestJson<RbacMatrixResponse>("/api/rbac/matrix");
}

export function fetchIntegrations(): Promise<{ integrations: IntegrationAdapterDTO[]; total: number }> {
  return requestJson("/api/integrations");
}

export function updateIntegration(
  id: string,
  payload: {
    endpoint_url?: string;
    company_code?: string;
    sync_direction?: "inbound" | "outbound" | "bidirectional";
    enabled?: boolean;
  }
): Promise<{ integration: IntegrationAdapterDTO }> {
  return requestJson(`/api/integrations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function testIntegration(
  id: string
): Promise<{ verified: boolean; integration: IntegrationAdapterDTO }> {
  return requestJson(`/api/integrations/${encodeURIComponent(id)}/test`, {
    method: "POST",
  });
}

export function fetchAiDecisions(): Promise<AiDecisionsResponse> {
  return requestJson<AiDecisionsResponse>("/api/ai/decisions");
}

