import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_APPROVAL_POLICY,
  ExceptionCategory,
  ExceptionEngine,
  ExceptionSeverity,
  MatchPilotAP,
  MatchStatus,
  OCREngine,
  PROMPT_VERSIONS,
  ThreeWayMatchingEngine,
  appendAiDecision,
  assessInvoiceRisk,
  checkEnvPresence,
  checkSoDConflict,
  createContract,
  createDefaultIntegrations,
  createGoodsReceipt,
  createInvoice,
  createLineItem,
  createPurchaseOrder,
  createVendorProfile,
  detectDuplicateVendors,
  evaluateMatrixSoD,
  hasPermission,
  inferDueDate,
  maskSensitiveAccount,
  runSafeCopilotQuery,
  validateAdapterEndpoint,
  vendorSimilarity,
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

  it("detects garbled OCR text and lowers confidence", () => {
    const ocr = new OCREngine();
    const garbled = `lNV0lCE ## [illegible]
Fr0m: AC^^E lNDUSTRlAL ??
T0TAL: $l,5OO.??`;
    const quality = ocr.analyzeTextQuality(garbled);
    assert.equal(quality.isGarbled, true);
    assert.ok(quality.issues.length >= 1);
    const inv = ocr.parseInvoiceFromText(garbled, "fax.pdf", ocr.pageConfidence(garbled));
    assert.ok(inv.ocr_confidence < 0.55);
  });

  it("supports configurable tolerances", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.total = 1560.0; // 4% over PO total of 1500
    const strict = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(strict.exceptions.some((e) => e.category === ExceptionCategory.AMOUNT_MISMATCH));

    engine.updateTolerances({ amount_tolerance_pct: 0.05 });
    const relaxed = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.equal(
      relaxed.exceptions.some((e) => e.category === ExceptionCategory.AMOUNT_MISMATCH),
      false
    );
  });
});

