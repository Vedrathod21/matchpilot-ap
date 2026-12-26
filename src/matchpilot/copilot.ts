import { performance } from "node:perf_hooks";
import { ExceptionEngine } from "./exceptionEngine.js";
import { ThreeWayMatchingEngine } from "./matchingEngine.js";
import {
  DEFAULT_APPROVAL_POLICY,
  createInvoice,
  type ActionPlanStep,
  type ApprovalPolicy,
  type Contract,
  type GoodsReceipt,
  type Invoice,
  type ProcessingResult,
  type PurchaseOrder,
  type SlaInfo,
  type ThreeWayMatchResult,
  type ToleranceConfig,
  type VendorProfile,
  WorkflowState,
} from "./models.js";
import { OCREngine } from "./ocrEngine.js";
import { vendorSimilarity } from "./vendorEngine.js";

/**
 * MATCHPILOT AP — Main Copilot Orchestrator
 * Exception-first AP workflow for paper/PDF/image invoices + 3-way/4-way matching.
 */
export class MatchPilotAP {
  public readonly ocr: OCREngine;
  public readonly matcher: ThreeWayMatchingEngine;
  public readonly exceptionEngine: ExceptionEngine;

  private invoiceStore: Invoice[] = [];
  private readonly poStore: Map<string, PurchaseOrder> = new Map();
  private readonly receiptStore: Map<string, GoodsReceipt[]> = new Map();
  private readonly contractStore: Map<string, Contract> = new Map();
  private readonly vendorStore: Map<string, VendorProfile> = new Map();
  private approvalPolicy: ApprovalPolicy = { ...DEFAULT_APPROVAL_POLICY };

  constructor() {
    this.ocr = new OCREngine();
    this.matcher = new ThreeWayMatchingEngine();
    this.exceptionEngine = new ExceptionEngine();
  }

  // ── Tolerances & Approval Policy ─────────────────────────

  public getTolerances(): ToleranceConfig {
    return this.matcher.getTolerances();
  }

  public updateTolerances(config: Partial<ToleranceConfig>): ToleranceConfig {
    const updated = this.matcher.updateTolerances(config);
    this.ocr.confidenceThreshold = updated.ocr_confidence_threshold;
    return updated;
  }

  public getApprovalPolicy(): ApprovalPolicy {
    return { ...this.approvalPolicy };
  }

  public updateApprovalPolicy(config: Partial<ApprovalPolicy>): ApprovalPolicy {
    if (
      typeof config.auto_approve_limit === "number" &&
      Number.isFinite(config.auto_approve_limit)
    ) {
      this.approvalPolicy.auto_approve_limit = Math.max(0, config.auto_approve_limit);
    }
    if (
      typeof config.manager_threshold === "number" &&
      Number.isFinite(config.manager_threshold)
    ) {
      this.approvalPolicy.manager_threshold = Math.max(0, config.manager_threshold);
    }
    if (typeof config.cfo_threshold === "number" && Number.isFinite(config.cfo_threshold)) {
      this.approvalPolicy.cfo_threshold = Math.max(0, config.cfo_threshold);
    }
    if (
      typeof config.sla_hours_critical === "number" &&
      Number.isFinite(config.sla_hours_critical)
    ) {
      this.approvalPolicy.sla_hours_critical = Math.max(1, Math.min(240, config.sla_hours_critical));
    }
    if (
      typeof config.sla_hours_standard === "number" &&
      Number.isFinite(config.sla_hours_standard)
    ) {
      this.approvalPolicy.sla_hours_standard = Math.max(1, Math.min(720, config.sla_hours_standard));
    }
    if (config.delegation !== undefined) {
      if (config.delegation === null) {
        this.approvalPolicy.delegation = null;
      } else if (typeof config.delegation === "object") {
        const fromRole =
          config.delegation.from_role === "AP Manager" ||
          config.delegation.from_role === "Department Manager" ||
          config.delegation.from_role === "CFO Approval"
            ? config.delegation.from_role
            : "Department Manager";
        this.approvalPolicy.delegation = {
          from_role: fromRole,
          delegate_to: String(config.delegation.delegate_to ?? "").trim().slice(0, 80),
          until_date: String(config.delegation.until_date ?? "").slice(0, 10),
          active: Boolean(
            config.delegation.active && String(config.delegation.delegate_to ?? "").trim()
          ),
        };
      }
    }
    return this.getApprovalPolicy();
  }

