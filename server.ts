import express, { type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { extractText, getDocumentProxy } from "unpdf";
import {
  buildDemoData,
  buildDemoSummary,
  runDemoScenarios,
} from "./demo.js";
import {
  DEFAULT_APPROVAL_POLICY,
  DEFAULT_TOLERANCES,
  ExceptionCategory,
  ExceptionSeverity,
  MatchPilotAP,
  MatchStatus,
  PERMISSION_CATALOG,
  PROMPT_VERSIONS,
  ROLE_DEFINITIONS,
  SOD_RULES,
  WorkflowState,
  appendAiDecision,
  assessInvoiceRisk,
  checkEnvPresence,
  computeVendorScorecards,
  createContract,
  createDefaultIntegrations,
  createGoodsReceipt,
  createInvoice,
  createLineItem,
  createPurchaseOrder,
  createVendorProfile,
  detectDuplicateVendors,
  evaluateMatrixSoD,
  inferDueDate,
  maskSensitiveAccount,
  runSafeCopilotQuery,
  validateAdapterEndpoint,
  type AiDecisionLogEntry,
  type ApprovalPolicy,
  type CommentEntry,
  type Contract,
  type GoodsReceipt,
  type IntegrationAdapter,
  type Invoice,
  type LineItem,
  type OcrQualityReport,
  type PaymentReleaseStatus,
  type PurchaseOrder,
  type QueueItem,
  type ResolutionEvent,
  type ToleranceConfig,
  type VendorCommunication,
  type VendorDocument,
  type VendorProfile,
} from "./src/matchpilot/index.js";
import {
  askFinanceCopilot,
  extractInvoiceWithAI,
  isAiConfigured,
  suggestExceptionResolution,
} from "./src/matchpilot/geminiService.js";

const PORT = Number(process.env.PORT ?? 3000);
const HOST = "0.0.0.0";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const isProduction = process.env.NODE_ENV === "production";
const isVercel = Boolean(process.env.VERCEL);
const currentDir = dirname(fileURLToPath(import.meta.url));
const projectRoot = existsSync(join(currentDir, "package.json"))
  ? currentDir
  : resolve(currentDir, "..");
const dataDir = isVercel
  ? resolve(tmpdir(), "matchpilot-data")
  : resolve(projectRoot, "data");
const uploadsDir = resolve(dataDir, "uploads");
const stateFilePath = resolve(dataDir, "matchpilot_state.json");

const MIME_TO_EXT: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "image/tiff": ".tiff",
};

function isPathInside(baseDir: string, targetPath: string): boolean {
  const normalizedBase = resolve(baseDir);
  const normalizedTarget = resolve(targetPath);
  return normalizedTarget.startsWith(normalizedBase + sep);
}

function saveUploadedAsset(buffer: Buffer, mimeType: string): { stored_file: string; stored_mime: string } | null {
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) return null;
  try {
    if (!existsSync(uploadsDir)) {
      mkdirSync(uploadsDir, { recursive: true });
    }
    const storedFile = `${randomUUID()}${ext}`;
    const fullPath = resolve(uploadsDir, storedFile);
    if (!isPathInside(uploadsDir, fullPath)) return null;
    writeFileSync(fullPath, buffer);
    return { stored_file: storedFile, stored_mime: mimeType };
  } catch {
    return null;
  }
}

interface PersistedState {
  version: number;
  tolerances: ToleranceConfig;
  approval_policy: ApprovalPolicy;
  pos: PurchaseOrder[];
  receipts: GoodsReceipt[];
  contracts: Contract[];
  vendors: VendorProfile[];
  queue: QueueItem[];
  integrations?: IntegrationAdapter[];
  ai_decisions?: AiDecisionLogEntry[];
}

let copilot = new MatchPilotAP();
let queue: QueueItem[] = [];
let integrations: IntegrationAdapter[] = createDefaultIntegrations();
let aiDecisions: AiDecisionLogEntry[] = [];

function defaultOwnerForItem(item: {
  match_result: { exceptions: Array<{ category: ExceptionCategory; severity: ExceptionSeverity }> };
}): string {
  const excs = item.match_result.exceptions;
  if (excs.some((e) => e.category === ExceptionCategory.DUPLICATE_INVOICE)) {
    return "AP Manager";
  }
  if (excs.some((e) => e.category === ExceptionCategory.VENDOR_MISMATCH)) {
    return "Vendor Compliance";
  }
  if (
    excs.some(
      (e) =>
        e.category === ExceptionCategory.MISSING_RECEIPT ||
        e.category === ExceptionCategory.QUANTITY_MISMATCH
    )
  ) {
    return "Receiving Team";
  }
  if (
    excs.some(
      (e) =>
        e.category === ExceptionCategory.AMOUNT_MISMATCH ||
        e.category === ExceptionCategory.MISSING_PO
    )
  ) {
    return "Procurement";
  }
  if (excs.some((e) => e.category === ExceptionCategory.OCR_LOW_CONFIDENCE)) {
    return "AP Clerk";
  }
  return "Auto-Approve Ready";
}

function buildGarbledRawSample(): string {
  return [
    "lNV0lCE  ##  [illegible]",
    "Fr0m:  AC^^E  lNDUSTRlAL  ??  C0RP",
    "D@te:  12 / ?? / 2O24",
    "P.O.  No:  [unreadable scan region]",
    "QTY  DESCRlPTl0N              PRlCE     AM0UNT",
    "1O   Val^e DN~50  %%%         1O0.??    ???",
    "T0TAL  AM0UNT  DUE:  $l,5OO.??",
    "--- heavy scan skew / low DPI (112 dpi) ---",
  ].join("\n");
}

function seedVendorsAndContracts(): void {
  const vendors: VendorProfile[] = [
    createVendorProfile({
      name: "Acme Industrial Supplies",
      tax_id: "US-47-8821041",
      payment_terms: "Net 30",
      department: "Manufacturing",
      preferred_currency: "USD",
      verification_status: "verified",
      bank_account_masked: "•••• 4821",
      bank_routing_masked: "•••• 0210",
      bank_last_changed: "2024-03-14",
      notes: "Primary industrial valves & gaskets supplier.",
    }),
    createVendorProfile({
      name: "NovaTech Electronics",
      tax_id: "US-91-3349102",
      payment_terms: "Net 45",
      department: "Engineering",
      preferred_currency: "USD",
      verification_status: "verified",
      bank_account_masked: "•••• 9044",
      bank_routing_masked: "•••• 0719",
      bank_last_changed: "2024-06-22",
      notes: "Approved PCB assembly contract manufacturer.",
    }),
    createVendorProfile({
      name: "Shadow Supplier Corp",
      tax_id: "Pending",
      payment_terms: "Due on Receipt",
      department: "Unassigned",
      preferred_currency: "USD",
      verification_status: "flagged",
      bank_account_masked: "•••• 7732",
      bank_routing_masked: "•••• 9912",
      bank_last_changed: "2024-11-24",
      notes: "Flagged after vendor mismatch on PO-2024-1001. Pending compliance verification.",
    }),
  ];
  for (const v of vendors) copilot.registerVendor(v);

  const contracts: Contract[] = [
    createContract({
      contract_number: "MSA-2024-ACME",
      vendor_name: "Acme Industrial Supplies",
      title: "Annual Industrial Components Agreement",
      start_date: "2024-01-01",
      end_date: "2026-12-31",
      currency: "USD",
      max_value: 25000,
      payment_terms: "Net 30",
      department: "Manufacturing",
      status: "active",
    }),
    createContract({
      contract_number: "MSA-2024-NOVA",
      vendor_name: "NovaTech Electronics",
      title: "PCB Assembly Supply Contract",
      start_date: "2024-01-01",
      end_date: "2026-12-31",
      currency: "USD",
      max_value: 60000,
      payment_terms: "Net 45",
      department: "Engineering",
      status: "active",
    }),
  ];
  for (const c of contracts) copilot.registerContract(c);
}

function enrichQueueItem(
  item: QueueItem,
  priorInvoices: Invoice[]
): QueueItem {
  const po = copilot.getPo(item.invoice.po_number);
  const risk = assessInvoiceRisk({
    invoice: item.invoice,
    matchResult: item.match_result,
    po,
    priorInvoices,
    vendors: copilot.listVendors(),
    approvalPolicy: copilot.getApprovalPolicy(),
  });
  const sla = copilot.computeSla(item.invoice, item.match_result, item.workflow_state);
  return {
    ...item,
    comments: item.comments ?? [],
    risk_assessment: risk,
    sla,
  };
}

function createSeededState(): void {
  copilot = new MatchPilotAP();
  copilot.updateTolerances(DEFAULT_TOLERANCES);
  copilot.updateApprovalPolicy(DEFAULT_APPROVAL_POLICY);
  buildDemoData(copilot);
  seedVendorsAndContracts();

  const scenarios = runDemoScenarios(copilot);
  const seen: Invoice[] = [];

  queue = scenarios.map((sc) => {
    const inv = sc.result.invoice;
    // Tag realistic department from vendor master
    if (inv.vendor_name.includes("Acme")) {
      inv.department = "Manufacturing";
      inv.contract_number = "MSA-2024-ACME";
    } else if (inv.vendor_name.includes("NovaTech")) {
      inv.department = "Engineering";
      inv.contract_number = "MSA-2024-NOVA";
    } else if (inv.vendor_name.includes("Shadow")) {
      inv.department = "Unassigned";
    } else {
      inv.department = "Operations";
    }

    const mr = copilot.rematchInvoice(inv, seen);
    let ocrQuality: OcrQualityReport | null = null;
    if (inv.invoice_number === "INV-LOWCONF") {
      inv.raw_text = buildGarbledRawSample();
      inv.source_file = "scanned_fax_dec01.pdf";
      ocrQuality = {
        overall_score: inv.ocr_confidence,
        is_garbled: true,
        noise_ratio: 0.082,
        extractor: "deterministic",
        issues: [
          "High symbol/noise density (8.2%) indicates garbled OCR scan output.",
          "Suspected OCR character substitution in: lNV0lCE, $l,5OO, 1O0.??.",
          "Illegible character sequences detected in extracted text.",
          "Total amount missing or illegible; manual verification required.",
        ],
        fields: [
          {
            field: "invoice_number",
            label: "Invoice Number",
            value: inv.invoice_number,
            confidence: 0.35,
            issue: "Scan artifact around invoice number; verify against PDF header",
          },
          {
            field: "vendor_name",
            label: "Vendor Name",
            value: inv.vendor_name,
            confidence: 0.25,
            issue: "Vendor text garbled (read as 'AC^^E lNDUSTRlAL ??')",
          },
          {
            field: "invoice_date",
            label: "Invoice Date",
            value: inv.invoice_date,
            confidence: 0.4,
            issue: "Day digits unreadable; defaulted from receipt timestamp",
          },
          {
            field: "po_number",
            label: "PO Reference",
            value: "Missing",
            confidence: 0.2,
            issue: "PO region illegible on scanned fax",
          },
          {
            field: "total",
            label: "Total Amount",
            value: "USD 0.00",
            confidence: 0.15,
            issue: "Total amount illegible ('$l,5OO.??')",
          },
        ],
      };
    } else if (inv.metadata.ocr_quality) {
      ocrQuality = inv.metadata.ocr_quality as OcrQualityReport;
    }

    const baseItem: QueueItem = {
      id: inv.id,
      source_label: sc.name,
      invoice: inv,
      match_result: mr,
      explanation: copilot.explain(mr),
      action_plan: copilot.actionPlan(mr),
      workflow_state: WorkflowState.NEEDS_REVIEW,
      assigned_owner: defaultOwnerForItem({ match_result: mr }),
      comments: [],
      resolution_history: [
        {
          id: randomUUID(),
          timestamp: mr.created_at,
          action: "Ingested",
          actor: "MATCHPILOT AP",
          note:
            mr.status === MatchStatus.PERFECT_MATCH
              ? `${mr.match_mode?.toUpperCase() ?? "3-WAY"} match cleared with no material exceptions.`
              : `Flagged ${mr.exceptions.length} exception(s) for review.`,
        },
      ],
      ocr_quality: ocrQuality,
    };

    const enriched = enrichQueueItem(baseItem, seen);
    seen.push(inv);
    return enriched;
  });

  integrations = createDefaultIntegrations();
  aiDecisions = [];
  saveState();
}

