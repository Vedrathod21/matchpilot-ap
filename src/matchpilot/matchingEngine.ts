import {
  ExceptionCategory,
  ExceptionSeverity,
  MatchStatus,
  createMatchException,
  createMatchResult,
  type GoodsReceipt,
  type Invoice,
  type LineItem,
  type MatchException,
  type PurchaseOrder,
  type ThreeWayMatchResult,
} from "./models.js";

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function titleCaseStatus(status: MatchStatus): string {
  return status
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * 3-Way Matching Engine (Invoice x PO x Receipt)
 * Exception-first design with transparent scoring and evidence.
 */
export class ThreeWayMatchingEngine {
  public readonly AMOUNT_TOLERANCE_PCT = 0.02; // 2%
  public readonly AMOUNT_TOLERANCE_ABS = 1.0; // $1
  public readonly QTY_TOLERANCE = 0.01;

  public match(
    invoice: Invoice,
    purchaseOrder: PurchaseOrder | null = null,
    receipt: GoodsReceipt | null = null,
    knownInvoices: Invoice[] | null = null
  ): ThreeWayMatchResult {
    const exceptions: MatchException[] = [];
    const matchedFields: Record<string, unknown> = {};
    const differences: Record<string, unknown> = {};
    const audit: string[] = [];

    audit.push(`Started 3-way match for invoice ${invoice.invoice_number}`);

    // 1. Duplicate detection
    if (knownInvoices && knownInvoices.length > 0) {
      for (const prev of knownInvoices) {
        if (
          prev.invoice_number === invoice.invoice_number &&
          prev.vendor_name.toLowerCase() === invoice.vendor_name.toLowerCase() &&
          Math.abs(prev.total - invoice.total) < 0.01
        ) {
          exceptions.push(
            createMatchException({
              category: ExceptionCategory.DUPLICATE_INVOICE,
              severity: ExceptionSeverity.CRITICAL,
              title: "Potential Duplicate Invoice",
              explanation:
                `Invoice ${invoice.invoice_number} from ${invoice.vendor_name} ` +
                `for ${invoice.currency} ${invoice.total.toFixed(2)} appears to match a previously ` +
                `processed invoice (ID: ${prev.id}).`,
              evidence: [
                `Matching invoice number: ${invoice.invoice_number}`,
                `Matching vendor: ${invoice.vendor_name}`,
                `Matching amount: ${invoice.total}`,
              ],
              recommended_action:
                "Reject or investigate for duplicate payment risk. Do not approve without verification.",
              related_fields: ["invoice_number", "vendor_name", "total"],
              auto_resolvable: false,
            })
          );
          audit.push("Duplicate invoice signal raised");
        }
      }
    }

    // 2. OCR confidence
    if (invoice.ocr_confidence < 0.75) {
      exceptions.push(
        createMatchException({
          category: ExceptionCategory.OCR_LOW_CONFIDENCE,
          severity:
            invoice.ocr_confidence < 0.55
              ? ExceptionSeverity.HIGH
              : ExceptionSeverity.MEDIUM,
          title: "Low OCR / Extraction Confidence",
          explanation:
            `Document extraction confidence is ${Math.round(invoice.ocr_confidence * 100)}%. ` +
            "Critical fields may be incomplete or incorrect. Manual review of source PDF recommended.",
          evidence: [`OCR confidence score: ${invoice.ocr_confidence}`],
          recommended_action:
            "Open original PDF and verify extracted values before matching decisions.",
          related_fields: ["ocr_confidence"],
          auto_resolvable: false,
        })
      );
      audit.push(`Low OCR confidence: ${invoice.ocr_confidence}`);
    }

    // 3. Missing PO
    if (!purchaseOrder) {
      if (invoice.po_number) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.MISSING_PO,
            severity: ExceptionSeverity.HIGH,
            title: "Purchase Order Not Found",
            explanation:
              `Invoice references PO ${invoice.po_number}, but no matching open PO ` +
              "was located in the system.",
            evidence: [`Invoice PO reference: ${invoice.po_number}`],
            recommended_action:
              "Locate the PO or route for non-PO invoice approval process.",
            related_fields: ["po_number"],
          })
        );
      } else {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.MISSING_PO,
            severity: ExceptionSeverity.MEDIUM,
            title: "No PO Reference on Invoice",
            explanation:
              "Invoice does not contain a purchase order number. Non-PO processing may be required.",
            evidence: ["No PO number extracted"],
            recommended_action:
              "Confirm whether this is a valid non-PO invoice and apply policy.",
            related_fields: ["po_number"],
          })
        );
      }
      audit.push("PO missing or unmatched");
    }

    // 4. Missing Receipt
    if (purchaseOrder && !receipt) {
      exceptions.push(
        createMatchException({
          category: ExceptionCategory.MISSING_RECEIPT,
          severity: ExceptionSeverity.HIGH,
          title: "Goods Receipt Not Found",
          explanation:
            `PO ${purchaseOrder.po_number} exists, but no goods receipt has been recorded. ` +
            "3-way match cannot be completed.",
          evidence: [`PO: ${purchaseOrder.po_number}`, "Receipt: not found"],
          recommended_action:
            "Confirm goods/services receipt or put invoice on hold pending receipt.",
          related_fields: ["receipt"],
        })
      );
      audit.push("Receipt missing");
    }

    // 5. Header-level matches when PO present
    if (purchaseOrder) {
      // Vendor
      if (this.normalize(invoice.vendor_name) !== this.normalize(purchaseOrder.vendor_name)) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.VENDOR_MISMATCH,
            severity: ExceptionSeverity.CRITICAL,
            title: "Vendor Name Mismatch",
            explanation:
              `Invoice vendor '${invoice.vendor_name}' does not match ` +
              `PO vendor '${purchaseOrder.vendor_name}'.`,
            evidence: [
              `Invoice vendor: ${invoice.vendor_name}`,
              `PO vendor: ${purchaseOrder.vendor_name}`,
            ],
            recommended_action:
              "Verify correct vendor and PO association. Possible wrong PO or fraud signal.",
            related_fields: ["vendor_name"],
          })
        );
        differences.vendor = {
          invoice: invoice.vendor_name,
          po: purchaseOrder.vendor_name,
        };
      } else {
        matchedFields.vendor_name = invoice.vendor_name;
      }

      // Amount
      const invTotal = invoice.total;
      const poTotal = purchaseOrder.total;
      if (!this.amountWithinTolerance(invTotal, poTotal)) {
        const pct = (Math.abs(invTotal - poTotal) / Math.max(poTotal, 0.01)) * 100;
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.AMOUNT_MISMATCH,
            severity: pct > 5 ? ExceptionSeverity.HIGH : ExceptionSeverity.MEDIUM,
            title: "Invoice vs PO Amount Mismatch",
            explanation:
              `Invoice total ${invoice.currency} ${formatMoney(invTotal)} differs from ` +
              `PO total ${purchaseOrder.currency} ${formatMoney(poTotal)} ` +
              `(difference: ${formatMoney(Math.abs(invTotal - poTotal))}, ${pct.toFixed(1)}%).`,
            evidence: [
              `Invoice total: ${invTotal}`,
              `PO total: ${poTotal}`,
              `Tolerance: ${Math.round(this.AMOUNT_TOLERANCE_PCT * 100)}% or $${this.AMOUNT_TOLERANCE_ABS.toFixed(1)}`,
            ],
            recommended_action:
              "Investigate price/quantity changes, freight, tax, or partial invoicing.",
            related_fields: ["total"],
          })
        );
        differences.amount = {
          invoice: invTotal,
          po: poTotal,
          delta: invTotal - poTotal,
        };
      } else {
        matchedFields.total = invTotal;
        audit.push("Amount within tolerance");
      }

      // Line items comparison
      const lineExcs = this.compareLineItems(invoice.line_items, purchaseOrder.line_items, "PO");
      exceptions.push(...lineExcs);
    }

    // 6. Receipt-level checks
    if (receipt && purchaseOrder) {
      const invQty = invoice.line_items.reduce((sum, li) => sum + li.quantity, 0) || 1.0;
      const recQty =
        receipt.line_items.reduce((sum, li) => sum + li.quantity, 0) ||
        receipt.total_received ||
        0.0;

      if (invQty > recQty + this.QTY_TOLERANCE && recQty > 0) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.QUANTITY_MISMATCH,
            severity: ExceptionSeverity.HIGH,
            title: "Invoiced Quantity Exceeds Received",
            explanation:
              `Invoice quantity (${invQty.toFixed(1)}) exceeds goods receipt quantity (${recQty.toFixed(1)}). ` +
              "Risk of paying for unreceived goods.",
            evidence: [`Invoice qty: ${invQty}`, `Receipt qty: ${recQty}`],
            recommended_action: "Hold payment until receipt is confirmed or corrected.",
            related_fields: ["quantity"],
          })
        );
        differences.quantity = { invoice: invQty, receipt: recQty };
      }

      if (receipt.po_number !== purchaseOrder.po_number) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.LINE_ITEM_MISMATCH,
            severity: ExceptionSeverity.MEDIUM,
            title: "Receipt PO Reference Mismatch",
            explanation: `Receipt references PO ${receipt.po_number} while matched PO is ${purchaseOrder.po_number}.`,
            evidence: [
              `Receipt PO: ${receipt.po_number}`,
              `Matched PO: ${purchaseOrder.po_number}`,
            ],
            recommended_action: "Verify correct receipt linkage.",
            related_fields: ["po_number"],
          })
        );
      }
    }

    // 7. Score & status
    const { score, status } = this.computeScoreAndStatus(
      exceptions,
      purchaseOrder !== null,
      receipt !== null
    );
    const requiresReview = status !== MatchStatus.PERFECT_MATCH;
    const summary = this.buildSummary(
      invoice,
      purchaseOrder,
      receipt,
      exceptions,
      status,
      score
    );
    audit.push(`Match completed: status=${status}, score=${score.toFixed(1)}`);

    return createMatchResult({
      invoice_id: invoice.id,
      po_number: purchaseOrder ? purchaseOrder.po_number : invoice.po_number,
      receipt_number: receipt ? receipt.receipt_number : null,
      status,
      overall_score: score,
      exceptions,
      matched_fields: matchedFields,
      differences,
      explanation_summary: summary,
      requires_human_review: requiresReview,
      audit_trail: audit,
    });
  }

  private normalize(s: string): string {
    return s ? s.toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  }

  private amountWithinTolerance(a: number, b: number): boolean {
    if (Math.abs(a - b) <= this.AMOUNT_TOLERANCE_ABS) {
      return true;
    }
    if (b === 0) {
      return Math.abs(a) <= this.AMOUNT_TOLERANCE_ABS;
    }
    return Math.abs(a - b) / Math.abs(b) <= this.AMOUNT_TOLERANCE_PCT;
  }

  private compareLineItems(
    invItems: LineItem[],
    refItems: LineItem[],
    refLabel: string
  ): MatchException[] {
    const exceptions: MatchException[] = [];
    if (invItems.length === 0 || refItems.length === 0) {
      return exceptions;
    }

    const invAmt = invItems.reduce((sum, i) => sum + i.amount, 0);
    const refAmt = refItems.reduce((sum, i) => sum + i.amount, 0);
    if (invAmt && refAmt && !this.amountWithinTolerance(invAmt, refAmt)) {
      exceptions.push(
        createMatchException({
          category: ExceptionCategory.LINE_ITEM_MISMATCH,
          severity: ExceptionSeverity.MEDIUM,
          title: `Line Item Total vs ${refLabel} Mismatch`,
          explanation:
            `Sum of invoice line amounts (${formatMoney(invAmt)}) differs from ` +
            `${refLabel} line total (${formatMoney(refAmt)}).`,
          evidence: [
            `Invoice lines total: ${invAmt}`,
            `${refLabel} lines total: ${refAmt}`,
          ],
          recommended_action: "Review individual line items for price or quantity variances.",
          related_fields: ["line_items"],
        })
      );
    }
    return exceptions;
  }

  private computeScoreAndStatus(
    exceptions: MatchException[],
    hasPo: boolean,
    hasReceipt: boolean
  ): { score: number; status: MatchStatus } {
    if (exceptions.length === 0) {
      if (hasPo && hasReceipt) {
        return { score: 100.0, status: MatchStatus.PERFECT_MATCH };
      }
      if (hasPo) {
        return { score: 85.0, status: MatchStatus.PARTIAL_MATCH };
      }
      return { score: 70.0, status: MatchStatus.PENDING_REVIEW };
    }

    const critical = exceptions.filter((e) => e.severity === ExceptionSeverity.CRITICAL).length;
    const high = exceptions.filter((e) => e.severity === ExceptionSeverity.HIGH).length;

    let score: number;
    let status: MatchStatus;

    if (critical > 0) {
      score = Math.max(10.0, 40.0 - critical * 15);
      status = MatchStatus.EXCEPTION;
    } else if (high > 0) {
      score = Math.max(30.0, 65.0 - high * 10);
      status = high >= 2 ? MatchStatus.MISMATCH : MatchStatus.PARTIAL_MATCH;
    } else {
      score = Math.max(50.0, 80.0 - exceptions.length * 5);
      status = MatchStatus.PARTIAL_MATCH;
    }

    if (exceptions.some((e) => e.category === ExceptionCategory.DUPLICATE_INVOICE)) {
      status = MatchStatus.DUPLICATE_SUSPECT;
      score = Math.min(score, 25.0);
    }

    return { score: Math.round(score * 10) / 10, status };
  }

  private buildSummary(
    invoice: Invoice,
    po: PurchaseOrder | null,
    receipt: GoodsReceipt | null,
    exceptions: MatchException[],
    status: MatchStatus,
    score: number
  ): string {
    const parts: string[] = [
      `Invoice ${invoice.invoice_number} from ${invoice.vendor_name} (${invoice.currency} ${formatMoney(invoice.total)}).`,
    ];

    parts.push(po ? `Linked to PO ${po.po_number}.` : "No matching PO found.");
    parts.push(
      receipt ? `Receipt ${receipt.receipt_number} present.` : "No goods receipt recorded."
    );
    parts.push(`Match status: ${titleCaseStatus(status)} (score ${score.toFixed(1)}/100).`);

    if (exceptions.length > 0) {
      const crit = exceptions.filter(
        (e) =>
          e.severity === ExceptionSeverity.CRITICAL ||
          e.severity === ExceptionSeverity.HIGH
      );
      if (crit.length > 0) {
        parts.push(
          `${crit.length} high/critical exception(s) require attention: ` +
            crit
              .slice(0, 3)
              .map((e) => e.title)
              .join("; ")
        );
      } else {
        parts.push(`${exceptions.length} lower-severity exception(s) noted.`);
      }
    } else {
      parts.push("No material exceptions detected.");
    }

    return parts.join(" ");
  }
}