describe("MATCHPILOT AP Enterprise Intelligence", () => {
  it("fuzzy matches minor vendor name variations as medium warning, not critical", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.vendor_name = "Acme Ind. Supplies Corp";
    const sim = vendorSimilarity(inv.vendor_name, "Acme Industrial Supplies");
    assert.ok(sim >= 0.85, `Expected similarity >= 0.85, got ${sim}`);

    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    const vendorExc = result.exceptions.find(
      (e) => e.category === ExceptionCategory.VENDOR_MISMATCH
    );
    assert.ok(vendorExc, "Should raise minor vendor warning");
    assert.equal(vendorExc.severity, ExceptionSeverity.MEDIUM);
  });

  it("performs 4-way contract checks for ceiling exceeded and expiry", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.total = 1500.0;
    inv.invoice_date = "2026-06-01";
    const contract = createContract({
      contract_number: "MSA-TEST-1",
      vendor_name: "Acme Industrial Supplies",
      title: "Test Supply Contract",
      start_date: "2024-01-01",
      end_date: "2025-12-31",
      max_value: 1000.0,
      status: "active",
    });

    const result = engine.match(
      inv,
      makeSamplePo(),
      makeSampleReceipt(),
      [],
      contract
    );
    assert.equal(result.match_mode, "4-way");
    assert.equal(result.contract_number, "MSA-TEST-1");
    assert.ok(
      result.exceptions.some((e) => /contract/i.test(e.title))
    );
  });

  it("flags tax arithmetic mismatch and currency mismatch", () => {
    const engine = new ThreeWayMatchingEngine();
    const inv = makeCleanInvoice();
    inv.subtotal = 1200.0;
    inv.tax = 120.0;
    inv.total = 1500.0; // mismatch vs 1320
    inv.currency = "EUR";
    const result = engine.match(inv, makeSamplePo(), makeSampleReceipt());
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.TAX_MISMATCH));
    assert.ok(result.exceptions.some((e) => e.category === ExceptionCategory.CURRENCY_MISMATCH));
  });

  it("masks bank accounts and detects duplicate vendors", () => {
    assert.equal(maskSensitiveAccount("001234564821"), "•••• 4821");
    assert.equal(maskSensitiveAccount(""), "Not on file");

    const v1 = createVendorProfile({
      name: "Acme Industrial Supplies LLC",
      tax_id: "US-47-8821041",
    });
    const v2 = createVendorProfile({
      name: "Acme Industrial Supply Inc",
      tax_id: "US-99-0000000",
    });
    const pairs = detectDuplicateVendors([v1, v2]);
    assert.equal(pairs.length, 1);
    assert.ok(pairs[0].similarity >= 0.78);
  });

  it("scores risk signals distinguishing confirmed findings from anomaly alerts", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const receipt = makeSampleReceipt();
    const orig = makeCleanInvoice();
    const dup = makeCleanInvoice();
    dup.id = "dup-id-2";
    dup.bank_account_hint = "9999";

    const masterVendor = createVendorProfile({
      name: "Acme Industrial Supplies",
      bank_account_masked: "•••• 4821",
      verification_status: "verified",
    });

    const matchResult = engine.match(dup, po, receipt, [orig]);
    const risk = assessInvoiceRisk({
      invoice: dup,
      matchResult,
      po,
      priorInvoices: [orig],
      vendors: [masterVendor],
      approvalPolicy: DEFAULT_APPROVAL_POLICY,
    });

    assert.equal(risk.level, "critical");
    assert.ok(risk.score >= 55);
    assert.ok(risk.signals.some((s) => s.code === "DUP_EXACT" && s.finding_type === "confirmed_finding"));
    assert.ok(risk.signals.some((s) => s.code === "BANK_MISMATCH" && s.finding_type === "anomaly_alert"));
  });

  it("detects split-invoice threshold evasion anomaly", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const receipt = makeSampleReceipt();
    const prev = createInvoice({
      invoice_number: "INV-SPLIT-1",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-12-10",
      total: 4200.0,
      subtotal: 4200.0,
      po_number: "PO-2024-1001",
    });
    const curr = createInvoice({
      invoice_number: "INV-SPLIT-2",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-12-12",
      total: 4500.0,
      subtotal: 4500.0,
      po_number: "PO-2024-1001",
    });

    const mr = engine.match(curr, po, receipt, [prev]);
    const risk = assessInvoiceRisk({
      invoice: curr,
      matchResult: mr,
      po,
      priorInvoices: [prev],
      vendors: [],
      approvalPolicy: DEFAULT_APPROVAL_POLICY,
    });

    assert.ok(risk.signals.some((s) => s.code === "THRESHOLD_SPLIT"));
  });
});