function saveState(): void {
  try {
    if (!existsSync(dataDir)) {
      mkdirSync(dataDir, { recursive: true });
    }
    if (!isPathInside(dataDir, stateFilePath)) return;

    const payload: PersistedState = {
      version: 3,
      tolerances: copilot.getTolerances(),
      approval_policy: copilot.getApprovalPolicy(),
      pos: copilot.listPos(),
      receipts: copilot.listReceipts(),
      contracts: copilot.listContracts(),
      vendors: copilot.listVendors(),
      queue,
      integrations,
      ai_decisions: aiDecisions,
    };
    writeFileSync(stateFilePath, JSON.stringify(payload, null, 2), "utf-8");
  } catch (err) {
    console.warn("Unable to persist state:", err instanceof Error ? err.message : String(err));
  }
}

function loadState(): void {
  try {
    if (!isPathInside(dataDir, stateFilePath) || !existsSync(stateFilePath)) {
      createSeededState();
      return;
    }
    const raw = readFileSync(stateFilePath, "utf-8");
    const parsed = JSON.parse(raw) as Partial<PersistedState>;
    if (!parsed || !Array.isArray(parsed.queue) || !Array.isArray(parsed.pos)) {
      createSeededState();
      return;
    }
    copilot = new MatchPilotAP();
    if (parsed.tolerances) copilot.updateTolerances(parsed.tolerances);
    if (parsed.approval_policy) copilot.updateApprovalPolicy(parsed.approval_policy);
    for (const po of parsed.pos) copilot.registerPo(po);
    for (const rec of parsed.receipts ?? []) copilot.registerReceipt(rec);
    for (const contract of parsed.contracts ?? []) copilot.registerContract(contract);
    if (Array.isArray(parsed.vendors) && parsed.vendors.length > 0) {
      for (const vendor of parsed.vendors) copilot.registerVendor(vendor);
    } else {
      seedVendorsAndContracts();
    }
    queue = parsed.queue;
    integrations =
      Array.isArray(parsed.integrations) && parsed.integrations.length > 0
        ? parsed.integrations
        : createDefaultIntegrations();
    aiDecisions = Array.isArray(parsed.ai_decisions) ? parsed.ai_decisions : [];
    for (const item of queue) copilot.registerInvoiceHistory(item.invoice);
    reevaluateAllQueue();
  } catch {
    createSeededState();
  }
}

function reevaluateAllQueue(): void {
  const seen: Invoice[] = [];
  queue = queue.map((item) => {
    const matchResult = copilot.rematchInvoice(item.invoice, seen);
    const updated: QueueItem = {
      ...item,
      match_result: matchResult,
      explanation: copilot.explain(matchResult),
      action_plan: copilot.actionPlan(matchResult),
      ocr_quality:
        (item.invoice.metadata.ocr_quality as OcrQualityReport | undefined) ??
        item.ocr_quality ??
        null,
      assigned_owner:
        item.workflow_state === WorkflowState.NEEDS_REVIEW
          ? defaultOwnerForItem({ match_result: matchResult })
          : item.assigned_owner,
    };
    const enriched = enrichQueueItem(updated, seen);
    seen.push(item.invoice);
    return enriched;
  });
}

function computeQueueSummary() {
  const openItems = queue.filter((i) => i.workflow_state === WorkflowState.NEEDS_REVIEW);
  const openExceptions = openItems.filter((i) => i.match_result.exceptions.length > 0);
  const criticalItems = openItems.filter((i) =>
    i.match_result.exceptions.some((e) => e.severity === ExceptionSeverity.CRITICAL)
  );
  const highRiskItems = openItems.filter(
    (i) => i.risk_assessment && i.risk_assessment.score >= 50
  );
  const lowOcrItems = openItems.filter(
    (i) =>
      i.invoice.ocr_confidence < copilot.getTolerances().ocr_confidence_threshold ||
      i.ocr_quality?.is_garbled
  );
  const readyItems = openItems.filter(
    (i) => i.match_result.status === MatchStatus.PERFECT_MATCH
  );
  const valueAtRisk = openExceptions.reduce((sum, i) => sum + (Number(i.invoice.total) || 0), 0);
  const approvedValue = queue
    .filter((i) => i.workflow_state === WorkflowState.APPROVED)
    .reduce((sum, i) => sum + (Number(i.invoice.total) || 0), 0);
  const totalValue = queue.reduce((sum, i) => sum + (Number(i.invoice.total) || 0), 0);

  return {
    total_invoices: queue.length,
    total_value: Math.round(totalValue * 100) / 100,
    open_exceptions: openExceptions.length,
    critical_count: criticalItems.length,
    high_risk_count: highRiskItems.length,
    low_ocr_count: lowOcrItems.length,
    ready_count: readyItems.length,
    approved_count: queue.filter((i) => i.workflow_state === WorkflowState.APPROVED).length,
    on_hold_count: queue.filter((i) => i.workflow_state === WorkflowState.ON_HOLD).length,
    rejected_count: queue.filter((i) => i.workflow_state === WorkflowState.REJECTED).length,
    escalated_count: queue.filter((i) => i.workflow_state === WorkflowState.ESCALATED).length,
    value_at_risk: Math.round(valueAtRisk * 100) / 100,
    approved_value: Math.round(approvedValue * 100) / 100,
  };
}

function computeAnalytics() {
  const totalCount = queue.length;
  const totalValue = queue.reduce((s, i) => s + (i.invoice.total || 0), 0);
  const matchedCount = queue.filter((i) => i.match_result.status === MatchStatus.PERFECT_MATCH).length;
  const exceptionCount = queue.filter((i) => i.match_result.exceptions.length > 0).length;
  const duplicateCount = queue.filter((i) =>
    i.match_result.exceptions.some((e) => e.category === ExceptionCategory.DUPLICATE_INVOICE)
  ).length;
  const highRiskCount = queue.filter(
    (i) => i.risk_assessment && i.risk_assessment.score >= 50
  ).length;
  const avgOcrConfidence =
    totalCount > 0
      ? Math.round(
          (queue.reduce((s, i) => s + (i.invoice.ocr_confidence || 0), 0) / totalCount) * 1000
        ) / 10
      : 0;
  const matchRate = totalCount > 0 ? Math.round((matchedCount / totalCount) * 1000) / 10 : 0;

  // Spend by vendor
  const vendorMap = new Map<string, { vendor: string; spend: number; invoices: number; exceptions: number }>();
  for (const item of queue) {
    const key = item.invoice.vendor_name;
    const prev = vendorMap.get(key) ?? { vendor: key, spend: 0, invoices: 0, exceptions: 0 };
    prev.spend += item.invoice.total || 0;
    prev.invoices += 1;
    if (item.match_result.exceptions.length > 0) prev.exceptions += 1;
    vendorMap.set(key, prev);
  }
  const spendByVendor = Array.from(vendorMap.values()).sort((a, b) => b.spend - a.spend);

  // Spend by department
  const deptMap = new Map<string, { department: string; spend: number; invoices: number }>();
  for (const item of queue) {
    const key = item.invoice.department || "Operations";
    const prev = deptMap.get(key) ?? { department: key, spend: 0, invoices: 0 };
    prev.spend += item.invoice.total || 0;
    prev.invoices += 1;
    deptMap.set(key, prev);
  }
  const spendByDepartment = Array.from(deptMap.values()).sort((a, b) => b.spend - a.spend);

  // Exception breakdown by category
  const excMap = new Map<string, number>();
  for (const item of queue) {
    for (const exc of item.match_result.exceptions) {
      excMap.set(exc.category, (excMap.get(exc.category) ?? 0) + 1);
    }
  }
  const exceptionsByCategory = Array.from(excMap.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count);

  // Monthly volume based on invoice_date
  const monthMap = new Map<string, { month: string; value: number; invoices: number; exceptions: number }>();
  for (const item of queue) {
    const month = item.invoice.invoice_date?.slice(0, 7) || "Unknown";
    const prev = monthMap.get(month) ?? { month, value: 0, invoices: 0, exceptions: 0 };
    prev.value += item.invoice.total || 0;
    prev.invoices += 1;
    if (item.match_result.exceptions.length > 0) prev.exceptions += 1;
    monthMap.set(month, prev);
  }
  const monthlyTrend = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

  // Workflow breakdown & obligations (G)
  const todayIso = new Date().toISOString().slice(0, 10);
  const in30DaysIso = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const unpaid = queue.filter(
    (i) => i.workflow_state !== WorkflowState.APPROVED && i.workflow_state !== WorkflowState.REJECTED
  );
  const overdueItems = unpaid.filter((i) => inferDueDate(i) < todayIso);
  const overdueValue = overdueItems.reduce((s, i) => s + (i.invoice.total || 0), 0);
  const upcoming30d = unpaid
    .filter((i) => {
      const due = inferDueDate(i);
      return due >= todayIso && due <= in30DaysIso;
    })
    .reduce((s, i) => s + (i.invoice.total || 0), 0);
  const approvedOrClean = queue.filter(
    (i) =>
      i.workflow_state === WorkflowState.APPROVED ||
      i.match_result.status === MatchStatus.PERFECT_MATCH
  ).length;
  const processingSuccessRate =
    totalCount > 0 ? Math.round((approvedOrClean / totalCount) * 1000) / 10 : 0;

  const outstandingLiability = queue
    .filter((i) => i.workflow_state !== WorkflowState.REJECTED)
    .reduce((s, i) => s + (i.invoice.total || 0), 0);

  return {
    total_invoices: totalCount,
    total_value: Math.round(totalValue * 100) / 100,
    matched_count: matchedCount,
    match_rate_pct: matchRate,
    processing_success_rate_pct: processingSuccessRate,
    exception_invoices: exceptionCount,
    duplicate_alerts: duplicateCount,
    high_risk_invoices: highRiskCount,
    ocr_accuracy_pct: avgOcrConfidence,
    outstanding_liability: Math.round(outstandingLiability * 100) / 100,
    overdue_count: overdueItems.length,
    overdue_value: Math.round(overdueValue * 100) / 100,
    upcoming_obligations_30d: Math.round(upcoming30d * 100) / 100,
    spend_by_vendor: spendByVendor,
    spend_by_department: spendByDepartment,
    exceptions_by_category: exceptionsByCategory,
    monthly_trend: monthlyTrend,
    summary: computeQueueSummary(),
  };
}