  public computeSla(
    invoice: Invoice,
    matchResult: ThreeWayMatchResult,
    workflowState: WorkflowState
  ): SlaInfo {
    const hasCritical = matchResult.exceptions.some((e) => e.severity === "critical");
    const slaHours = hasCritical
      ? this.approvalPolicy.sla_hours_critical
      : this.approvalPolicy.sla_hours_standard;

    const baseTime = Date.parse(matchResult.created_at) || Date.now();
    const dueMs = baseTime + slaHours * 60 * 60 * 1000;
    const hoursRemaining = Math.round(((dueMs - Date.now()) / (1000 * 60 * 60)) * 10) / 10;

    let approvalTier: SlaInfo["approval_tier"] = "AP Clerk";
    if (invoice.total >= this.approvalPolicy.cfo_threshold || hasCritical) {
      approvalTier = "CFO Approval";
    } else if (invoice.total >= this.approvalPolicy.manager_threshold) {
      approvalTier = "Department Manager";
    } else if (
      invoice.total <= this.approvalPolicy.auto_approve_limit &&
      matchResult.exceptions.length === 0
    ) {
      approvalTier = "Auto-Approve";
    }

    let status: SlaInfo["status"] = "on_track";
    if (workflowState !== WorkflowState.NEEDS_REVIEW && workflowState !== WorkflowState.ESCALATED) {
      status = "closed";
    } else if (hoursRemaining <= 0) {
      status = "breached";
    } else if (hoursRemaining <= Math.max(2, slaHours * 0.25)) {
      status = "at_risk";
    }

    return {
      due_at: new Date(dueMs).toISOString(),
      hours_remaining: hoursRemaining,
      status,
      approval_tier: approvalTier,
    };
  }

  // ── Master Data ──────────────────────────────────────────

  public registerPo(po: PurchaseOrder): void {
    this.poStore.set(po.po_number.toUpperCase(), po);
  }

  public deletePo(poNumber: string): boolean {
    return this.poStore.delete(poNumber.toUpperCase());
  }

  public registerReceipt(receipt: GoodsReceipt): void {
    const key = receipt.po_number.toUpperCase();
    const list = this.receiptStore.get(key) ?? [];
    const existingIdx = list.findIndex(
      (r) => r.receipt_number.toUpperCase() === receipt.receipt_number.toUpperCase()
    );
    if (existingIdx >= 0) {
      list[existingIdx] = receipt;
    } else {
      list.push(receipt);
    }
    this.receiptStore.set(key, list);
  }

  public deleteReceiptByNumber(receiptNumber: string): boolean {
    const target = receiptNumber.toUpperCase();
    for (const [key, list] of this.receiptStore.entries()) {
      const next = list.filter((rec) => rec.receipt_number.toUpperCase() !== target);
      if (next.length !== list.length) {
        if (next.length === 0) {
          this.receiptStore.delete(key);
        } else {
          this.receiptStore.set(key, next);
        }
        return true;
      }
    }
    return false;
  }

  public registerContract(contract: Contract): void {
    this.contractStore.set(contract.contract_number.toUpperCase(), contract);
  }

  public deleteContract(contractNumber: string): boolean {
    return this.contractStore.delete(contractNumber.toUpperCase());
  }

  public getContractForMatch(invoice: Invoice, po: PurchaseOrder | null): Contract | null {
    const explicitRef = invoice.contract_number ?? po?.contract_number ?? null;
    if (explicitRef) {
      const found = this.contractStore.get(explicitRef.toUpperCase());
      if (found) return found;
    }
    // Fall back to matching vendor contract only if explicitly active
    for (const contract of this.contractStore.values()) {
      if (vendorSimilarity(contract.vendor_name, invoice.vendor_name) >= 0.88) {
        return contract;
      }
    }
    return null;
  }

  public registerVendor(vendor: VendorProfile): void {
    this.vendorStore.set(vendor.id, vendor);
  }

  public getVendor(id: string): VendorProfile | null {
    return this.vendorStore.get(id) ?? null;
  }

  public deleteVendor(id: string): boolean {
    return this.vendorStore.delete(id);
  }

  public listVendors(): VendorProfile[] {
    return Array.from(this.vendorStore.values());
  }

  public registerInvoiceHistory(invoice: Invoice): void {
    const existingIdx = this.invoiceStore.findIndex((i) => i.id === invoice.id);
    if (existingIdx >= 0) {
      this.invoiceStore[existingIdx] = invoice;
    } else {
      this.invoiceStore.push(invoice);
    }
  }

  public removeInvoiceHistory(invoiceId: string): void {
    this.invoiceStore = this.invoiceStore.filter((i) => i.id !== invoiceId);
  }