describe("MATCHPILOT AP v2.1 Upgrades (A, B, C, D)", () => {
  it("classifies document types, detects languages, and extracts terms/freight/masked bank hint", () => {
    const ocr = new OCREngine();
    assert.equal(ocr.classifyDocument("CREDIT MEMO #CM-101\nRefund for damaged units"), "credit_memo");
    assert.equal(ocr.classifyDocument("Delivery Note DN-44\nShipped 10 valves"), "delivery_note");
    assert.equal(ocr.classifyDocument("Service Entry Sheet SES-200"), "service_entry");
    assert.equal(ocr.classifyDocument("Purchase Order PO-123"), "purchase_order");
    assert.equal(ocr.classifyDocument("TAX INVOICE #INV-88\nTotal: $500"), "invoice");

    assert.equal(ocr.detectLanguage("Rechnung Nr. 42\nBetrag: 100 EUR\nMwSt: 19 EUR"), "de");
    assert.equal(ocr.detectLanguage("Facture 99\nMontant total TTC 250 EUR\nTVA 20%"), "fr");
    assert.equal(ocr.detectLanguage("Factura 77\nProveedor Acme\nIVA incluido"), "es");
    assert.equal(ocr.detectLanguage("GST Invoice ₹45,000"), "en-IN");
    assert.equal(ocr.detectLanguage("Standard commercial invoice"), "en");

    const text = `
      INVOICE
      Invoice Number: INV-7721
      Vendor: Nordic Components Ltd
      Invoice Date: 03/15/2025
      PO Number: PO-2025-55
      Payment Terms: Net 45
      Account Number: 0045-9988-1234
      Subtotal: $1,000.00
      Tax: $80.00
      Freight: $50.00
    `;
    const parsed = ocr.parseInvoiceFromText(text, "nordic.pdf", 0.9);
    assert.equal(parsed.payment_terms, "Net 45");
    assert.equal(parsed.freight, 50);
    assert.equal(parsed.total, 1130);
    assert.equal(parsed.bank_account_hint, "•••• 1234");
    assert.equal(parsed.language, "en");
    assert.equal(parsed.metadata.document_type, "invoice");

    const inline = ocr.parseInvoiceFromText(
      "INVOICE INV-SMOKE-21 Vendor: Smoke Test Co PO Number: PO-2024-1001 Total: $100.00",
      "smoke.pdf",
      0.9
    );
    assert.equal(inline.invoice_number, "INV-SMOKE-21");
  });

  it("aggregates multiple partial deliveries without overwriting receipts", () => {
    const copilot = new MatchPilotAP();
    const po = makeSamplePo();
    copilot.registerPo(po);

    const gr1 = createGoodsReceipt({
      receipt_number: "GR-PART-1",
      po_number: "PO-2024-1001",
      receipt_date: "2024-11-10",
      vendor_name: "Acme Industrial Supplies",
      total_received: 500,
      line_items: [
        createLineItem({ line_number: 1, description: "Industrial Valve DN50", quantity: 5, unit_price: 100, amount: 500 }),
      ],
    });
    const gr2 = createGoodsReceipt({
      receipt_number: "GR-PART-2",
      po_number: "PO-2024-1001",
      receipt_date: "2024-11-14",
      vendor_name: "Acme Industrial Supplies",
      total_received: 1000,
      line_items: [
        createLineItem({ line_number: 1, description: "Industrial Valve DN50", quantity: 5, unit_price: 100, amount: 500 }),
        createLineItem({ line_number: 2, description: "Gasket Set", quantity: 20, unit_price: 25, amount: 500 }),
      ],
    });

    copilot.registerReceipt(gr1);
    copilot.registerReceipt(gr2);

    assert.equal(copilot.getReceiptsForPo("PO-2024-1001").length, 2);

    const pr = copilot.processInvoiceObject(makeCleanInvoice());
    assert.ok(pr.match_result);
    assert.equal(pr.match_result.status, MatchStatus.PERFECT_MATCH);
    assert.deepEqual(pr.match_result.receipt_numbers, ["GR-PART-1", "GR-PART-2"]);
    assert.equal(pr.match_result.matched_fields.aggregated_receipt_count, 2);
    assert.equal(pr.match_result.matched_fields.aggregated_receipt_qty, 30);
  });

  it("flags cumulative partial-invoicing overbilling against a single PO", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const receipt = makeSampleReceipt();
    const inv1 = createInvoice({
      invoice_number: "INV-PART-A",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-11-18",
      total: 900,
      subtotal: 900,
      po_number: po.po_number,
    });
    const inv2 = createInvoice({
      invoice_number: "INV-PART-B",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-11-22",
      total: 900,
      subtotal: 900,
      po_number: po.po_number,
    });

    const result = engine.match(inv2, po, receipt, [inv1]);
    assert.equal(result.matched_fields.cumulative_po_invoiced, 1800);
    assert.ok(
      result.exceptions.some(
        (e) =>
          e.title === "Cumulative Invoices Exceed PO Value" &&
          e.root_cause === "partial_invoicing_overbill"
      )
    );
  });

  it("normalizes known UoMs (DZ to EA) and flags unmapped UoM mismatches", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = createPurchaseOrder({
      po_number: "PO-UOM-1",
      vendor_name: "Fastener Depot",
      order_date: "2024-11-01",
      total: 120,
      line_items: [
        createLineItem({ line_number: 1, description: "Bolts", quantity: 24, unit_price: 5, amount: 120, uom: "EA" }),
      ],
    });
    const gr = createGoodsReceipt({
      receipt_number: "GR-UOM-1",
      po_number: "PO-UOM-1",
      receipt_date: "2024-11-05",
      vendor_name: "Fastener Depot",
      total_received: 120,
      line_items: [
        createLineItem({ line_number: 1, description: "Bolts", quantity: 24, unit_price: 5, amount: 120, uom: "EA" }),
      ],
    });
    const invDz = createInvoice({
      invoice_number: "INV-UOM-DZ",
      vendor_name: "Fastener Depot",
      invoice_date: "2024-11-06",
      total: 120,
      subtotal: 120,
      po_number: "PO-UOM-1",
      line_items: [
        createLineItem({ line_number: 1, description: "Bolts", quantity: 2, unit_price: 60, amount: 120, uom: "DZ" }),
      ],
    });

    const okRes = engine.match(invDz, po, gr);
    assert.equal(okRes.exceptions.some((e) => e.category === ExceptionCategory.QUANTITY_MISMATCH), false);
    assert.equal(okRes.exceptions.some((e) => e.root_cause === "uom_mismatch"), false);

    const invBox = createInvoice({
      invoice_number: "INV-UOM-BOX",
      vendor_name: "Fastener Depot",
      invoice_date: "2024-11-06",
      total: 120,
      subtotal: 120,
      po_number: "PO-UOM-1",
      line_items: [
        createLineItem({ line_number: 1, description: "Bolts", quantity: 2, unit_price: 60, amount: 120, uom: "BOX" }),
      ],
    });
    const warnRes = engine.match(invBox, po, gr);
    assert.ok(warnRes.exceptions.some((e) => e.root_cause === "uom_mismatch"));
  });

  it("provides indicative FX equivalents and suggests candidate POs without silently binding", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const invFx = makeCleanInvoice();
    invFx.currency = "EUR";
    const fxRes = engine.match(invFx, po, makeSampleReceipt());
    const fxDiff = fxRes.differences.currency as { indicative_usd_invoice?: number; indicative_usd_po?: number };
    assert.equal(fxDiff.indicative_usd_invoice, 1620);
    assert.equal(fxDiff.indicative_usd_po, 1500);

    const invNoPo = createInvoice({
      invoice_number: "INV-NOPO-1",
      vendor_name: "Acme Ind. Supplies",
      invoice_date: "2024-11-20",
      total: 1500,
      subtotal: 1500,
      po_number: null,
    });
    const sugRes = engine.match(invNoPo, null, null, null, null, [po]);
    assert.equal(sugRes.suggested_po_number, "PO-2024-1001");
    assert.equal(sugRes.po_number, null);
    assert.ok(sugRes.exceptions.some((e) => e.category === ExceptionCategory.MISSING_PO));
  });

  it("diagnoses root causes and aggregates recurring vendor exception analytics", () => {
    const ee = new ExceptionEngine();
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const inv1 = makeCleanInvoice();
    inv1.invoice_number = "INV-RC-1";
    inv1.total = 1900;
    const inv2 = makeCleanInvoice();
    inv2.invoice_number = "INV-RC-2";
    inv2.total = 2100;

    const mr1 = engine.match(inv1, po, null);
    const mr2 = engine.match(inv2, po, makeSampleReceipt());
    assert.equal(ee.diagnoseRootCause(mr1.exceptions[0]), "unreceived_goods");

    const analytics = ee.analyzeExceptions([
      {
        id: "q1",
        invoice: inv1,
        workflow_state: "needs_review",
        assigned_owner: "AP Clerk",
        sla: { status: "breached" },
        match_result: mr1,
      },
      {
        id: "q2",
        invoice: inv2,
        workflow_state: "needs_review",
        assigned_owner: "AP Clerk",
        sla: { status: "at_risk" },
        match_result: mr2,
      },
    ]);

    assert.equal(analytics.open_exception_invoices, 2);
    assert.equal(analytics.sla_breached, 1);
    assert.equal(analytics.sla_at_risk, 1);
    assert.equal(analytics.recurring_vendors.length, 1);
    assert.equal(analytics.recurring_vendors[0].vendor, "Acme Industrial Supplies");
    assert.equal(analytics.by_owner[0].owner, "AP Clerk");
  });

  it("detects near-duplicate, invoice number anomaly, frequency burst, and PO date manipulation", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = createPurchaseOrder({
      po_number: "PO-DATE-1",
      vendor_name: "Acme Industrial Supplies",
      order_date: "2024-12-20",
      total: 1500,
    });
    const receipt = makeSampleReceipt();

    const p1 = createInvoice({
      invoice_number: "INV-B1",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-12-10",
      total: 1500,
      subtotal: 1500,
      po_number: po.po_number,
    });
    const p2 = createInvoice({
      invoice_number: "INV-B2",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-12-11",
      total: 1200,
      subtotal: 1200,
      po_number: po.po_number,
    });
    const curr = createInvoice({
      invoice_number: "TEST-01",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-12-12", // before PO date 2024-12-20
      total: 1500, // near-duplicate of p1
      subtotal: 1500,
      po_number: po.po_number,
    });

    const mr = engine.match(curr, po, receipt, [p1, p2]);
    const risk = assessInvoiceRisk({
      invoice: curr,
      matchResult: mr,
      po,
      priorInvoices: [p1, p2],
      vendors: [],
      approvalPolicy: DEFAULT_APPROVAL_POLICY,
    });

    const codes = new Set(risk.signals.map((s) => s.code));
    assert.ok(codes.has("NEAR_DUPLICATE"));
    assert.ok(codes.has("INVOICE_NUM_ANOMALY"));
    assert.ok(codes.has("FREQUENCY_BURST"));
    assert.ok(codes.has("PO_DATE_MANIPULATION"));
  });
});