function sanitizeLineItems(input: unknown): LineItem[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((row): row is Record<string, unknown> => Boolean(row && typeof row === "object"))
    .slice(0, 100)
    .map((row, idx) => {
      const qty = Number(row.quantity ?? 0);
      const price = Number(row.unit_price ?? 0);
      const rawAmt = row.amount !== undefined ? Number(row.amount) : qty * price;
      return createLineItem({
        line_number: typeof row.line_number === "number" ? row.line_number : idx + 1,
        description: String(row.description ?? "").slice(0, 200),
        quantity: Number.isFinite(qty) && qty >= 0 ? qty : 0,
        unit_price: Number.isFinite(price) && price >= 0 ? price : 0,
        amount: Number.isFinite(rawAmt) && rawAmt >= 0 ? rawAmt : 0,
        uom: String(row.uom ?? "EA").slice(0, 16),
      });
    });
}

function csvEscape(value: string | number | boolean | null | undefined): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function pushProcessedInvoiceToQueue(invoice: Invoice, sourceLabel: string): QueueItem {
  const priorInvoices = queue.map((q) => q.invoice);
  const mr = copilot.rematchInvoice(invoice, priorInvoices);
  const ocrQuality = (invoice.metadata.ocr_quality as OcrQualityReport | undefined) ?? null;

  const baseItem: QueueItem = {
    id: invoice.id,
    source_label: sourceLabel,
    invoice,
    match_result: mr,
    explanation: copilot.explain(mr),
    action_plan: copilot.actionPlan(mr),
    workflow_state: WorkflowState.NEEDS_REVIEW,
    assigned_owner: defaultOwnerForItem({ match_result: mr }),
    comments: [],
    resolution_history: [
      {
        id: randomUUID(),
        timestamp: mr.created_at,
        action: "Ingested",
        actor: "MATCHPILOT AP",
        note:
          mr.status === MatchStatus.PERFECT_MATCH
            ? `${mr.match_mode?.toUpperCase() ?? "3-WAY"} match cleared with no material exceptions.`
            : `Flagged ${mr.exceptions.length} exception(s) for review.`,
      },
    ],
    ocr_quality: ocrQuality,
  };
  const enriched = enrichQueueItem(baseItem, priorInvoices);
  queue.unshift(enriched);
  saveState();
  return enriched;
}

function validateUploadSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "application/pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  if (mimeType === "image/png") {
    return (
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === "image/tiff") {
    const header = buffer.subarray(0, 4).toString("hex");
    return header === "49492a00" || header === "4d4d002a";
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

loadState();

export async function createApp(options?: { attachFrontend?: boolean }) {
  const attachFrontend = options?.attachFrontend ?? true;
  const app = express();
  app.use(express.json({ limit: "15mb" }));

  // ── Core Health & AI Status ────────────────────────────────

  app.get("/api/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      ...copilot.getStatusSummary(),
      ai_configured: isAiConfigured(),
    });
  });

  app.get("/api/ai/status", (_req: Request, res: Response) => {
    res.json({ configured: isAiConfigured() });
  });

  app.get("/api/status", (_req: Request, res: Response) => {
    res.json(copilot.getStatusSummary());
  });

  app.get("/api/demo/summary", (_req: Request, res: Response) => {
    const temp = new MatchPilotAP();
    buildDemoData(temp);
    res.json(buildDemoSummary(runDemoScenarios(temp)));
  });

  app.get("/api/demo/scenarios", (_req: Request, res: Response) => {
    const temp = new MatchPilotAP();
    buildDemoData(temp);
    res.json(runDemoScenarios(temp));
  });

  // ── Workspace Queue ────────────────────────────────────────

  app.get("/api/queue", (_req: Request, res: Response) => {
    const vendors = computeVendorScorecards(copilot.listVendors(), queue);
    res.json({
      items: queue,
      summary: computeQueueSummary(),
      tolerances: copilot.getTolerances(),
      approval_policy: copilot.getApprovalPolicy(),
      pos: copilot.listPos(),
      receipts: copilot.listReceipts(),
      contracts: copilot.listContracts(),
      vendors,
      duplicate_vendors: detectDuplicateVendors(copilot.listVendors()),
      ai_configured: isAiConfigured(),
    });
  });

  app.get("/api/queue/:id", (req: Request, res: Response) => {
    const item = queue.find((q) => q.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    res.json(item);
  });

  app.patch("/api/queue/:id", (req: Request, res: Response) => {
    const idx = queue.findIndex((q) => q.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    const existing = queue[idx];
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid request body" });
      return;
    }

    const updatedInvoice: Invoice = {
      ...existing.invoice,
      invoice_number:
        typeof body.invoice_number === "string" && body.invoice_number.trim()
          ? body.invoice_number.trim().slice(0, 80)
          : existing.invoice.invoice_number,
      vendor_name:
        typeof body.vendor_name === "string" && body.vendor_name.trim()
          ? body.vendor_name.trim().slice(0, 120)
          : existing.invoice.vendor_name,
      invoice_date:
        typeof body.invoice_date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.invoice_date)
          ? body.invoice_date
          : existing.invoice.invoice_date,
      currency:
        typeof body.currency === "string" && ["USD", "EUR", "GBP", "INR"].includes(body.currency)
          ? body.currency
          : existing.invoice.currency,
      po_number:
        body.po_number === null || body.po_number === ""
          ? null
          : typeof body.po_number === "string"
            ? body.po_number.trim().slice(0, 80)
            : existing.invoice.po_number,
      contract_number:
        body.contract_number === null || body.contract_number === ""
          ? null
          : typeof body.contract_number === "string"
            ? body.contract_number.trim().slice(0, 80)
            : existing.invoice.contract_number,
      department:
        typeof body.department === "string" && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : existing.invoice.department,
      total:
        typeof body.total === "number" && Number.isFinite(body.total) && body.total >= 0
          ? Math.round(body.total * 100) / 100
          : existing.invoice.total,
      subtotal:
        typeof body.subtotal === "number" && Number.isFinite(body.subtotal) && body.subtotal >= 0
          ? Math.round(body.subtotal * 100) / 100
          : existing.invoice.subtotal,
      tax:
        typeof body.tax === "number" && Number.isFinite(body.tax) && body.tax >= 0
          ? Math.round(body.tax * 100) / 100
          : existing.invoice.tax,
      ocr_confidence:
        typeof body.ocr_confidence === "number" && Number.isFinite(body.ocr_confidence)
          ? Math.max(0.05, Math.min(1, body.ocr_confidence))
          : existing.invoice.ocr_confidence,
      line_items: Array.isArray(body.line_items)
        ? sanitizeLineItems(body.line_items)
        : existing.invoice.line_items,
    };

    const changedFields: string[] = [];
    if (updatedInvoice.invoice_number !== existing.invoice.invoice_number) changedFields.push("invoice #");
    if (updatedInvoice.vendor_name !== existing.invoice.vendor_name) changedFields.push("vendor");
    if (updatedInvoice.po_number !== existing.invoice.po_number) changedFields.push("PO #");
    if (updatedInvoice.total !== existing.invoice.total) changedFields.push("total");
    if (updatedInvoice.invoice_date !== existing.invoice.invoice_date) changedFields.push("date");

    const updatedOcrQuality: OcrQualityReport | null =
      body.mark_verified === true && existing.ocr_quality
        ? {
            ...existing.ocr_quality,
            is_garbled: false,
            overall_score: 1.0,
            issues: [],
            fields: existing.ocr_quality.fields.map((f) => ({
              ...f,
              confidence: 1.0,
              issue: undefined,
            })),
          }
        : existing.ocr_quality ?? null;

    if (body.mark_verified === true) {
      updatedInvoice.ocr_confidence = 1.0;
    }

    const event: ResolutionEvent = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action: "Fields Verified",
      actor: "AP Reviewer",
      note:
        typeof body.note === "string" && body.note.trim()
          ? body.note.trim().slice(0, 400)
          : changedFields.length > 0
            ? `Corrected ${changedFields.join(", ")} and re-ran matching.`
            : "Re-ran matching against latest PO, receipt, and contract records.",
    };

    queue[idx] = {
      ...existing,
      invoice: updatedInvoice,
      workflow_state: WorkflowState.NEEDS_REVIEW,
      ocr_quality: updatedOcrQuality,
      resolution_history: [event, ...existing.resolution_history],
    };

    reevaluateAllQueue();
    saveState();

    const refreshed = queue.find((q) => q.id === existing.id);
    res.json({ item: refreshed, summary: computeQueueSummary() });
  });

  app.post("/api/queue/:id/comments", (req: Request, res: Response) => {
    const idx = queue.findIndex((q) => q.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    const body = req.body as { body?: unknown; author?: unknown } | null;
    if (!body || typeof body.body !== "string" || body.body.trim().length === 0) {
      res.status(400).json({ error: "Comment text is required." });
      return;
    }
    const comment: CommentEntry = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      author:
        typeof body.author === "string" && body.author.trim()
          ? body.author.trim().slice(0, 60)
          : "AP Reviewer",
      body: body.body.trim().slice(0, 1000),
    };
    const existing = queue[idx];
    queue[idx] = {
      ...existing,
      comments: [comment, ...(existing.comments ?? [])],
    };
    saveState();
    res.status(201).json({ comment, item: queue[idx] });
  });

  app.post("/api/queue/:id/assign", (req: Request, res: Response) => {
    const idx = queue.findIndex((q) => q.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    const body = req.body as { owner?: unknown } | null;
    const owner =
      typeof body?.owner === "string" && body.owner.trim()
        ? body.owner.trim().slice(0, 60)
        : "";
    if (!owner) {
      res.status(400).json({ error: "Owner name is required." });
      return;
    }
    const existing = queue[idx];
    const event: ResolutionEvent = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action: "Owner Reassigned",
      actor: "AP Manager",
      note: `Assigned from '${existing.assigned_owner}' to '${owner}'.`,
    };
    queue[idx] = {
      ...existing,
      assigned_owner: owner,
      resolution_history: [event, ...existing.resolution_history],
    };
    saveState();
    res.json({ item: queue[idx] });
  });

  app.post("/api/queue/:id/suggest-resolution", async (req: Request, res: Response) => {
    const item = queue.find((q) => q.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    try {
      const safePayload = {
        invoice_number: item.invoice.invoice_number,
        vendor_name: item.invoice.vendor_name,
        po_number: item.invoice.po_number,
        contract_number: item.match_result.contract_number,
        currency: item.invoice.currency,
        total: item.invoice.total,
        ocr_confidence: item.invoice.ocr_confidence,
        match_status: item.match_result.status,
        match_score: item.match_result.overall_score,
        suggested_po_number: item.match_result.suggested_po_number,
        risk_assessment: item.risk_assessment,
        exceptions: item.match_result.exceptions,
      };
      const started = Date.now();
      const suggestion = await suggestExceptionResolution({
        invoiceJson: JSON.stringify(safePayload),
      });
      aiDecisions = appendAiDecision(aiDecisions, {
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        kind: "resolution_draft",
        mode: "gemini_ai",
        prompt_version: PROMPT_VERSIONS.resolution_draft,
        duration_ms: Date.now() - started,
        subject: item.invoice.invoice_number,
        cited_count: 1,
        requires_human_verification: true,
        summary: `Drafted read-only resolution guidance for ${item.invoice.invoice_number}`,
      });
      saveState();
      res.json({ suggestion, generated_at: new Date().toISOString() });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "Could not generate resolution suggestion.",
      });
    }
  });

  app.get("/api/exceptions/analytics", (_req: Request, res: Response) => {
    res.json(copilot.exceptionEngine.analyzeExceptions(queue));
  });

  app.get("/api/documents/:id/preview", (req: Request, res: Response) => {
    const item = queue.find((q) => q.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: "Document not found" });
      return;
    }
    const storedFile =
      typeof item.invoice.metadata.stored_file === "string"
        ? item.invoice.metadata.stored_file
        : "";
    const storedMime =
      typeof item.invoice.metadata.stored_mime === "string"
        ? item.invoice.metadata.stored_mime
        : "";
    if (!storedFile || !(storedMime in MIME_TO_EXT)) {
      res.status(404).json({ error: "No original file preview available for this record." });
      return;
    }
    if (!/^[0-9a-f\-]{36}\.[a-z]+$/i.test(storedFile)) {
      res.status(400).json({ error: "Invalid stored file identifier." });
      return;
    }
    const fullPath = resolve(uploadsDir, storedFile);
    if (!isPathInside(uploadsDir, fullPath) || !existsSync(fullPath)) {
      res.status(404).json({ error: "Stored document file no longer exists on disk." });
      return;
    }
    res.setHeader("Content-Type", storedMime);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "inline");
    res.sendFile(fullPath);
  });

  app.post("/api/queue/:id/action", (req: Request, res: Response) => {
    const idx = queue.findIndex((q) => q.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    const body = req.body as {
      action?: unknown;
      note?: unknown;
      owner?: unknown;
      override?: unknown;
    } | null;

    const action = typeof body?.action === "string" ? body.action : "";
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : "";
    const existing = queue[idx];

    const stateMap: Record<string, { state: WorkflowState; label: string; defaultNote: string }> = {
      approve: {
        state: WorkflowState.APPROVED,
        label: "Approved",
        defaultNote: "Approved for payment scheduling (no automated payment executed).",
      },
      hold: {
        state: WorkflowState.ON_HOLD,
        label: "Placed on Hold",
        defaultNote: "Payment held pending goods receipt or vendor clarification.",
      },
      reject: {
        state: WorkflowState.REJECTED,
        label: "Rejected",
        defaultNote: "Invoice rejected and blocked from payment.",
      },
      escalate: {
        state: WorkflowState.ESCALATED,
        label: "Escalated",
        defaultNote: "Escalated to AP Manager / Vendor Compliance for investigation.",
      },
      reopen: {
        state: WorkflowState.NEEDS_REVIEW,
        label: "Reopened",
        defaultNote: "Returned to exception review queue.",
      },
    };

    const config = stateMap[action];
    if (!config) {
      res.status(400).json({ error: "Unsupported workflow action" });
      return;
    }

    const hasCritical =
      existing.match_result.exceptions.some((e) => e.severity === ExceptionSeverity.CRITICAL) ||
      existing.risk_assessment?.level === "critical";

    if (action === "approve" && hasCritical && body?.override !== true) {
      res.status(409).json({
        error:
          "Critical exception or fraud risk blocks approval. Resolve the issue or provide an audit override reason.",
      });
      return;
    }
    if (action === "approve" && hasCritical && body?.override === true && note.length < 5) {
      res.status(400).json({
        error: "Please enter an audit reason (at least 5 characters) to override a critical block.",
      });
      return;
    }

    const event: ResolutionEvent = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action: body?.override === true ? `${config.label} (Override)` : config.label,
      actor: "AP Reviewer",
      note: note || config.defaultNote,
    };

    const updatedItem: QueueItem = {
      ...existing,
      workflow_state: config.state,
      assigned_owner:
        typeof body?.owner === "string" && body.owner.trim()
          ? body.owner.trim().slice(0, 60)
          : existing.assigned_owner,
      resolution_history: [event, ...existing.resolution_history],
    };
    updatedItem.sla = copilot.computeSla(
      updatedItem.invoice,
      updatedItem.match_result,
      updatedItem.workflow_state
    );
    queue[idx] = updatedItem;

    saveState();
    res.json({ item: queue[idx], summary: computeQueueSummary() });
  });

  app.delete("/api/queue/:id", (req: Request, res: Response) => {
    const targetId = String(req.params.id);
    const before = queue.length;
    queue = queue.filter((q) => q.id !== targetId);
    if (queue.length === before) {
      res.status(404).json({ error: "Queue item not found" });
      return;
    }
    copilot.removeInvoiceHistory(targetId);
    reevaluateAllQueue();
    saveState();
    res.json({ deleted: true, summary: computeQueueSummary() });
  });

  // ── Analytics & CSV Export ─────────────────────────────────

  app.get("/api/analytics", (_req: Request, res: Response) => {
    res.json(computeAnalytics());
  });

  app.get("/api/analytics/export.csv", (_req: Request, res: Response) => {
    const header = [
      "Invoice Number",
      "Vendor",
      "Department",
      "PO Number",
      "Contract Number",
      "Currency",
      "Total",
      "Invoice Date",
      "Match Status",
      "Match Score",
      "Risk Score",
      "Risk Level",
      "Exceptions",
      "OCR Confidence",
      "Workflow State",
    ].join(",");

    const rows = queue.map((item) =>
      [
        item.invoice.invoice_number,
        item.invoice.vendor_name,
        item.invoice.department ?? "Operations",
        item.invoice.po_number ?? "",
        item.match_result.contract_number ?? "",
        item.invoice.currency,
        item.invoice.total.toFixed(2),
        item.invoice.invoice_date,
        item.match_result.status,
        item.match_result.overall_score.toFixed(1),
        item.risk_assessment?.score ?? 0,
        item.risk_assessment?.level ?? "low",
        item.match_result.exceptions.length,
        `${Math.round(item.invoice.ocr_confidence * 100)}%`,
        item.workflow_state,
      ]
        .map(csvEscape)
        .join(",")
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="matchpilot_ap_report.csv"');
    res.send([header, ...rows].join("\r\n"));
  });

  // ── Fraud & Risk Intelligence ──────────────────────────────

  app.get("/api/risks", (_req: Request, res: Response) => {
    const flagged = queue
      .filter((i) => (i.risk_assessment?.signals.length ?? 0) > 0)
      .sort((a, b) => (b.risk_assessment?.score ?? 0) - (a.risk_assessment?.score ?? 0))
      .map((i) => ({
        queue_id: i.id,
        invoice_number: i.invoice.invoice_number,
        vendor_name: i.invoice.vendor_name,
        currency: i.invoice.currency,
        total: i.invoice.total,
        workflow_state: i.workflow_state,
        risk: i.risk_assessment,
      }));
    res.json({ flagged, total_flagged: flagged.length });
  });

  app.get("/api/risks/export.csv", (_req: Request, res: Response) => {
    const header = [
      "Invoice Number",
      "Vendor",
      "Currency",
      "Total",
      "Risk Score",
      "Risk Level",
      "Signal Code",
      "Finding Type",
      "Severity",
      "Category",
      "Title",
      "Points",
      "Workflow State",
    ].join(",");

    const rows: string[] = [];
    for (const item of queue) {
      const signals = item.risk_assessment?.signals ?? [];
      for (const sig of signals) {
        rows.push(
          [
            item.invoice.invoice_number,
            item.invoice.vendor_name,
            item.invoice.currency,
            item.invoice.total.toFixed(2),
            item.risk_assessment?.score ?? 0,
            item.risk_assessment?.level ?? "low",
            sig.code,
            sig.finding_type,
            sig.severity,
            sig.category,
            sig.title,
            sig.points,
            item.workflow_state,
          ]
            .map(csvEscape)
            .join(",")
        );
      }
    }

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="matchpilot_risk_report.csv"');
    res.send([header, ...rows].join("\r\n"));
  });

  // ── Vendors ────────────────────────────────────────────────

  app.get("/api/vendors", (_req: Request, res: Response) => {
    res.json({
      vendors: computeVendorScorecards(copilot.listVendors(), queue),
      duplicates: detectDuplicateVendors(copilot.listVendors()),
    });
  });

  app.post("/api/vendors", (req: Request, res: Response) => {
    const body = req.body as Partial<VendorProfile> & { bank_account?: string; bank_routing?: string };
    if (!body || typeof body.name !== "string" || !body.name.trim()) {
      res.status(400).json({ error: "Vendor name is required." });
      return;
    }
    const vendor = createVendorProfile({
      name: body.name.trim().slice(0, 120),
      tax_id: typeof body.tax_id === "string" && body.tax_id.trim() ? body.tax_id.trim().slice(0, 40) : "Pending",
      payment_terms:
        typeof body.payment_terms === "string" && body.payment_terms.trim()
          ? body.payment_terms.trim().slice(0, 40)
          : "Net 30",
      department:
        typeof body.department === "string" && body.department.trim()
          ? body.department.trim().slice(0, 60)
          : "Operations",
      preferred_currency:
        typeof body.preferred_currency === "string" &&
        ["USD", "EUR", "GBP", "INR"].includes(body.preferred_currency)
          ? body.preferred_currency
          : "USD",
      verification_status:
        body.verification_status === "verified" || body.verification_status === "flagged"
          ? body.verification_status
          : "pending",
      bank_account_masked: maskSensitiveAccount(body.bank_account ?? body.bank_account_masked),
      bank_routing_masked: maskSensitiveAccount(body.bank_routing ?? body.bank_routing_masked),
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 400) : "",
    });
    copilot.registerVendor(vendor);
    reevaluateAllQueue();
    saveState();
    res.status(201).json({
      vendor,
      vendors: computeVendorScorecards(copilot.listVendors(), queue),
      duplicates: detectDuplicateVendors(copilot.listVendors()),
    });
  });

  app.patch("/api/vendors/:id", (req: Request, res: Response) => {
    const existing = copilot.getVendor(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const body = req.body as Partial<VendorProfile> & { bank_account?: string };
    const updated: VendorProfile = {
      ...existing,
      verification_status:
        body.verification_status === "verified" ||
        body.verification_status === "pending" ||
        body.verification_status === "flagged"
          ? body.verification_status
          : existing.verification_status,
      payment_terms:
        typeof body.payment_terms === "string" && body.payment_terms.trim()
          ? body.payment_terms.trim().slice(0, 40)
          : existing.payment_terms,
      notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 400) : existing.notes,
      custom_amount_tolerance_pct:
        body.custom_amount_tolerance_pct === null
          ? null
          : typeof body.custom_amount_tolerance_pct === "number" &&
              Number.isFinite(body.custom_amount_tolerance_pct)
            ? Math.max(0, Math.min(0.5, body.custom_amount_tolerance_pct))
            : existing.custom_amount_tolerance_pct ?? null,
      require_po:
        typeof body.require_po === "boolean" ? body.require_po : existing.require_po ?? false,
      bank_account_masked:
        typeof body.bank_account === "string" && body.bank_account.trim()
          ? maskSensitiveAccount(body.bank_account)
          : existing.bank_account_masked,
      bank_last_changed:
        typeof body.bank_account === "string" && body.bank_account.trim()
          ? new Date().toISOString().slice(0, 10)
          : existing.bank_last_changed,
    };
    copilot.registerVendor(updated);
    reevaluateAllQueue();
    saveState();
    res.json({ vendor: updated });
  });

  app.post("/api/vendors/:id/communications", (req: Request, res: Response) => {
    const existing = copilot.getVendor(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const body = req.body as { channel?: unknown; summary?: unknown; author?: unknown } | null;
    const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0, 600) : "";
    if (!summary) {
      res.status(400).json({ error: "Communication summary is required." });
      return;
    }
    const channel: VendorCommunication["channel"] =
      body?.channel === "email" ||
      body?.channel === "phone" ||
      body?.channel === "portal" ||
      body?.channel === "internal"
        ? body.channel
        : "internal";
    const entry: VendorCommunication = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      author:
        typeof body?.author === "string" && body.author.trim()
          ? body.author.trim().slice(0, 60)
          : "AP Team",
      channel,
      summary,
    };
    const updated: VendorProfile = {
      ...existing,
      communications: [entry, ...(existing.communications ?? [])],
    };
    copilot.registerVendor(updated);
    saveState();
    res.status(201).json({ entry, vendor: updated });
  });

  app.post("/api/vendors/:id/documents", (req: Request, res: Response) => {
    const existing = copilot.getVendor(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const body = req.body as { doc_type?: unknown; reference?: unknown; status?: unknown } | null;
    const reference = typeof body?.reference === "string" ? body.reference.trim().slice(0, 120) : "";
    if (!reference) {
      res.status(400).json({ error: "Document reference is required." });
      return;
    }
    const allowedTypes = ["W-9", "COI", "MSA", "NDA", "Bank Letter", "Other"] as const;
    const docType: VendorDocument["doc_type"] = allowedTypes.includes(
      body?.doc_type as (typeof allowedTypes)[number]
    )
      ? (body?.doc_type as VendorDocument["doc_type"])
      : "Other";
    const status: VendorDocument["status"] =
      body?.status === "verified" || body?.status === "expired" ? body.status : "pending";
    const doc: VendorDocument = {
      id: randomUUID(),
      doc_type: docType,
      reference,
      status,
      updated_at: new Date().toISOString().slice(0, 10),
    };
    const updated: VendorProfile = {
      ...existing,
      documents: [doc, ...(existing.documents ?? [])],
    };
    copilot.registerVendor(updated);
    saveState();
    res.status(201).json({ document: doc, vendor: updated });
  });

  app.delete("/api/vendors/:id/documents/:docId", (req: Request, res: Response) => {
    const existing = copilot.getVendor(String(req.params.id));
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const nextDocs = (existing.documents ?? []).filter((d) => d.id !== req.params.docId);
    const updated: VendorProfile = { ...existing, documents: nextDocs };
    copilot.registerVendor(updated);
    saveState();
    res.json({ deleted: true, vendor: updated });
  });

  app.delete("/api/vendors/:id", (req: Request, res: Response) => {
    const deleted = copilot.deleteVendor(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    reevaluateAllQueue();
    saveState();
    res.json({ deleted: true });
  });

  // ── Workflow Bulk Approve & Payment Release Staging (F) ────

  app.post("/api/queue/bulk-approve", (req: Request, res: Response) => {
    const body = req.body as { ids?: unknown; note?: unknown; actor?: unknown } | null;
    if (!Array.isArray(body?.ids) || body.ids.length === 0) {
      res.status(400).json({ error: "Select at least one invoice ID to approve." });
      return;
    }
    const actor =
      typeof body?.actor === "string" && body.actor.trim()
        ? body.actor.trim().slice(0, 60)
        : "AP Manager";
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 300)
        : "Bulk approved via Approval Center after review.";

    const approvedIds: string[] = [];
    const skipped: Array<{ id: string; invoice_number: string; reason: string }> = [];

    for (const rawId of body.ids) {
      const id = String(rawId);
      const idx = queue.findIndex((q) => q.id === id);
      if (idx < 0) continue;
      const item = queue[idx];
      const hasCritical =
        item.match_result.exceptions.some((e) => e.severity === ExceptionSeverity.CRITICAL) ||
        item.risk_assessment?.level === "critical";
      if (hasCritical) {
        skipped.push({
          id: item.id,
          invoice_number: item.invoice.invoice_number,
          reason: "Blocked due to critical exception or risk finding.",
        });
        continue;
      }
      if (item.workflow_state === WorkflowState.APPROVED) {
        skipped.push({
          id: item.id,
          invoice_number: item.invoice.invoice_number,
          reason: "Already approved.",
        });
        continue;
      }
      const event: ResolutionEvent = {
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        action: "Bulk Approved",
        actor,
        note,
      };
      queue[idx] = {
        ...item,
        workflow_state: WorkflowState.APPROVED,
        payment_release_status: "ready_for_release",
        resolution_history: [event, ...item.resolution_history],
      };
      approvedIds.push(item.id);
    }

    reevaluateAllQueue();
    saveState();
    res.json({
      approved_ids: approvedIds,
      skipped,
      summary: computeQueueSummary(),
    });
  });

  app.post("/api/queue/:id/payment-release", (req: Request, res: Response) => {
    const idx = queue.findIndex((q) => q.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Invoice queue item not found" });
      return;
    }
    const body = req.body as { action?: unknown; note?: unknown } | null;
    const action = body?.action;
    if (action !== "authorize" && action !== "hold") {
      res.status(400).json({ error: "Action must be 'authorize' or 'hold'." });
      return;
    }
    const item = queue[idx];
    if (action === "authorize" && item.workflow_state !== WorkflowState.APPROVED) {
      res.status(400).json({
        error: "Invoice must be approved before authorizing payment release staging.",
      });
      return;
    }
    const nextStatus: PaymentReleaseStatus =
      action === "authorize" ? "authorized_staging" : "held";
    const note =
      typeof body?.note === "string" && body.note.trim()
        ? body.note.trim().slice(0, 300)
        : action === "authorize"
          ? "Staged for payment batch release (no external bank transfer executed)."
          : "Payment release placed on hold pending review.";
    const event: ResolutionEvent = {
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action: action === "authorize" ? "Payment Release Staged" : "Payment Hold Placed",
      actor: "Treasury / AP Controller",
      note,
    };
    queue[idx] = {
      ...item,
      payment_release_status: nextStatus,
      resolution_history: [event, ...item.resolution_history],
    };
    saveState();
    res.json({ item: queue[idx] });
  });

  // ── Global Audit Trail & System Health (I) ─────────────────

  app.get("/api/audit-trail", (_req: Request, res: Response) => {
    const entries: Array<{
      id: string;
      timestamp: string;
      invoice_id: string;
      invoice_number: string;
      vendor_name: string;
      action: string;
      actor: string;
      note: string;
      source: "workflow" | "comment";
    }> = [];

    for (const item of queue) {
      for (const ev of item.resolution_history) {
        entries.push({
          id: ev.id,
          timestamp: ev.timestamp,
          invoice_id: item.id,
          invoice_number: item.invoice.invoice_number,
          vendor_name: item.invoice.vendor_name,
          action: ev.action,
          actor: ev.actor,
          note: ev.note,
          source: "workflow",
        });
      }
      for (const c of item.comments ?? []) {
        entries.push({
          id: c.id,
          timestamp: c.timestamp,
          invoice_id: item.id,
          invoice_number: item.invoice.invoice_number,
          vendor_name: item.invoice.vendor_name,
          action: "Comment Posted",
          actor: c.author,
          note: c.body,
          source: "comment",
        });
      }
    }

    entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    res.json({ entries, total: entries.length });
  });

  app.get("/api/audit-trail/export.csv", (_req: Request, res: Response) => {
    const header = ["Timestamp", "Invoice Number", "Vendor", "Source", "Action", "Actor", "Detail"].join(",");
    const rows: string[] = [];
    for (const item of queue) {
      for (const ev of item.resolution_history) {
        rows.push(
          [ev.timestamp, item.invoice.invoice_number, item.invoice.vendor_name, "workflow", ev.action, ev.actor, ev.note]
            .map(csvEscape)
            .join(",")
        );
      }
      for (const c of item.comments ?? []) {
        rows.push(
          [c.timestamp, item.invoice.invoice_number, item.invoice.vendor_name, "comment", "Comment Posted", c.author, c.body]
            .map(csvEscape)
            .join(",")
        );
      }
    }
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="matchpilot_audit_trail.csv"');
    res.send([header, ...rows].join("\r\n"));
  });

  app.get("/api/invoices/export.csv", (_req: Request, res: Response) => {
    const header = [
      "Invoice Number",
      "Vendor",
      "Department",
      "Invoice Date",
      "Due Date (Inferred)",
      "PO Number",
      "Contract Number",
      "Currency",
      "Subtotal",
      "Tax",
      "Freight",
      "Total",
      "OCR Confidence",
      "Match Status",
      "Match Score",
      "Workflow State",
      "Payment Release Status",
      "Assigned Owner",
      "Risk Level",
      "Risk Score",
    ].join(",");
    const rows = queue.map((item) =>
      [
        item.invoice.invoice_number,
        item.invoice.vendor_name,
        item.invoice.department ?? "Operations",
        item.invoice.invoice_date,
        inferDueDate(item),
        item.invoice.po_number ?? "",
        item.match_result.contract_number ?? "",
        item.invoice.currency,
        item.invoice.subtotal.toFixed(2),
        item.invoice.tax.toFixed(2),
        (item.invoice.freight ?? 0).toFixed(2),
        item.invoice.total.toFixed(2),
        `${Math.round(item.invoice.ocr_confidence * 100)}%`,
        item.match_result.status,
        item.match_result.overall_score.toFixed(1),
        item.workflow_state,
        item.payment_release_status ?? "not_ready",
        item.assigned_owner ?? "",
        item.risk_assessment?.level ?? "low",
        item.risk_assessment?.score ?? 0,
      ]
        .map(csvEscape)
        .join(",")
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="matchpilot_invoice_register.csv"');
    res.send([header, ...rows].join("\r\n"));
  });

  // ── RBAC Matrix & SoD Governance (v2.3) ────────────────────

  app.get("/api/rbac/matrix", (_req: Request, res: Response) => {
    res.json({
      auth_enforced: false,
      notice:
        "Workspace RBAC & Segregation-of-Duties policy matrix only. Server-side login, OIDC SSO, and multi-tenant isolation are not enforced in this local runtime.",
      permissions: PERMISSION_CATALOG,
      roles: ROLE_DEFINITIONS,
      sod_rules: SOD_RULES,
      sod_evaluation: evaluateMatrixSoD(),
    });
  });

  // ── Integration Center Adapters (v2.3) ─────────────────────

  app.get("/api/integrations", (_req: Request, res: Response) => {
    const list = integrations.map((adapter) => {
      const envStatus = checkEnvPresence(adapter.required_env_vars);
      return {
        ...adapter,
        env_present: envStatus.present,
        env_missing: envStatus.missing,
      };
    });
    res.json({ integrations: list, total: list.length });
  });

  app.patch("/api/integrations/:id", (req: Request, res: Response) => {
    const idx = integrations.findIndex((a) => a.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Integration adapter not found." });
      return;
    }
    const body = req.body as {
      endpoint_url?: unknown;
      company_code?: unknown;
      sync_direction?: unknown;
      enabled?: unknown;
    } | null;

    let nextUrl = integrations[idx].endpoint_url;
    if (typeof body?.endpoint_url === "string") {
      const check = validateAdapterEndpoint(body.endpoint_url);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      nextUrl = check.normalized;
    }
    const nextDirection =
      body?.sync_direction === "inbound" ||
      body?.sync_direction === "outbound" ||
      body?.sync_direction === "bidirectional"
        ? body.sync_direction
        : integrations[idx].sync_direction;
    const nextCompany =
      typeof body?.company_code === "string"
        ? body.company_code.trim().slice(0, 60)
        : integrations[idx].company_code;
    const envStatus = checkEnvPresence(integrations[idx].required_env_vars);
    const hasConfig = Boolean(nextUrl || nextCompany);

    integrations[idx] = {
      ...integrations[idx],
      endpoint_url: nextUrl,
      company_code: nextCompany,
      sync_direction: nextDirection,
      enabled: typeof body?.enabled === "boolean" ? body.enabled : integrations[idx].enabled,
      status: hasConfig || envStatus.present.length > 0 ? "configured_unverified" : "not_configured",
      last_message:
        envStatus.missing.length > 0
          ? `Configuration saved. Missing server env vars: ${envStatus.missing.join(", ")}. External calls remain disabled.`
          : "Configuration saved. Credentials present in environment — live connector handshake is not yet implemented.",
    };
    saveState();
    res.json({
      integration: {
        ...integrations[idx],
        env_present: envStatus.present,
        env_missing: envStatus.missing,
      },
    });
  });

  app.post("/api/integrations/:id/test", (req: Request, res: Response) => {
    const idx = integrations.findIndex((a) => a.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: "Integration adapter not found." });
      return;
    }
    const adapter = integrations[idx];
    const envStatus = checkEnvPresence(adapter.required_env_vars);
    const now = new Date().toISOString();

    if (envStatus.missing.length > 0) {
      integrations[idx] = {
        ...adapter,
        status: "not_configured",
        last_checked_at: now,
        last_message: `Dry-run check failed: missing environment variables (${envStatus.missing.join(", ")}). No external network call made.`,
      };
    } else if (!adapter.endpoint_url) {
      integrations[idx] = {
        ...adapter,
        status: "configured_unverified",
        last_checked_at: now,
        last_message: "Environment variables detected, but HTTPS endpoint URL is blank. No external call made.",
      };
    } else {
      integrations[idx] = {
        ...adapter,
        status: "configured_unverified",
        last_checked_at: now,
        last_message:
          "Local schema and environment variables look present. Live vendor API handshake is intentionally unimplemented until production credentials are provisioned.",
      };
    }
    saveState();
    res.json({
      verified: false,
      integration: {
        ...integrations[idx],
        env_present: envStatus.present,
        env_missing: envStatus.missing,
      },
    });
  });

  // ── AI Decision Log (v2.3) ─────────────────────────────────

  app.get("/api/ai/decisions", (_req: Request, res: Response) => {
    res.json({
      prompt_versions: PROMPT_VERSIONS,
      total: aiDecisions.length,
      entries: aiDecisions,
    });
  });

  app.get("/api/system/health", (_req: Request, res: Response) => {
    let uploadFiles = 0;
    let uploadBytes = 0;
    try {
      if (existsSync(uploadsDir)) {
        for (const file of readdirSync(uploadsDir)) {
          const fp = resolve(uploadsDir, file);
          if (isPathInside(uploadsDir, fp)) {
            const st = statSync(fp);
            if (st.isFile()) {
              uploadFiles += 1;
              uploadBytes += st.size;
            }
          }
        }
      }
    } catch {
      // ignore disk read errors on optional inspection
    }

    let stateBytes = 0;
    try {
      if (existsSync(stateFilePath)) stateBytes = statSync(stateFilePath).size;
    } catch {
      stateBytes = 0;
    }

    const mem = process.memoryUsage();
    res.json({
      status: "ok",
      version: "2.3.0",
      node_version: process.version,
      uptime_seconds: Math.round(process.uptime()),
      memory_rss_mb: Math.round((mem.rss / (1024 * 1024)) * 10) / 10,
      ai_configured: isAiConfigured(),
      auth_enforced: false,
      storage_mode: isVercel ? "ephemeral_tmp" : "local_disk",
      persistence_exists: existsSync(stateFilePath),
      persistence_bytes: stateBytes,
      upload_files: uploadFiles,
      upload_bytes: uploadBytes,
      integrations_total: integrations.length,
      ai_decisions_count: aiDecisions.length,
      records: {
        invoices: queue.length,
        vendors: copilot.listVendors().length,
        pos: copilot.listPos().length,
        receipts: copilot.listReceipts().length,
        contracts: copilot.listContracts().length,
      },
      tolerances: copilot.getTolerances(),
      approval_policy: copilot.getApprovalPolicy(),
    });
  });

  // ── Contracts (4-Way Matching) ─────────────────────────────

  app.get("/api/contracts", (_req: Request, res: Response) => {
    res.json(copilot.listContracts());
  });

  app.post("/api/contracts", (req: Request, res: Response) => {
    const body = req.body as Partial<Contract> | null;
    if (
      !body ||
      !body.contract_number ||
      !body.vendor_name ||
      !body.title ||
      !body.start_date ||
      !body.end_date
    ) {
      res.status(400).json({ error: "Missing required contract fields." });
      return;
    }
    const maxVal = Number(body.max_value ?? 0);
    if (!Number.isFinite(maxVal) || maxVal <= 0) {
      res.status(400).json({ error: "Contract ceiling value must be positive." });
      return;
    }
    const contract = createContract({
      contract_number: String(body.contract_number).trim().slice(0, 80),
      vendor_name: String(body.vendor_name).trim().slice(0, 120),
      title: String(body.title).trim().slice(0, 140),
      start_date: String(body.start_date).slice(0, 10),
      end_date: String(body.end_date).slice(0, 10),
      currency:
        typeof body.currency === "string" && ["USD", "EUR", "GBP", "INR"].includes(body.currency)
          ? body.currency
          : "USD",
      max_value: Math.round(maxVal * 100) / 100,
      payment_terms:
        typeof body.payment_terms === "string" ? body.payment_terms.slice(0, 40) : "Net 30",
      department: typeof body.department === "string" ? body.department.slice(0, 60) : "Operations",
      status:
        body.status === "expired" || body.status === "pending" ? body.status : "active",
    });
    copilot.registerContract(contract);
    reevaluateAllQueue();
    saveState();
    res.status(201).json({ contract, summary: computeQueueSummary() });
  });

  app.delete("/api/contracts/:contractNumber", (req: Request, res: Response) => {
    const deleted = copilot.deleteContract(String(req.params.contractNumber));
    if (!deleted) {
      res.status(404).json({ error: "Contract not found" });
      return;
    }
    reevaluateAllQueue();
    saveState();
    res.json({ deleted: true, summary: computeQueueSummary() });
  });

  // ── POs & Goods Receipts ───────────────────────────────────

  app.get("/api/pos", (_req: Request, res: Response) => {
    res.json(copilot.listPos());
  });

  app.post("/api/pos", (req: Request, res: Response) => {
    const body = req.body as Partial<PurchaseOrder> | null;
    if (!body || !body.po_number || !body.vendor_name || !body.order_date) {
      res.status(400).json({
        error: "Missing required fields: po_number, vendor_name, order_date",
      });
      return;
    }
    const lineItems = sanitizeLineItems(body.line_items);
    const computedTotal =
      typeof body.total === "number" && Number.isFinite(body.total) && body.total >= 0
        ? body.total
        : lineItems.reduce((s, li) => s + li.amount, 0);

    const po = createPurchaseOrder({
      po_number: String(body.po_number).trim().slice(0, 80),
      vendor_name: String(body.vendor_name).trim().slice(0, 120),
      order_date: String(body.order_date).slice(0, 10),
      currency:
        typeof body.currency === "string" && ["USD", "EUR", "GBP", "INR"].includes(body.currency)
          ? body.currency
          : "USD",
      total: Math.round(computedTotal * 100) / 100,
      department: typeof body.department === "string" ? body.department.slice(0, 60) : "Operations",
      contract_number:
        typeof body.contract_number === "string" && body.contract_number.trim()
          ? body.contract_number.trim().slice(0, 80)
          : null,
      status: typeof body.status === "string" ? body.status.slice(0, 30) : "open",
      line_items: lineItems,
    });
    copilot.registerPo(po);
    reevaluateAllQueue();
    saveState();
    res.status(201).json({ po, summary: computeQueueSummary() });
  });

  app.delete("/api/pos/:poNumber", (req: Request, res: Response) => {
    const deleted = copilot.deletePo(String(req.params.poNumber));
    if (!deleted) {
      res.status(404).json({ error: "Purchase Order not found" });
      return;
    }
    reevaluateAllQueue();
    saveState();
    res.json({ deleted: true, summary: computeQueueSummary() });
  });

  app.get("/api/receipts", (_req: Request, res: Response) => {
    res.json(copilot.listReceipts());
  });

  app.post("/api/receipts", (req: Request, res: Response) => {
    const body = req.body as Partial<GoodsReceipt> | null;
    if (
      !body ||
      !body.receipt_number ||
      !body.po_number ||
      !body.receipt_date ||
      !body.vendor_name
    ) {
      res.status(400).json({
        error: "Missing required fields: receipt_number, po_number, receipt_date, vendor_name",
      });
      return;
    }
    const lineItems = sanitizeLineItems(body.line_items);
    const computedTotal =
      typeof body.total_received === "number" &&
      Number.isFinite(body.total_received) &&
      body.total_received >= 0
        ? body.total_received
        : lineItems.reduce((s, li) => s + li.amount, 0);

    const receipt = createGoodsReceipt({
      receipt_number: String(body.receipt_number).trim().slice(0, 80),
      po_number: String(body.po_number).trim().slice(0, 80),
      receipt_date: String(body.receipt_date).slice(0, 10),
      vendor_name: String(body.vendor_name).trim().slice(0, 120),
      document_type:
        body.document_type === "delivery_note" || body.document_type === "service_entry"
          ? body.document_type
          : "goods_receipt",
      total_received: Math.round(computedTotal * 100) / 100,
      line_items: lineItems,
    });
    copilot.registerReceipt(receipt);
    reevaluateAllQueue();
    saveState();
    res.status(201).json({ receipt, summary: computeQueueSummary() });
  });

  app.delete("/api/receipts/:receiptNumber", (req: Request, res: Response) => {
    const deleted = copilot.deleteReceiptByNumber(String(req.params.receiptNumber));
    if (!deleted) {
      res.status(404).json({ error: "Goods Receipt not found" });
      return;
    }
    reevaluateAllQueue();
    saveState();
    res.json({ deleted: true, summary: computeQueueSummary() });
  });

  // ── Tolerances & Approval Policy ───────────────────────────

  app.get("/api/tolerances", (_req: Request, res: Response) => {
    res.json(copilot.getTolerances());
  });

  app.put("/api/tolerances", (req: Request, res: Response) => {
    const body = req.body as Partial<ToleranceConfig> | null;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid tolerance configuration" });
      return;
    }
    const updated = copilot.updateTolerances(body);
    reevaluateAllQueue();
    saveState();
    res.json({ tolerances: updated, summary: computeQueueSummary(), items: queue });
  });

  app.get("/api/policy", (_req: Request, res: Response) => {
    res.json(copilot.getApprovalPolicy());
  });

  app.put("/api/policy", (req: Request, res: Response) => {
    const body = req.body as Partial<ApprovalPolicy> | null;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid approval policy" });
      return;
    }
    const updated = copilot.updateApprovalPolicy(body);
    reevaluateAllQueue();
    saveState();
    res.json({ approval_policy: updated, summary: computeQueueSummary(), items: queue });
  });

  // ── Ingestion: Manual, Text, Multi-Format Document Upload ─

  app.get("/api/invoices", (_req: Request, res: Response) => {
    res.json(copilot.listInvoices());
  });

  app.post("/api/process-invoice", (req: Request, res: Response) => {
    const body = req.body as Partial<Invoice> | null;
    if (!body || !body.invoice_number || !body.vendor_name || !body.invoice_date) {
      res.status(400).json({
        error: "Missing required fields: invoice_number, vendor_name, invoice_date",
      });
      return;
    }
    const lineItems = sanitizeLineItems(body.line_items);
    const totalVal =
      typeof body.total === "number" && Number.isFinite(body.total) && body.total >= 0
        ? body.total
        : lineItems.reduce((s, li) => s + li.amount, 0);

    const invoice = createInvoice({
      invoice_number: String(body.invoice_number).trim().slice(0, 80),
      vendor_name: String(body.vendor_name).trim().slice(0, 120),
      invoice_date: String(body.invoice_date).slice(0, 10),
      currency:
        typeof body.currency === "string" && ["USD", "EUR", "GBP", "INR"].includes(body.currency)
          ? body.currency
          : "USD",
      po_number:
        typeof body.po_number === "string" && body.po_number.trim()
          ? body.po_number.trim().slice(0, 80)
          : null,
      contract_number:
        typeof body.contract_number === "string" && body.contract_number.trim()
          ? body.contract_number.trim().slice(0, 80)
          : null,
      department: typeof body.department === "string" ? body.department.slice(0, 60) : "Operations",
      bank_account_hint:
        typeof body.bank_account_hint === "string" && body.bank_account_hint.trim()
          ? maskSensitiveAccount(body.bank_account_hint)
          : null,
      subtotal:
        typeof body.subtotal === "number" && Number.isFinite(body.subtotal)
          ? body.subtotal
          : totalVal,
      tax: typeof body.tax === "number" && Number.isFinite(body.tax) ? body.tax : 0,
      total: Math.round(totalVal * 100) / 100,
      ocr_confidence:
        typeof body.ocr_confidence === "number" && Number.isFinite(body.ocr_confidence)
          ? Math.max(0.05, Math.min(1, body.ocr_confidence))
          : 1.0,
      line_items: lineItems,
      source_file:
        typeof body.source_file === "string" ? body.source_file.slice(0, 120) : "manual_entry",
      raw_text: typeof body.raw_text === "string" ? body.raw_text.slice(0, 5000) : null,
    });

    const item = pushProcessedInvoiceToQueue(invoice, "Manual Invoice Entry");
    res.status(201).json({ item, summary: computeQueueSummary() });
  });

  app.post("/api/process-text", async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        text?: unknown;
        source_file?: unknown;
        ocr_confidence?: unknown;
        use_ai?: unknown;
      } | null;

      if (!body || typeof body.text !== "string" || body.text.trim().length === 0) {
        res.status(400).json({ error: "Missing required field: text (non-empty string)" });
        return;
      }

      const sourceFile =
        typeof body.source_file === "string" && body.source_file.trim()
          ? body.source_file.trim().slice(0, 120)
          : "pasted_email_text";

      if (body.use_ai === true) {
        const aiData = await extractInvoiceWithAI({ text: body.text });
        const inv = createInvoice({
          invoice_number: aiData.invoice_number || `UNK-${Date.now().toString().slice(-6)}`,
          vendor_name: aiData.vendor_name || "UNKNOWN VENDOR",
          invoice_date: /^\d{4}-\d{2}-\d{2}$/.test(aiData.invoice_date)
            ? aiData.invoice_date
            : new Date().toISOString().slice(0, 10),
          due_date: aiData.due_date,
          po_number: aiData.po_number,
          contract_number: aiData.contract_number,
          currency: aiData.currency,
          subtotal: aiData.subtotal,
          tax: aiData.tax,
          freight: aiData.freight,
          total: aiData.total,
          payment_terms: aiData.payment_terms,
          bank_account_hint: aiData.bank_account_hint,
          language: aiData.language,
          ocr_confidence: aiData.overall_confidence,
          source_file: sourceFile,
          raw_text: body.text.slice(0, 5000),
          line_items: aiData.line_items.map((li, i) =>
            createLineItem({ ...li, line_number: i + 1, confidence: aiData.overall_confidence })
          ),
          metadata: {
            extraction_notes: aiData.extraction_notes,
            ocr_quality: {
              overall_score: aiData.overall_confidence,
              is_garbled: aiData.overall_confidence < 0.55,
              noise_ratio: 0,
              issues: aiData.extraction_notes,
              extractor: "gemini_ai",
              fields: [
                { field: "invoice_number", label: "Invoice Number", value: aiData.invoice_number || "Missing", confidence: aiData.invoice_number ? aiData.overall_confidence : 0.2 },
                { field: "vendor_name", label: "Vendor Name", value: aiData.vendor_name, confidence: aiData.vendor_name !== "UNKNOWN VENDOR" ? aiData.overall_confidence : 0.2 },
                { field: "po_number", label: "PO Reference", value: aiData.po_number || "Missing", confidence: aiData.po_number ? aiData.overall_confidence : 0.35 },
                { field: "total", label: "Total Amount", value: `${aiData.currency} ${aiData.total.toFixed(2)}`, confidence: aiData.total > 0 ? aiData.overall_confidence : 0.2 },
              ],
            },
          },
        });
        const item = pushProcessedInvoiceToQueue(inv, `AI Text · ${inv.invoice_number}`);
        res.status(201).json({ item, summary: computeQueueSummary() });
        return;
      }

      const ocrConfidence =
        typeof body.ocr_confidence === "number" && Number.isFinite(body.ocr_confidence)
          ? Math.max(0.05, Math.min(1, body.ocr_confidence))
          : copilot.ocr.pageConfidence(body.text);

      const invoice = copilot.ocr.parseInvoiceFromText(body.text, sourceFile, ocrConfidence);
      const label = sourceFile.endsWith(".pdf") ? sourceFile : `Text · ${invoice.invoice_number}`;
      const item = pushProcessedInvoiceToQueue(invoice, label);
      res.status(201).json({ item, summary: computeQueueSummary() });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Failed to parse invoice text.",
      });
    }
  });

  // Backwards-compatible PDF route & upgraded multi-format document upload
  async function handleDocumentUpload(req: Request, res: Response) {
    try {
      const body = req.body as {
        filename?: unknown;
        mime_type?: unknown;
        data_base64?: unknown;
        use_ai?: unknown;
      } | null;

      if (!body || typeof body.data_base64 !== "string" || !body.data_base64.trim()) {
        res.status(400).json({ error: "Missing document data." });
        return;
      }

      const allowedMimes = new Set([
        "application/pdf",
        "image/png",
        "image/jpeg",
        "image/webp",
        "image/tiff",
      ]);

      const safeFilename =
        typeof body.filename === "string" && body.filename.trim()
          ? body.filename.replace(/[^a-zA-Z0-9._\- ]/g, "_").slice(0, 120)
          : "uploaded_invoice.pdf";

      const inferredMime =
        typeof body.mime_type === "string" && allowedMimes.has(body.mime_type)
          ? body.mime_type
          : safeFilename.toLowerCase().endsWith(".png")
            ? "image/png"
            : safeFilename.toLowerCase().endsWith(".jpg") ||
                safeFilename.toLowerCase().endsWith(".jpeg")
              ? "image/jpeg"
              : safeFilename.toLowerCase().endsWith(".webp")
                ? "image/webp"
                : safeFilename.toLowerCase().endsWith(".tif") ||
                    safeFilename.toLowerCase().endsWith(".tiff")
                  ? "image/tiff"
                  : "application/pdf";

      const rawBase64 = body.data_base64.replace(/^data:[^;]+;base64,/, "");
      const buffer = Buffer.from(rawBase64, "base64");

      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        res.status(400).json({ error: "File must be between 1 byte and 10 MB." });
        return;
      }

      if (!validateUploadSignature(buffer, inferredMime)) {
        res.status(400).json({
          error: `Uploaded file does not match a valid ${inferredMime} signature.`,
        });
        return;
      }

      // If AI Vision extraction requested (required for images, optional for PDFs)
      if (body.use_ai === true || inferredMime.startsWith("image/")) {
        const aiData = await extractInvoiceWithAI({
          mimeType: inferredMime,
          base64Data: rawBase64,
        });
        const storedAsset = saveUploadedAsset(buffer, inferredMime);
        const inv = createInvoice({
          invoice_number: aiData.invoice_number || `UNK-${Date.now().toString().slice(-6)}`,
          vendor_name: aiData.vendor_name || "UNKNOWN VENDOR",
          invoice_date: /^\d{4}-\d{2}-\d{2}$/.test(aiData.invoice_date)
            ? aiData.invoice_date
            : new Date().toISOString().slice(0, 10),
          due_date: aiData.due_date,
          po_number: aiData.po_number,
          contract_number: aiData.contract_number,
          currency: aiData.currency,
          subtotal: aiData.subtotal,
          tax: aiData.tax,
          freight: aiData.freight,
          total: aiData.total,
          payment_terms: aiData.payment_terms,
          bank_account_hint: aiData.bank_account_hint,
          language: aiData.language,
          ocr_confidence: aiData.overall_confidence,
          source_file: safeFilename,
          raw_text: aiData.extraction_notes.join("\n") || `Extracted from ${safeFilename} via AI document intelligence.`,
          line_items: aiData.line_items.map((li, i) =>
            createLineItem({ ...li, line_number: i + 1, confidence: aiData.overall_confidence })
          ),
          metadata: {
            extraction_notes: aiData.extraction_notes,
            ...(storedAsset ?? {}),
            document_type: "invoice",
            ocr_quality: {
              overall_score: aiData.overall_confidence,
              is_garbled: aiData.overall_confidence < 0.55,
              noise_ratio: 0,
              issues: aiData.extraction_notes,
              extractor: "gemini_ai",
              document_type: "invoice",
              detected_language: aiData.language,
              fields: [
                { field: "invoice_number", label: "Invoice Number", value: aiData.invoice_number || "Missing", confidence: aiData.invoice_number ? aiData.overall_confidence : 0.2 },
                { field: "vendor_name", label: "Vendor Name", value: aiData.vendor_name, confidence: aiData.vendor_name !== "UNKNOWN VENDOR" ? aiData.overall_confidence : 0.2 },
                { field: "po_number", label: "PO Reference", value: aiData.po_number || "Missing", confidence: aiData.po_number ? aiData.overall_confidence : 0.35 },
                { field: "total", label: "Total Amount", value: `${aiData.currency} ${aiData.total.toFixed(2)}`, confidence: aiData.total > 0 ? aiData.overall_confidence : 0.2 },
              ],
            },
          },
        });
        const item = pushProcessedInvoiceToQueue(inv, safeFilename);
        res.status(201).json({
          item,
          extractor: "gemini_ai",
          scanned_pdf: false,
          extracted_length: 0,
          has_preview: Boolean(storedAsset),
          summary: computeQueueSummary(),
        });
        return;
      }

      // Deterministic PDF text extraction path
      let extractedText = "";
      let pageCount = 1;
      let extractionError: string | null = null;
      try {
        const pdf = await getDocumentProxy(new Uint8Array(buffer));
        const extracted = await extractText(pdf, { mergePages: true });
        extractedText = typeof extracted.text === "string" ? extracted.text.trim() : "";
        pageCount = typeof extracted.totalPages === "number" ? extracted.totalPages : 1;
      } catch (err) {
        extractionError = err instanceof Error ? err.message : "PDF stream could not be decoded";
      }

      const storedAsset = saveUploadedAsset(buffer, inferredMime);
      const hasSelectableText = extractedText.length >= 20;
      const confidence = hasSelectableText ? copilot.ocr.pageConfidence(extractedText) : 0.25;
      const invoice = copilot.ocr.parseInvoiceFromText(
        hasSelectableText ? extractedText : "",
        safeFilename,
        confidence
      );
      if (storedAsset) {
        invoice.metadata.stored_file = storedAsset.stored_file;
        invoice.metadata.stored_mime = storedAsset.stored_mime;
      }
      invoice.metadata.page_count = pageCount;
      if (invoice.metadata.ocr_quality && typeof invoice.metadata.ocr_quality === "object") {
        (invoice.metadata.ocr_quality as OcrQualityReport).page_count = pageCount;
      }

      if (!hasSelectableText) {
        const existingNotes = Array.isArray(invoice.metadata.extraction_notes)
          ? (invoice.metadata.extraction_notes as string[])
          : [];
        invoice.metadata.extraction_notes = [
          extractionError
            ? `PDF parsing error: ${extractionError}`
            : "Scanned/image-only PDF detected — no embedded text layer found. Try enabling AI Extraction or verify fields manually.",
          ...existingNotes,
        ];
        invoice.raw_text =
          extractedText ||
          "[Image-only or scanned PDF — no selectable text layer detected. Manual verification required.]";
      }

      const item = pushProcessedInvoiceToQueue(invoice, safeFilename);
      res.status(201).json({
        item,
        extractor: "deterministic",
        extracted_length: extractedText.length,
        page_count: pageCount,
        scanned_pdf: !hasSelectableText,
        has_preview: Boolean(storedAsset),
        summary: computeQueueSummary(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : "Failed to process uploaded document.",
      });
    }
  }

  app.post("/api/upload-pdf", handleDocumentUpload);
  app.post("/api/upload-document", handleDocumentUpload);

  // ── AI Finance Copilot ─────────────────────────────────────

  app.post("/api/copilot/query", async (req: Request, res: Response) => {
    const body = req.body as { question?: unknown } | null;
    if (!body || typeof body.question !== "string" || body.question.trim().length === 0) {
      res.status(400).json({ error: "Please enter a finance question." });
      return;
    }

    const questionText = body.question.trim().slice(0, 800);
    const vendorScorecards = computeVendorScorecards(copilot.listVendors(), queue);

    // When GEMINI_API_KEY is unset, use our safe deterministic natural-language query layer.
    if (!isAiConfigured()) {
      const started = Date.now();
      const result = runSafeCopilotQuery({
        question: questionText,
        queue,
        vendors: vendorScorecards,
      });
      const citedInvoices = queue
        .filter((item) => result.citedIds.includes(item.id))
        .map((item) => ({
          id: item.id,
          invoice_number: item.invoice.invoice_number,
          vendor_name: item.invoice.vendor_name,
        }));
      aiDecisions = appendAiDecision(aiDecisions, {
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        kind: "copilot_query",
        mode: "deterministic_query",
        prompt_version: PROMPT_VERSIONS.copilot_query,
        duration_ms: Date.now() - started,
        subject: questionText,
        cited_count: citedInvoices.length,
        requires_human_verification: false,
        summary: `Intent: ${result.intent} — grounded across ${citedInvoices.length} cited invoice(s).`,
      });
      saveState();
      res.json({
        answer: result.answer,
        cited_invoices: citedInvoices,
        timestamp: new Date().toISOString(),
        mode: "deterministic_query",
      });
      return;
    }

    try {
      const started = Date.now();
      // Build safe, authorized, read-only JSON summary for the model (no raw secrets or full bank numbers)
      const safeContext = {
        metrics: computeAnalytics(),
        tolerances: copilot.getTolerances(),
        approval_policy: copilot.getApprovalPolicy(),
        vendors: vendorScorecards.map((v) => ({
          name: v.name,
          status: v.verification_status,
          payment_terms: v.payment_terms,
          bank_masked: v.bank_account_masked,
          invoices: v.invoice_count,
          spend: v.total_spend,
          exception_rate: v.exception_rate,
        })),
        invoices: queue.map((item) => ({
          invoice_number: item.invoice.invoice_number,
          vendor: item.invoice.vendor_name,
          department: item.invoice.department,
          po_number: item.invoice.po_number,
          contract_number: item.match_result.contract_number,
          currency: item.invoice.currency,
          total: item.invoice.total,
          invoice_date: item.invoice.invoice_date,
          due_date: inferDueDate(item),
          ocr_confidence: `${Math.round(item.invoice.ocr_confidence * 100)}%`,
          match_status: item.match_result.status,
          match_score: item.match_result.overall_score,
          workflow_state: item.workflow_state,
          owner: item.assigned_owner,
          risk_score: item.risk_assessment?.score ?? 0,
          risk_level: item.risk_assessment?.level ?? "low",
          sla_status: item.sla?.status ?? "on_track",
          approval_tier: item.sla?.approval_tier ?? "AP Clerk",
          exceptions: item.match_result.exceptions.map((e) => ({
            severity: e.severity,
            title: e.title,
            explanation: e.explanation,
          })),
        })),
      };

      const answer = await askFinanceCopilot({
        question: questionText,
        contextJson: JSON.stringify(safeContext),
      });

      const citedInvoices = queue
        .filter((item) =>
          answer.toUpperCase().includes(item.invoice.invoice_number.toUpperCase())
        )
        .map((item) => ({
          id: item.id,
          invoice_number: item.invoice.invoice_number,
          vendor_name: item.invoice.vendor_name,
        }));

      aiDecisions = appendAiDecision(aiDecisions, {
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        kind: "copilot_query",
        mode: "gemini_ai",
        prompt_version: PROMPT_VERSIONS.copilot_query,
        duration_ms: Date.now() - started,
        subject: questionText,
        cited_count: citedInvoices.length,
        requires_human_verification: true,
        summary: `Gemini AI response citing ${citedInvoices.length} invoice(s).`,
      });
      saveState();

      res.json({
        answer,
        cited_invoices: citedInvoices,
        timestamp: new Date().toISOString(),
        mode: "gemini_ai",
      });
    } catch (err) {
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : "AI Finance Copilot could not process that request.",
      });
    }
  });

  app.post("/api/reset-demo", (_req: Request, res: Response) => {
    createSeededState();
    res.json({
      items: queue,
      summary: computeQueueSummary(),
      tolerances: copilot.getTolerances(),
      approval_policy: copilot.getApprovalPolicy(),
      pos: copilot.listPos(),
      receipts: copilot.listReceipts(),
      contracts: copilot.listContracts(),
      vendors: computeVendorScorecards(copilot.listVendors(), queue),
      duplicate_vendors: detectDuplicateVendors(copilot.listVendors()),
      ai_configured: isAiConfigured(),
    });
  });

  // ── Frontend Hosting ───────────────────────────────────────

  if (attachFrontend) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import("vite");
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
        },
        appType: "spa",
      });
      app.use(vite.middlewares);
    } else {
      const clientDist = join(projectRoot, "dist", "client");
      app.use(express.static(clientDist));
      app.use((req: Request, res: Response, next) => {
        if (req.path.startsWith("/api/")) {
          next();
          return;
        }
        res.sendFile(join(clientDist, "index.html"));
      });
    }
  }

  return app;
}

const isDirectExecution =
  !isVercel &&
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  createApp({ attachFrontend: true })
    .then((app) => {
      app.listen(PORT, HOST, () => {
        console.log(`MATCHPILOT AP server running on http://${HOST}:${PORT}`);
      });
    })
    .catch((err) => {
      console.error("Failed to start server:", err);
      process.exit(1);
    });
}

