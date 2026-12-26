import { performance } from "node:perf_hooks";
import { ExceptionEngine } from "./exceptionEngine.js";
import { ThreeWayMatchingEngine } from "./matchingEngine.js";
import {
  createInvoice,
  type ActionPlanStep,
  type GoodsReceipt,
  type Invoice,
  type ProcessingResult,
  type PurchaseOrder,
  type ThreeWayMatchResult,
} from "./models.js";
import { OCREngine } from "./ocrEngine.js";

/**
 * MATCHPILOT AP — Main Copilot Orchestrator
 * Exception-first AP workflow for paper/PDF invoices + 3-way matching.
 */
export class MatchPilotAP {
  public readonly ocr: OCREngine;
  public readonly matcher: ThreeWayMatchingEngine;
  public readonly exceptionEngine: ExceptionEngine;

  private readonly invoiceStore: Invoice[] = [];
  private readonly poStore: Map<string, PurchaseOrder> = new Map();
  private readonly receiptStore: Map<string, GoodsReceipt> = new Map();

  constructor() {
    this.ocr = new OCREngine();
    this.matcher = new ThreeWayMatchingEngine();
    this.exceptionEngine = new ExceptionEngine();
  }

  // ── Master Data ──────────────────────────────────────────

  public registerPo(po: PurchaseOrder): void {
    this.poStore.set(po.po_number.toUpperCase(), po);
  }

  public registerReceipt(receipt: GoodsReceipt): void {
    this.receiptStore.set(receipt.po_number.toUpperCase(), receipt);
  }

  public registerInvoiceHistory(invoice: Invoice): void {
    this.invoiceStore.push(invoice);
  }

  public getPo(poNumber?: string | null): PurchaseOrder | null {
    if (!poNumber) return null;
    return this.poStore.get(poNumber.toUpperCase()) ?? null;
  }

  public getReceiptForPo(poNumber?: string | null): GoodsReceipt | null {
    if (!poNumber) return null;
    return this.receiptStore.get(poNumber.toUpperCase()) ?? null;
  }

  public listPos(): PurchaseOrder[] {
    return Array.from(this.poStore.values());
  }

  public listReceipts(): GoodsReceipt[] {
    return Array.from(this.receiptStore.values());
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

  private runMatch(invoice: Invoice): ThreeWayMatchResult {
    const po = this.getPo(invoice.po_number);
    const receipt = po ? this.getReceiptForPo(invoice.po_number) : null;
    const matchResult = this.matcher.match(invoice, po, receipt, this.invoiceStore);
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
      registered_receipts: this.receiptStore.size,
      processed_invoices: this.invoiceStore.length,
      product: "MATCHPILOT AP",
      brand: "Cloud Dynasty",
      version: "1.0.0",
    };
  }
}