describe("MATCHPILOT AP v2.2 Upgrades (E, F, G, H, I)", () => {
  it("defaults vendor communications, documents, and matching rules cleanly", () => {
    const v = createVendorProfile({ name: "Apex Parts" });
    assert.deepEqual(v.communications, []);
    assert.deepEqual(v.documents, []);
    assert.equal(v.require_po, false);
    assert.equal(v.custom_amount_tolerance_pct, null);
  });

  it("persists approval delegation settings in MatchPilotAP policy", () => {
    const cp = new MatchPilotAP();
    const updated = cp.updateApprovalPolicy({
      delegation: {
        from_role: "CFO Approval",
        delegate_to: "VP Finance",
        until_date: "2027-01-15",
        active: true,
      },
    });
    assert.equal(updated.delegation?.active, true);
    assert.equal(updated.delegation?.delegate_to, "VP Finance");
    assert.equal(updated.delegation?.from_role, "CFO Approval");
  });

  it("answers natural-language finance queries safely without inventing figures", () => {
    const engine = new ThreeWayMatchingEngine();
    const po = makeSamplePo();
    const inv1 = makeCleanInvoice();
    inv1.invoice_number = "INV-Q-1";
    inv1.invoice_date = "2025-01-01";
    inv1.payment_terms = "Net 30";
    const mr1 = engine.match(inv1, po, makeSampleReceipt());

    const inv2 = makeCleanInvoice();
    inv2.id = "q-dup-2";
    inv2.invoice_number = "INV-Q-1";
    inv2.invoice_date = "2025-02-05";
    const mr2 = engine.match(inv2, po, makeSampleReceipt(), [inv1]);

    const queue = [
      {
        id: "item-1",
        source_label: "test",
        invoice: inv1,
        match_result: mr1,
        explanation: "",
        action_plan: [],
        workflow_state: "needs_review" as const,
        assigned_owner: "AP Clerk",
        resolution_history: [],
      },
      {
        id: "item-2",
        source_label: "test",
        invoice: inv2,
        match_result: mr2,
        explanation: "",
        action_plan: [],
        workflow_state: "on_hold" as const,
        assigned_owner: "AP Manager",
        resolution_history: [
          { id: "r1", timestamp: "2025-02-05T00:00:00Z", action: "Hold", actor: "AP Manager", note: "Pending duplicate check" },
        ],
      },
    ];

    assert.equal(inferDueDate(queue[0]), "2025-01-31");

    const dupRes = runSafeCopilotQuery({ question: "Find duplicate invoice suspects", queue, vendors: [] });
    assert.equal(dupRes.intent, "duplicates");
    assert.ok(dupRes.citedIds.includes("item-2"));

    const holdRes = runSafeCopilotQuery({ question: "Explain any payment hold", queue, vendors: [] });
    assert.equal(holdRes.intent, "payment_holds");
    assert.ok(holdRes.answer.includes("Pending duplicate check"));

    const overdueRes = runSafeCopilotQuery({
      question: "Find overdue invoices",
      queue,
      vendors: [],
      todayIso: "2025-03-01",
    });
    assert.equal(overdueRes.intent, "overdue");
    assert.ok(overdueRes.citedIds.includes("item-1"));

    const cmpRes = runSafeCopilotQuery({
      question: "Compare current and previous month processing",
      queue,
      vendors: [],
    });
    assert.equal(cmpRes.intent, "month_compare");
    assert.ok(cmpRes.answer.includes("2025-01"));
    assert.ok(cmpRes.answer.includes("2025-02"));

    const lookupRes = runSafeCopilotQuery({
      question: "Why did INV-Q-1 fail matching?",
      queue,
      vendors: [],
    });
    assert.equal(lookupRes.intent, "invoice_lookup");
    assert.ok(lookupRes.answer.includes("INV-Q-1"));
  });
});

