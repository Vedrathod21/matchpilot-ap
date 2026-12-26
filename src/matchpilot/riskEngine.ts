import {
  ExceptionCategory,
  type ApprovalPolicy,
  type Invoice,
  type PurchaseOrder,
  type RiskAssessment,
  type RiskSignal,
  type ThreeWayMatchResult,
  type VendorProfile,
} from "./models.js";
import { vendorSimilarity } from "./vendorEngine.js";

/**
 * Deterministic Fraud & Financial Risk Intelligence Layer.
 * Clearly distinguishes anomaly alerts from confirmed findings.
 */
export function assessInvoiceRisk(params: {
  invoice: Invoice;
  matchResult: ThreeWayMatchResult;
  po: PurchaseOrder | null;
  priorInvoices: Invoice[];
  vendors: VendorProfile[];
  approvalPolicy: ApprovalPolicy;
}): RiskAssessment {
  const { invoice, matchResult, po, priorInvoices, vendors, approvalPolicy } = params;
  const signals: RiskSignal[] = [];

  // 1. Duplicate invoice (confirmed rule match)
  const hasDup = matchResult.exceptions.some(
    (e) => e.category === ExceptionCategory.DUPLICATE_INVOICE
  );
  if (hasDup) {
    signals.push({
      code: "DUP_EXACT",
      category: "Duplicate Payment Risk",
      severity: "critical",
      finding_type: "confirmed_finding",
      title: "Exact Duplicate Invoice Detected",
      explanation:
        "Invoice number, vendor, and total amount match an already-ingested record. Paying both creates immediate double-payment loss.",
      evidence: [
        `Invoice #: ${invoice.invoice_number}`,
        `Vendor: ${invoice.vendor_name}`,
        `Amount: ${invoice.currency} ${invoice.total.toFixed(2)}`,
      ],
      investigation_steps: [
        "Verify whether the vendor resent an unpaid copy or issued a duplicate bill.",
        "Confirm payment status of the original invoice before any action.",
        "Reject the duplicate copy with written vendor notification.",
      ],
      points: 60,
    });
  }

  // 2. Vendor mismatch / potential PO hijacking
  const vendorExc = matchResult.exceptions.find(
    (e) => e.category === ExceptionCategory.VENDOR_MISMATCH
  );
  if (vendorExc && po) {
    const sim = vendorSimilarity(invoice.vendor_name, po.vendor_name);
    signals.push({
      code: sim >= 0.65 ? "VENDOR_LOOKALIKE" : "VENDOR_HIJACK",
      category: "Vendor Identity Risk",
      severity: sim >= 0.65 ? "high" : "critical",
      finding_type: sim >= 0.65 ? "anomaly_alert" : "confirmed_finding",
      title:
        sim >= 0.65
          ? "Suspicious Vendor Name Variation"
          : "Unrecognized Vendor Billing Against Existing PO",
      explanation:
        sim >= 0.65
          ? `Invoice vendor '${invoice.vendor_name}' closely resembles PO vendor '${po.vendor_name}' (${Math.round(sim * 100)}% match). Could indicate a typo or impersonation attempt.`
          : `Invoice vendor '${invoice.vendor_name}' does not match PO vendor '${po.vendor_name}'. High risk of misdirected billing or vendor impersonation.`,
      evidence: [
        `Invoice vendor: ${invoice.vendor_name}`,
        `PO vendor: ${po.vendor_name}`,
        `Name similarity: ${Math.round(sim * 100)}%`,
      ],
      investigation_steps: [
        "Call vendor using the verified contact on file (never the phone number on the invoice).",
        "Verify remittance banking instructions against the Vendor Master.",
        "Confirm with Procurement whether the PO was reassigned.",
      ],
      points: sim >= 0.65 ? 35 : 55,
    });
  }

  // 3. Unusual invoice amount vs vendor historical average
  const vendorHistory = priorInvoices.filter(
    (p) =>
      p.id !== invoice.id &&
      p.total > 0 &&
      vendorSimilarity(p.vendor_name, invoice.vendor_name) >= 0.8
  );
  if (vendorHistory.length >= 2 && invoice.total > 0) {
    const avg = vendorHistory.reduce((s, p) => s + p.total, 0) / vendorHistory.length;
    if (avg > 0 && invoice.total > avg * 2.2) {
      signals.push({
        code: "AMOUNT_SPIKE",
        category: "Spend Anomaly",
        severity: "high",
        finding_type: "anomaly_alert",
        title: "Unusual Invoice Amount Spike",
        explanation: `Amount (${invoice.currency} ${invoice.total.toFixed(2)}) is ${(invoice.total / avg).toFixed(1)}× higher than this vendor's historical average (${invoice.currency} ${avg.toFixed(2)}).`,
        evidence: [
          `Current total: ${invoice.total.toFixed(2)}`,
          `Historical avg (${vendorHistory.length} invoices): ${avg.toFixed(2)}`,
        ],
        investigation_steps: [
          "Inspect line items for unit-price changes or duplicated rows.",
          "Check if this covers multiple consolidated deliveries.",
        ],
        points: 25,
      });
    }
  }

  // 4. Split-invoice threshold evasion (multiple invoices just under manager threshold)
  const threshold = approvalPolicy.manager_threshold;
  const nearThreshold = invoice.total >= threshold * 0.7 && invoice.total < threshold;
  if (nearThreshold && vendorHistory.length > 0) {
    const invTime = Date.parse(invoice.invoice_date) || Date.now();
    const recentSiblings = vendorHistory.filter((p) => {
      const pTime = Date.parse(p.invoice_date) || 0;
      const daysApart = Math.abs(invTime - pTime) / (1000 * 60 * 60 * 24);
      return daysApart <= 14 && p.total >= threshold * 0.7 && p.total < threshold;
    });
    if (recentSiblings.length >= 1) {
      const combined =
        invoice.total + recentSiblings.reduce((sum, p) => sum + p.total, 0);
      signals.push({
        code: "THRESHOLD_SPLIT",
        category: "Policy Evasion Indicator",
        severity: "high",
        finding_type: "anomaly_alert",
        title: "Potential Split-Invoice Threshold Evasion",
        explanation: `Found ${recentSiblings.length + 1} invoices from ${invoice.vendor_name} within 14 days individually below the $${threshold.toLocaleString()} approval limit, totaling ${invoice.currency} ${combined.toFixed(2)}.`,
        evidence: [
          `Approval threshold: $${threshold.toLocaleString()}`,
          `Recent related invoice(s): ${recentSiblings.map((r) => r.invoice_number).join(", ")}`,
        ],
        investigation_steps: [
          "Review whether purchases were split to bypass multi-level approval.",
          "Route combined spend through Department Manager review.",
        ],
        points: 30,
      });
    }
  }

  // 5. Vendor bank detail change / mismatch vs Vendor Master
  const matchedVendor = vendors.find(
    (v) => vendorSimilarity(v.name, invoice.vendor_name) >= 0.85
  );
  if (matchedVendor && invoice.bank_account_hint) {
    const hintTail = invoice.bank_account_hint.replace(/\D/g, "").slice(-4);
    const masterTail = matchedVendor.bank_account_masked.replace(/\D/g, "").slice(-4);
    if (hintTail.length === 4 && masterTail.length === 4 && hintTail !== masterTail) {
      signals.push({
        code: "BANK_MISMATCH",
        category: "Payment Diversion Risk",
        severity: "critical",
        finding_type: "anomaly_alert",
        title: "Remittance Bank Account Differs from Vendor Master",
        explanation: `Invoice references an account ending in •••• ${hintTail}, whereas the verified vendor profile shows •••• ${masterTail}.`,
        evidence: [
          `Invoice bank ending: •••• ${hintTail}`,
          `Vendor master ending: •••• ${masterTail}`,
        ],
        investigation_steps: [
          "Place payment on immediate hold.",
          "Verify bank change via independent out-of-band callback to known vendor contact.",
          "Update Vendor Master only after documented Treasury sign-off.",
        ],
        points: 50,
      });
    }
  }

  // 6. Unexpected tax variance or abnormal tax rate
  if (invoice.subtotal > 0 && invoice.tax > 0) {
    const rate = invoice.tax / invoice.subtotal;
    if (rate > 0.25) {
      signals.push({
        code: "TAX_RATE_ANOMALY",
        category: "Tax & Compliance",
        severity: "medium",
        finding_type: "anomaly_alert",
        title: "Abnormal Effective Tax Rate",
        explanation: `Extracted tax (${invoice.currency} ${invoice.tax.toFixed(2)}) equals ${(rate * 100).toFixed(1)}% of subtotal, exceeding typical 0–25% ranges.`,
        evidence: [
          `Subtotal: ${invoice.subtotal.toFixed(2)}`,
          `Tax: ${invoice.tax.toFixed(2)} (${(rate * 100).toFixed(1)}%)`,
        ],
        investigation_steps: [
          "Confirm tax code and jurisdiction on the original PDF.",
          "Verify OCR did not misread a shipping/freight line as tax.",
        ],
        points: 15,
      });
    }
  }

  // 7. Unverified or flagged vendor profile
  if (matchedVendor && matchedVendor.verification_status === "flagged") {
    signals.push({
      code: "VENDOR_FLAGGED",
      category: "Vendor Risk Profile",
      severity: "high",
      finding_type: "confirmed_finding",
      title: "Vendor Marked as Flagged in Master",
      explanation: `Vendor '${matchedVendor.name}' is currently flagged for compliance or audit review.`,
      evidence: [`Vendor status: Flagged`, `Notes: ${matchedVendor.notes || "Pending review"}`],
      investigation_steps: [
        "Confirm vendor compliance clearance before approving payment.",
      ],
      points: 30,
    });
  }

  // 8. Low OCR + missing PO compounding risk
  if (invoice.ocr_confidence < 0.55 && !po) {
    signals.push({
      code: "LOW_OCR_NO_PO",
      category: "Document Integrity",
      severity: "medium",
      finding_type: "anomaly_alert",
      title: "Unverified Scan Without PO Reference",
      explanation:
        "Document extraction confidence is below 55% and no PO links the charge. High risk of manual keying errors or unauthorized billing.",
      evidence: [
        `OCR confidence: ${Math.round(invoice.ocr_confidence * 100)}%`,
        "PO reference: Missing",
      ],
      investigation_steps: [
        "Inspect the original scan side-by-side and verify every field before matching.",
        "Confirm valid non-PO approval policy with the budget owner.",
      ],
      points: 20,
    });
  }

  // 9. Near-duplicate invoice (same vendor + nearly identical amount within 14 days, different invoice #)
  if (!hasDup && invoice.total > 0 && vendorHistory.length > 0) {
    const invTime = Date.parse(invoice.invoice_date) || Date.now();
    const nearDup = vendorHistory.find((p) => {
      if (p.invoice_number === invoice.invoice_number) return false;
      const pTime = Date.parse(p.invoice_date) || 0;
      const daysApart = Math.abs(invTime - pTime) / (1000 * 60 * 60 * 24);
      const amtDiff = Math.abs(p.total - invoice.total) / Math.max(invoice.total, 1);
      return daysApart <= 14 && amtDiff <= 0.01;
    });
    if (nearDup) {
      signals.push({
        code: "NEAR_DUPLICATE",
        category: "Duplicate Payment Risk",
        severity: "high",
        finding_type: "anomaly_alert",
        title: "Near-Duplicate Invoice (Different Number)",
        explanation: `Amount (${invoice.currency} ${invoice.total.toFixed(2)}) matches prior invoice ${nearDup.invoice_number} from ${nearDup.vendor_name} within 14 days despite a different invoice number.`,
        evidence: [
          `Current: ${invoice.invoice_number} (${invoice.invoice_date})`,
          `Prior: ${nearDup.invoice_number} (${nearDup.invoice_date})`,
          `Matched amount: ${invoice.total.toFixed(2)}`,
        ],
        investigation_steps: [
          "Compare line-item descriptions and delivery dates against the prior invoice.",
          "Confirm whether this is a recurring fixed charge or accidental re-submission with a suffix.",
        ],
        points: 35,
      });
    }
  }

  // 10. Invoice number anomalies (generic, sequential junk, or test IDs)
  if (
    /^(?:0+|1|00?1|100|1234|test[-_]?|demo[-_]?)/i.test(invoice.invoice_number.trim()) &&
    !/^INV-/i.test(invoice.invoice_number.trim())
  ) {
    signals.push({
      code: "INVOICE_NUM_ANOMALY",
      category: "Document Integrity",
      severity: "low",
      finding_type: "anomaly_alert",
      title: "Unusual / Generic Invoice Number Pattern",
      explanation: `Invoice identifier '${invoice.invoice_number}' matches a generic, test, or overly simple sequence pattern.`,
      evidence: [`Invoice #: ${invoice.invoice_number}`],
      investigation_steps: [
        "Verify vendor billing sequence on historical invoices or the original PDF.",
      ],
      points: 10,
    });
  }

  // 11. Unusual vendor invoice frequency burst (3+ invoices within 7 days)
  if (vendorHistory.length >= 2) {
    const invTime = Date.parse(invoice.invoice_date) || Date.now();
    const recentBurst = vendorHistory.filter((p) => {
      const pTime = Date.parse(p.invoice_date) || 0;
      const daysApart = Math.abs(invTime - pTime) / (1000 * 60 * 60 * 24);
      return daysApart <= 7;
    });
    if (recentBurst.length >= 2) {
      signals.push({
        code: "FREQUENCY_BURST",
        category: "Spend Anomaly",
        severity: "medium",
        finding_type: "anomaly_alert",
        title: "Unusual Invoice Frequency Burst",
        explanation: `${recentBurst.length + 1} invoices received from ${invoice.vendor_name} within a 7-day window.`,
        evidence: [
          `Related invoices: ${recentBurst.map((r) => r.invoice_number).slice(0, 5).join(", ")}`,
        ],
        investigation_steps: [
          "Confirm whether multiple shipments were legitimately billed separately.",
          "Check for split billing or automated resubmission loops.",
        ],
        points: 20,
      });
    }
  }

  // 12. PO date manipulation indicator (invoice dated prior to PO creation)
  if (po && invoice.invoice_date && po.order_date && invoice.invoice_date < po.order_date) {
    signals.push({
      code: "PO_DATE_MANIPULATION",
      category: "PO Control Breach",
      severity: "high",
      finding_type: "anomaly_alert",
      title: "Invoice Dated Before Purchase Order",
      explanation: `Invoice date (${invoice.invoice_date}) precedes PO ${po.po_number} order date (${po.order_date}), indicating possible backdated PO creation or maverick spend.`,
      evidence: [
        `Invoice date: ${invoice.invoice_date}`,
        `PO ${po.po_number} date: ${po.order_date}`,
      ],
      investigation_steps: [
        "Confirm pre-approval authorization with Procurement and the budget owner.",
        "Document exception reason before clearing payment hold.",
      ],
      points: 25,
    });
  }

  const rawScore = signals.reduce((sum, s) => sum + s.points, 0);
  const score = Math.min(100, rawScore);
  const level: RiskAssessment["level"] =
    score >= 55 ? "critical" : score >= 30 ? "elevated" : score >= 15 ? "moderate" : "low";

  const confirmedCount = signals.filter((s) => s.finding_type === "confirmed_finding").length;
  const anomalyCount = signals.filter((s) => s.finding_type === "anomaly_alert").length;

  let findingSummary = "No fraud or anomaly risk indicators detected.";
  if (signals.length > 0) {
    const parts: string[] = [];
    if (confirmedCount > 0) parts.push(`${confirmedCount} confirmed finding(s)`);
    if (anomalyCount > 0) parts.push(`${anomalyCount} anomaly alert(s)`);
    findingSummary = `${parts.join(" and ")} flagged — human verification required.`;
  }

  return {
    score,
    level,
    finding_summary: findingSummary,
    signals,
  };
}
