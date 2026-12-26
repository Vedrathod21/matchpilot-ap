import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ExceptionCategory,
  ExceptionEngine,
  ExceptionSeverity,
  MatchPilotAP,
  MatchStatus,
  OCREngine,
  ThreeWayMatchingEngine,
  createGoodsReceipt,
  createInvoice,
  createLineItem,
  createPurchaseOrder,
} from "../src/matchpilot/index.js";

function makeSamplePo() {
  return createPurchaseOrder({
    po_number: "PO-2024-1001",
    vendor_name: "Acme Industrial Supplies",
    order_date: "2024-11-01",
    total: 1500.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "Industrial Valve DN50",
        quantity: 10,
        unit_price: 100.0,
        amount: 1000.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Gasket Set",
        quantity: 20,
        unit_price: 25.0,
        amount: 500.0,
      }),
    ],
  });
}

function makeSampleReceipt() {
  return createGoodsReceipt({
    receipt_number: "GR-7788",
    po_number: "PO-2024-1001",
    receipt_date: "2024-11-15",
    vendor_name: "Acme Industrial Supplies",
    total_received: 1500.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "Industrial Valve DN50",
        quantity: 10,
        unit_price: 100.0,
        amount: 1000.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Gasket Set",
        quantity: 20,
        unit_price: 25.0,
        amount: 500.0,
      }),
    ],
  });
}

function makeCleanInvoice() {
  return createInvoice({
    invoice_number: "INV-9001",
    vendor_name: "Acme Industrial Supplies",
    invoice_date: "2024-11-20",
    total: 1500.0,
    subtotal: 1500.0,
    tax: 0.0,
    po_number: "PO-2024-1001",
    ocr_confidence: 0.95,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "Industrial Valve DN50",
        quantity: 10,
        unit_price: 100.0,
        amount: 1000.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Gasket Set",
        quantity: 20,
        unit_price: 25.0,
        amount: 500.0,
      }),
    ],
  });
}

describe("MATCHPILOT AP 3-Way Matching", () => {
  it("perfect three-way match", () => {
    const engine = new ThreeWayMatchingEngine();
    const result = engine.match(makeCleanInvoice(), makeSamplePo(), makeSampleReceipt());
    assert.equal(result.status, MatchStatus.PERFECT_MATCH);
    assert.equal(result.overall_score, 100.0);
    assert.equal(result.exceptions.length, 0);
    assert.equal(result.requires_human_review, false);
    assert.match(result.explanation_summary, /No material exceptions/);
  });

  it("amount mismatch", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.total = 1750.0;
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(
      [MatchStatus.MISMATCH, MatchStatus.PARTIAL_MATCH, MatchStatus.EXCEPTION].includes(
        result.status
      )
    );
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.AMOUNT_MISMATCH));
    assert.equal(result.requires_human_review, true);
    assert.ok(result.overall_score < 100);
  });

  it("vendor mismatch", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.vendor_name = "Different Vendor LLC";
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.VENDOR_MISMATCH));
    assert.ok(result.exceptions.some((e) => e.severity === ExceptionSeverity.CRITICAL));
  });

  it("missing PO", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.po_number = "PO-DOES-NOT-EXIST";
    const result = engine.match(inv, null, null);
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.MISSING_PO));
    assert.equal(result.requires_human_review, true);
  });

  it("missing receipt", () => {
    const engine = new ThreeWayMatchingEngine();
    const result = engine.match(makeCleanInvoice(), makeSamplePo(), null);
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.MISSING_RECEIPT));
  });

  it("duplicate detection", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    const po = makeSamplePo();
    const receipt = makeSampleReceipt();
    engine.match(inv, po, receipt);
    const result = engine.match(inv, po, receipt, [inv]);
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.DUPLICATE_INVOICE));
    assert.equal(result.status, MatchStatus.DUPLICATE_SUSPECT);
  });

  it("low OCR confidence", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.ocr_confidence = 0.45;
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.OCR_LOW_CONFIDENCE));
  });

  it("quantity over receipt", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.line_items[0].quantity = 15;
    inv.line_items[0].amount = 1500.0;
    inv.total = 2000.0;
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.QUANTITY_MISMATCH));
  });

  it("exception engine prioritization", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.vendor_name = "Wrong Vendor";
    inv.total = 2000.0;
    inv.ocr_confidence = 0.4;
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());

    const ee = new ExceptionEngine();
    const ordered = ee.prioritize(result);
    assert.equal(ordered[0].severity, ExceptionSeverity.CRITICAL);
    const plan = ee.buildActionPlan(result);
    assert.ok(plan.length >= 1);
    const narrative = ee.explainForHuman(result);
    assert.ok(narrative.includes("MATCHPILOT AP"));
    assert.ok(narrative.toUpperCase().includes("EXCEPTION"));
  });

  it("copilot end to end", () => {
    const copilot = new MatchPilotAP();
    copilot.registerPo(makeSamplePo());
    copilot.registerReceipt(makeSampleReceipt());

    const pr = copilot.processInvoiceObject(makeCleanInvoice());
    assert.equal(pr.success, true);
    assert.ok(pr.match_result !== null);
    assert.equal(pr.match_result.status, MatchStatus.PERFECT_MATCH);
    assert.ok(pr.processing_time_ms >= 0);

    const explanation = copilot.explain(pr.match_result);
    assert.ok(explanation.includes("INV-9001") || explanation.includes("1500"));

    const status = copilot.getStatusSummary();
    assert.equal(status.registered_pos, 1);
    assert.equal(status.product, "MATCHPILOT AP");
  });

  it("OCR parser basic", () => {
    const ocr = new OCREngine();
    const sampleText = `
    INVOICE
    Invoice Number: INV-5555
    Vendor: Beta Components Inc
    Invoice Date: 12/01/2024
    PO Number: PO-8888
    Subtotal: $800.00
    Tax: $64.00
    Total Amount Due: $864.00
    `;
    const inv = ocr.parseInvoiceFromText(sampleText, null, 0.9);
    assert.equal(inv.invoice_number, "INV-5555");
    assert.ok(inv.vendor_name.includes("Beta"));
    assert.equal(inv.total, 864.0);
    assert.equal(inv.po_number, "PO-8888");
    assert.ok(inv.ocr_confidence >= 0.9);
  });

  it("amount tolerance", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.total = 1500.5;
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    const amountExcs = result.exceptions.filter(
      (e) => e.category === ExceptionCategory.AMOUNT_MISMATCH
    );
    assert.equal(amountExcs.length, 0);
  });
});