describe("MATCHPILOT AP v2.3 (RBAC, Integrations & AI Decision Log)", () => {
  it("enforces zero SoD conflicts across default RBAC matrix and detects toxic combos", () => {
    const evaluations = evaluateMatrixSoD();
    assert.equal(evaluations.length, 7);
    for (const ev of evaluations) {
      assert.equal(ev.conflicts.length, 0, `Role ${ev.role} has unexpected SoD conflict`);
    }
    assert.equal(hasPermission("cfo", "approval:tier_cfo"), true);
    assert.equal(hasPermission("ap_clerk", "payment:stage"), false);
    assert.equal(hasPermission("auditor", "ocr:edit"), false);

    const toxic = checkSoDConflict(["vendor:manage", "payment:stage", "ocr:edit", "approval:tier_cfo"]);
    assert.ok(toxic.some((c) => c.rule_id === "SOD-001"));
    assert.ok(toxic.some((c) => c.rule_id === "SOD-003"));
  });

  it("initializes all 12 integration adapters honestly as not_configured", () => {
    const adapters = createDefaultIntegrations();
    assert.equal(adapters.length, 12);
    for (const a of adapters) {
      assert.equal(a.status, "not_configured");
      assert.equal(a.enabled, false);
      assert.ok(a.required_env_vars.length > 0);
    }
  });

  it("validates HTTPS integration endpoints and checks env var presence safely", () => {
    assert.equal(validateAdapterEndpoint("").valid, true);
    assert.equal(validateAdapterEndpoint("https://erp.example.com/api/").normalized, "https://erp.example.com/api");
    assert.equal(validateAdapterEndpoint("http://insecure.example.com").valid, false);
    assert.equal(validateAdapterEndpoint("javascript:alert(1)").valid, false);
    assert.equal(validateAdapterEndpoint("file:///etc/passwd").valid, false);

    const envRes = checkEnvPresence(["MY_SET_VAR", "MY_MISSING_VAR"], { MY_SET_VAR: "ok" });
    assert.deepEqual(envRes.present, ["MY_SET_VAR"]);
    assert.deepEqual(envRes.missing, ["MY_MISSING_VAR"]);
  });

  it("appends prompt-versioned AI decisions and truncates long fields safely", () => {
    let log = appendAiDecision([], {
      id: "d-1",
      timestamp: "2026-12-26T00:00:00.000Z",
      kind: "copilot_query",
      mode: "deterministic_query",
      prompt_version: PROMPT_VERSIONS.copilot_query,
      duration_ms: 12.6,
      subject: "Q".repeat(200),
      cited_count: 2,
      requires_human_verification: false,
      summary: "S".repeat(400),
    });
    assert.equal(log.length, 1);
    assert.equal(log[0].duration_ms, 13);
    assert.equal(log[0].subject.length, 120);
    assert.equal(log[0].summary.length, 260);
    assert.equal(log[0].prompt_version, "copilot-safe-nlq-v2.3");
  });

  it("parses ISO YYYY-MM-DD dates accurately without reversing year/day", () => {
    const ocr = new OCREngine();
    const inv = ocr.parseInvoiceFromText(
      "INVOICE INV-ISO-2026\nVendor: Acme Industrial Supplies\nDate: 2026-12-20\nTotal: $1,500.00"
    );
    assert.equal(inv.invoice_number, "INV-ISO-2026");
    assert.equal(inv.invoice_date, "2026-12-20");
  });
});