  public getPo(poNumber?: string | null): PurchaseOrder | null {
    if (!poNumber) return null;
    return this.poStore.get(poNumber.toUpperCase()) ?? null;
  }

  public getReceiptForPo(poNumber?: string | null): GoodsReceipt | null {
    if (!poNumber) return null;
    const list = this.receiptStore.get(poNumber.toUpperCase());
    return list && list.length > 0 ? list[0] : null;
  }

  public getReceiptsForPo(poNumber?: string | null): GoodsReceipt[] {
    if (!poNumber) return [];
    return [...(this.receiptStore.get(poNumber.toUpperCase()) ?? [])];
  }

  public listPos(): PurchaseOrder[] {
    return Array.from(this.poStore.values());
  }

  public listReceipts(): GoodsReceipt[] {
    return Array.from(this.receiptStore.values()).flat();
  }

  public listContracts(): Contract[] {
    return Array.from(this.contractStore.values());
  }

  public listInvoices(): Invoice[] {
    return [...this.invoiceStore];
  }

  // ── Core Processing ──────────────────────────────────────

  public processText(
    text: string,
    sourceFile: string | null = null,
    ocrConfidence?: number
  ): ProcessingResult {
    const t0 = performance.now();
    try {
      const confidence = ocrConfidence ?? this.ocr.pageConfidence(text);
      const invoice = this.ocr.parseInvoiceFromText(text, sourceFile, confidence);
      const matchResult = this.runMatch(invoice);
      const elapsed = performance.now() - t0;
      const notes = Array.isArray(invoice.metadata.extraction_notes)
        ? (invoice.metadata.extraction_notes as string[])
        : [];
      return {
        invoice,
        match_result: matchResult,
        extraction_notes: notes,
        processing_time_ms: Math.round(elapsed * 100) / 100,
        success: true,
      };
    } catch (err) {
      const elapsed = performance.now() - t0;
      const dummy = createInvoice({
        invoice_number: "ERROR",
        vendor_name: "UNKNOWN",
        invoice_date: new Date().toISOString().slice(0, 10),
        total: 0.0,
      });
      return {
        invoice: dummy,
        match_result: null,
        extraction_notes: [],
        processing_time_ms: Math.round(elapsed * 100) / 100,
        success: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public processInvoiceObject(invoice: Invoice): ProcessingResult {
    const t0 = performance.now();
    const matchResult = this.runMatch(invoice);
    const elapsed = performance.now() - t0;
    const notes = Array.isArray(invoice.metadata.extraction_notes)
      ? (invoice.metadata.extraction_notes as string[])
      : [];
    return {
      invoice,
      match_result: matchResult,
      extraction_notes: notes,
      processing_time_ms: Math.round(elapsed * 100) / 100,
      success: true,
    };
  }

  public rematchInvoice(invoice: Invoice, priorInvoices: Invoice[]): ThreeWayMatchResult {
    const po = this.getPo(invoice.po_number);
    const receipts = po ? this.getReceiptsForPo(invoice.po_number) : [];
    const contract = this.getContractForMatch(invoice, po);
    const result = this.matcher.match(
      invoice,
      po,
      receipts[0] ?? null,
      priorInvoices,
      contract,
      this.listPos(),
      receipts
    );
    this.registerInvoiceHistory(invoice);
    return result;
  }

  private runMatch(invoice: Invoice): ThreeWayMatchResult {
    const po = this.getPo(invoice.po_number);
    const receipts = po ? this.getReceiptsForPo(invoice.po_number) : [];
    const contract = this.getContractForMatch(invoice, po);
    const matchResult = this.matcher.match(
      invoice,
      po,
      receipts[0] ?? null,
      this.invoiceStore,
      contract,
      this.listPos(),
      receipts
    );
    this.registerInvoiceHistory(invoice);
    return matchResult;
  }

  public explain(result: ThreeWayMatchResult): string {
    return this.exceptionEngine.explainForHuman(result);
  }

  public actionPlan(result: ThreeWayMatchResult): ActionPlanStep[] {
    return this.exceptionEngine.buildActionPlan(result);
  }

  public getStatusSummary() {
    return {
      registered_pos: this.poStore.size,
      registered_receipts: this.listReceipts().length,
      registered_contracts: this.contractStore.size,
      registered_vendors: this.vendorStore.size,
      processed_invoices: this.invoiceStore.length,
      product: "MATCHPILOT AP",
      brand: "Cloud Dynasty",
      version: "2.3.0",
    };
  }
}
