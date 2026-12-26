import {
  DEFAULT_TOLERANCES,
  ExceptionCategory,
  ExceptionSeverity,
  MatchStatus,
  createMatchException,
  createMatchResult,
  type Contract,
  type GoodsReceipt,
  type Invoice,
  type LineItem,
  type MatchException,
  type PurchaseOrder,
  type ThreeWayMatchResult,
  type ToleranceConfig,
} from "./models.js";
import { vendorSimilarity } from "./vendorEngine.js";

const FX_TO_USD: Record<string, number> = {
  USD: 1.0,
  EUR: 1.08,
  GBP: 1.27,
  INR: 0.012,
};

const UOM_TO_EA: Record<string, number> = {
  EA: 1,
  EACH: 1,
  PC: 1,
  PCS: 1,
  UNIT: 1,
  UNITS: 1,
  DZ: 12,
  DOZ: 12,
  DOZEN: 12,
  PAIR: 2,
  PR: 2,
};

function convertToUsd(amount: number, currency: string): number {
  const rate = FX_TO_USD[currency.toUpperCase()] ?? 1.0;
  return amount * rate;
}

function normalizedQuantity(li: LineItem): number {
  const factor = UOM_TO_EA[(li.uom || "EA").toUpperCase()];
  return factor ? li.quantity * factor : li.quantity;
}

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
 * 3-Way / 4-Way Matching Engine (Invoice x PO x Receipt x Contract)
 * Exception-first design with transparent scoring, fuzzy vendor matching, and tax/currency checks.
 */
export class ThreeWayMatchingEngine {
  public AMOUNT_TOLERANCE_PCT = DEFAULT_TOLERANCES.amount_tolerance_pct;
  public AMOUNT_TOLERANCE_ABS = DEFAULT_TOLERANCES.amount_tolerance_abs;
  public QTY_TOLERANCE = DEFAULT_TOLERANCES.qty_tolerance;
  public OCR_CONFIDENCE_THRESHOLD = DEFAULT_TOLERANCES.ocr_confidence_threshold;
  public TAX_TOLERANCE_PCT = DEFAULT_TOLERANCES.tax_tolerance_pct ?? 0.01;

  public getTolerances(): ToleranceConfig {
    return {
      amount_tolerance_pct: this.AMOUNT_TOLERANCE_PCT,
      amount_tolerance_abs: this.AMOUNT_TOLERANCE_ABS,
      qty_tolerance: this.QTY_TOLERANCE,
      ocr_confidence_threshold: this.OCR_CONFIDENCE_THRESHOLD,
      tax_tolerance_pct: this.TAX_TOLERANCE_PCT,
    };
  }

  public updateTolerances(config: Partial<ToleranceConfig>): ToleranceConfig {
    if (
      typeof config.amount_tolerance_pct === "number" &&
      Number.isFinite(config.amount_tolerance_pct)
    ) {
      this.AMOUNT_TOLERANCE_PCT = Math.max(0, Math.min(0.5, config.amount_tolerance_pct));
    }
    if (
      typeof config.amount_tolerance_abs === "number" &&
      Number.isFinite(config.amount_tolerance_abs)
    ) {
      this.AMOUNT_TOLERANCE_ABS = Math.max(0, Math.min(10000, config.amount_tolerance_abs));
    }
    if (typeof config.qty_tolerance === "number" && Number.isFinite(config.qty_tolerance)) {
      this.QTY_TOLERANCE = Math.max(0, Math.min(1000, config.qty_tolerance));
    }
    if (
      typeof config.ocr_confidence_threshold === "number" &&
      Number.isFinite(config.ocr_confidence_threshold)
    ) {
      this.OCR_CONFIDENCE_THRESHOLD = Math.max(
        0.1,
        Math.min(0.99, config.ocr_confidence_threshold)
      );
    }
    if (
      typeof config.tax_tolerance_pct === "number" &&
      Number.isFinite(config.tax_tolerance_pct)
    ) {
      this.TAX_TOLERANCE_PCT = Math.max(0, Math.min(0.2, config.tax_tolerance_pct));
    }
    return this.getTolerances();
  }

  public match(
    invoice: Invoice,
    purchaseOrder: PurchaseOrder | null = null,
    receipt: GoodsReceipt | null = null,
    knownInvoices: Invoice[] | null = null,
    contract: Contract | null = null,
    candidatePos: PurchaseOrder[] | null = null,
    allReceiptsForPo: GoodsReceipt[] | null = null
  ): ThreeWayMatchResult {
    const exceptions: MatchException[] = [];
    const matchedFields: Record<string, unknown> = {};
    const differences: Record<string, unknown> = {};
    const audit: string[] = [];
    const matchMode = contract ? "4-way" : "3-way";

    const receiptsList =
      allReceiptsForPo && allReceiptsForPo.length > 0
        ? allReceiptsForPo
        : receipt
          ? [receipt]
          : [];
    const primaryReceipt = receiptsList[0] ?? null;

    audit.push(`Started ${matchMode} match for invoice ${invoice.invoice_number}`);
    if (receiptsList.length > 1) {
      audit.push(
        `Aggregating ${receiptsList.length} receipts/deliveries: ${receiptsList.map((r) => r.receipt_number).join(", ")}`
      );
    }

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
    if (invoice.ocr_confidence < this.OCR_CONFIDENCE_THRESHOLD) {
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
          evidence: [
            `OCR confidence score: ${invoice.ocr_confidence}`,
            `Minimum threshold: ${Math.round(this.OCR_CONFIDENCE_THRESHOLD * 100)}%`,
          ],
          recommended_action:
            "Open original PDF and verify extracted values before matching decisions.",
          related_fields: ["ocr_confidence"],
          auto_resolvable: false,
        })
      );
      audit.push(`Low OCR confidence: ${invoice.ocr_confidence}`);
    }

    // 3. Tax & subtotal arithmetic verification (when subtotal + tax provided)
    if (invoice.subtotal > 0 && invoice.tax > 0 && invoice.total > 0) {
      const expectedTotal = invoice.subtotal + invoice.tax + (invoice.freight ?? 0);
      const diff = Math.abs(invoice.total - expectedTotal);
      if (diff > Math.max(this.AMOUNT_TOLERANCE_ABS, expectedTotal * this.TAX_TOLERANCE_PCT)) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.TAX_MISMATCH,
            severity: ExceptionSeverity.MEDIUM,
            title: "Subtotal + Tax Arithmetic Mismatch",
            explanation:
              `Extracted subtotal (${formatMoney(invoice.subtotal)}) + tax (${formatMoney(invoice.tax)}) ` +
              `does not equal invoice total (${formatMoney(invoice.total)}). Variance: ${formatMoney(diff)}.`,
            evidence: [
              `Subtotal: ${invoice.subtotal}`,
              `Tax: ${invoice.tax}`,
              `Stated total: ${invoice.total}`,
              `Expected total: ${expectedTotal.toFixed(2)}`,
            ],
            recommended_action:
              "Check for hidden freight/discount lines or OCR misreads on tax and total.",
            related_fields: ["subtotal", "tax", "total"],
          })
        );
        differences.tax = { expected: expectedTotal, stated: invoice.total, delta: diff };
      }
    }

    // 4. Missing PO
    let suggestedPoNumber: string | null = null;
    if (!purchaseOrder) {
      // Intelligent PO candidate identification (suggest only — never silently bind!)
      if (candidatePos && candidatePos.length > 0) {
        let bestCandidate: PurchaseOrder | null = null;
        let bestScore = 0;
        for (const cand of candidatePos) {
          const sim = vendorSimilarity(invoice.vendor_name, cand.vendor_name);
          const amtClose =
            cand.total > 0 && invoice.total > 0
              ? Math.abs(invoice.total - cand.total) / cand.total <= 0.1
              : false;
          const score = sim * 0.7 + (amtClose ? 0.3 : 0);
          if (sim >= 0.78 && score > bestScore) {
            bestScore = score;
            bestCandidate = cand;
          }
        }
        if (bestCandidate) {
          suggestedPoNumber = bestCandidate.po_number;
          differences.suggested_po = {
            po_number: bestCandidate.po_number,
            vendor_name: bestCandidate.vendor_name,
            total: bestCandidate.total,
            confidence: Math.round(bestScore * 100),
          };
          audit.push(
            `Suggested candidate PO ${bestCandidate.po_number} (${Math.round(bestScore * 100)}% match) for human review`
          );
        }
      }

      if (invoice.po_number) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.MISSING_PO,
            severity: ExceptionSeverity.HIGH,
            title: "Purchase Order Not Found",
            explanation:
              `Invoice references PO ${invoice.po_number}, but no matching open PO ` +
              "was located in the system." +
              (suggestedPoNumber ? ` Closest candidate PO: ${suggestedPoNumber}.` : ""),
            evidence: [
              `Invoice PO reference: ${invoice.po_number}`,
              ...(suggestedPoNumber ? [`Suggested PO candidate: ${suggestedPoNumber}`] : []),
            ],
            recommended_action: suggestedPoNumber
              ? `Verify whether this invoice belongs to ${suggestedPoNumber} before relinking.`
              : "Locate the PO or route for non-PO invoice approval process.",
            related_fields: ["po_number"],
            root_cause: "po_missing_or_maverick",
          })
        );
      } else {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.MISSING_PO,
            severity: ExceptionSeverity.MEDIUM,
            title: "No PO Reference on Invoice",
            explanation:
              "Invoice does not contain a purchase order number. Non-PO processing may be required." +
              (suggestedPoNumber ? ` Candidate PO ${suggestedPoNumber} matches vendor/amount.` : ""),
            evidence: [
              "No PO number extracted",
              ...(suggestedPoNumber ? [`Suggested PO candidate: ${suggestedPoNumber}`] : []),
            ],
            recommended_action: suggestedPoNumber
              ? `Verify if ${suggestedPoNumber} applies and update the invoice PO reference.`
              : "Confirm whether this is a valid non-PO invoice and apply policy.",
            related_fields: ["po_number"],
            root_cause: "po_missing_or_maverick",
          })
        );
      }
      audit.push("PO missing or unmatched");
    }

    // 5. Missing Receipt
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

    // 6. Header-level matches when PO present
    if (purchaseOrder) {
      // Currency check + indicative FX conversion
      if (invoice.currency.toUpperCase() !== purchaseOrder.currency.toUpperCase()) {
        const invUsd = convertToUsd(invoice.total, invoice.currency);
        const poUsd = convertToUsd(purchaseOrder.total, purchaseOrder.currency);
        const fxVariance = Math.abs(invUsd - poUsd);
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.CURRENCY_MISMATCH,
            severity: ExceptionSeverity.HIGH,
            title: "Invoice vs PO Currency Mismatch",
            explanation:
              `Invoice is billed in ${invoice.currency} while PO ${purchaseOrder.po_number} is in ${purchaseOrder.currency}. ` +
              `Indicative USD equivalent delta: $${formatMoney(fxVariance)} (ref FX rate only).`,
            evidence: [
              `Invoice: ${invoice.currency} ${formatMoney(invoice.total)} (~USD ${formatMoney(invUsd)})`,
              `PO: ${purchaseOrder.currency} ${formatMoney(purchaseOrder.total)} (~USD ${formatMoney(poUsd)})`,
            ],
            recommended_action:
              "Confirm FX conversion policy and verify vendor billing currency before approval.",
            related_fields: ["currency"],
            root_cause: "tax_or_fx_variance",
          })
        );
        differences.currency = {
          invoice: invoice.currency,
          po: purchaseOrder.currency,
          indicative_usd_invoice: Math.round(invUsd * 100) / 100,
          indicative_usd_po: Math.round(poUsd * 100) / 100,
        };
      }

      // Vendor (exact + fuzzy similarity!)
      const exactMatch =
        this.normalize(invoice.vendor_name) === this.normalize(purchaseOrder.vendor_name);
      if (!exactMatch) {
        const similarity = vendorSimilarity(invoice.vendor_name, purchaseOrder.vendor_name);
        if (similarity >= 0.85) {
          matchedFields.vendor_fuzzy_similarity = similarity;
          exceptions.push(
            createMatchException({
              category: ExceptionCategory.VENDOR_MISMATCH,
              severity: ExceptionSeverity.MEDIUM,
              title: "Minor Vendor Name Variation (Fuzzy Match)",
              explanation:
                `Invoice vendor '${invoice.vendor_name}' closely matches PO vendor '${purchaseOrder.vendor_name}' ` +
                `(${Math.round(similarity * 100)}% similarity). Verify legal entity name.`,
              evidence: [
                `Invoice vendor: ${invoice.vendor_name}`,
                `PO vendor: ${purchaseOrder.vendor_name}`,
                `Fuzzy similarity: ${Math.round(similarity * 100)}%`,
              ],
              recommended_action:
                "Confirm this is a formatting variation of the approved vendor, not a separate entity.",
              related_fields: ["vendor_name"],
            })
          );
          differences.vendor = {
            invoice: invoice.vendor_name,
            po: purchaseOrder.vendor_name,
            similarity,
          };
          audit.push(`Fuzzy vendor variation (${Math.round(similarity * 100)}%)`);
        } else {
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
            similarity,
          };
        }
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

      // Freight / shipping surcharge note if present on invoice and causes variance
      if ((invoice.freight ?? 0) > 0 && !this.amountWithinTolerance(invoice.total, purchaseOrder.total)) {
        const withoutFreight = invoice.total - (invoice.freight ?? 0);
        if (this.amountWithinTolerance(withoutFreight, purchaseOrder.total)) {
          audit.push(
            `Variance attributable to freight/shipping (${invoice.currency} ${formatMoney(invoice.freight ?? 0)})`
          );
          differences.freight = {
            amount: invoice.freight,
            note: "Invoice matches PO once freight/shipping is excluded",
          };
        }
      }

      // Cumulative / partial invoicing check across multiple invoices on the same PO
      if (knownInvoices && knownInvoices.length > 0 && purchaseOrder.total > 0) {
        const priorSamePo = knownInvoices.filter(
          (p) =>
            p.id !== invoice.id &&
            p.po_number &&
            p.po_number.toUpperCase() === purchaseOrder.po_number.toUpperCase() &&
            !(
              p.invoice_number === invoice.invoice_number &&
              Math.abs(p.total - invoice.total) < 0.01
            )
        );
        if (priorSamePo.length > 0) {
          const priorSum = priorSamePo.reduce((s, p) => s + p.total, 0);
          const cumulative = priorSum + invoice.total;
          matchedFields.cumulative_po_invoiced = Math.round(cumulative * 100) / 100;
          if (!this.amountWithinTolerance(cumulative, purchaseOrder.total) && cumulative > purchaseOrder.total) {
            exceptions.push(
              createMatchException({
                category: ExceptionCategory.AMOUNT_MISMATCH,
                severity: ExceptionSeverity.HIGH,
                title: "Cumulative Invoices Exceed PO Value",
                explanation:
                  `${priorSamePo.length + 1} invoices linked to ${purchaseOrder.po_number} total ` +
                  `${invoice.currency} ${formatMoney(cumulative)}, exceeding PO value ${purchaseOrder.currency} ${formatMoney(purchaseOrder.total)}.`,
                evidence: [
                  `Prior invoice(s): ${priorSamePo.map((p) => `${p.invoice_number} (${formatMoney(p.total)})`).join(", ")}`,
                  `Current invoice: ${formatMoney(invoice.total)}`,
                  `Cumulative total: ${formatMoney(cumulative)} vs PO ${formatMoney(purchaseOrder.total)}`,
                ],
                recommended_action:
                  "Verify partial billing schedule or request a PO change order before approving.",
                related_fields: ["total", "po_number"],
                root_cause: "partial_invoicing_overbill",
              })
            );
          } else {
            audit.push(
              `Partial invoicing tracked: cumulative ${formatMoney(cumulative)} / ${formatMoney(purchaseOrder.total)} on ${purchaseOrder.po_number}`
            );
          }
        }
      }

      // Line items comparison
      const lineExcs = this.compareLineItems(invoice.line_items, purchaseOrder.line_items, "PO");
      exceptions.push(...lineExcs);
    }

    // 7. Receipt-level checks (supports aggregated multiple partial deliveries!)
    if (receiptsList.length > 0 && purchaseOrder) {
      const invQty =
        invoice.line_items.reduce((sum, li) => sum + normalizedQuantity(li), 0) || 1.0;
      const recQty =
        receiptsList.reduce(
          (outer, rec) =>
            outer +
            (rec.line_items.reduce((sum, li) => sum + normalizedQuantity(li), 0) ||
              rec.total_received ||
              0),
          0
        ) || 0.0;

      if (receiptsList.length > 1) {
        matchedFields.aggregated_receipt_count = receiptsList.length;
        matchedFields.aggregated_receipt_qty = Math.round(recQty * 100) / 100;
      }

      // Check for unmapped UoM differences when both invoice and receipts carry line items
      const recItems = receiptsList.flatMap((r) => r.line_items);
      if (invoice.line_items.length > 0 && recItems.length > 0) {
        const invUoms = new Set(invoice.line_items.map((l) => (l.uom || "EA").toUpperCase()));
        const recUoms = new Set(recItems.map((l) => (l.uom || "EA").toUpperCase()));
        const hasUnknownInv = [...invUoms].some((u) => !(u in UOM_TO_EA));
        const hasUnknownRec = [...recUoms].some((u) => !(u in UOM_TO_EA));
        if ((hasUnknownInv || hasUnknownRec) && [...invUoms].join(",") !== [...recUoms].join(",")) {
          exceptions.push(
            createMatchException({
              category: ExceptionCategory.LINE_ITEM_MISMATCH,
              severity: ExceptionSeverity.MEDIUM,
              title: "Unit-of-Measure Conversion Required",
              explanation:
                `Invoice UoM (${[...invUoms].join(", ")}) differs from receipt UoM (${[...recUoms].join(", ")}) without a configured conversion factor.`,
              evidence: [
                `Invoice UoMs: ${[...invUoms].join(", ")}`,
                `Receipt UoMs: ${[...recUoms].join(", ")}`,
              ],
              recommended_action: "Confirm pack-size/UoM conversion factor with Receiving before approving.",
              related_fields: ["line_items"],
              root_cause: "uom_mismatch",
            })
          );
        }
      }

      if (invQty > recQty + this.QTY_TOLERANCE && recQty > 0) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.QUANTITY_MISMATCH,
            severity: ExceptionSeverity.HIGH,
            title: "Invoiced Quantity Exceeds Received",
            explanation:
              `Invoice quantity (${invQty.toFixed(1)}) exceeds total received quantity across ${receiptsList.length} receipt(s) (${recQty.toFixed(1)}). ` +
              "Risk of paying for unreceived goods.",
            evidence: [
              `Invoice qty (normalized): ${invQty}`,
              `Receipt qty (${receiptsList.map((r) => r.receipt_number).join(", ")}): ${recQty}`,
            ],
            recommended_action: "Hold payment until remaining delivery is confirmed or invoice is corrected.",
            related_fields: ["quantity"],
            root_cause: "unreceived_goods",
          })
        );
        differences.quantity = { invoice: invQty, receipt: recQty };
      }

      for (const rec of receiptsList) {
        if (rec.po_number.toUpperCase() !== purchaseOrder.po_number.toUpperCase()) {
          exceptions.push(
            createMatchException({
              category: ExceptionCategory.LINE_ITEM_MISMATCH,
              severity: ExceptionSeverity.MEDIUM,
              title: "Receipt PO Reference Mismatch",
              explanation: `Receipt ${rec.receipt_number} references PO ${rec.po_number} while matched PO is ${purchaseOrder.po_number}.`,
              evidence: [
                `Receipt PO: ${rec.po_number}`,
                `Matched PO: ${purchaseOrder.po_number}`,
              ],
              recommended_action: "Verify correct receipt linkage.",
              related_fields: ["po_number"],
            })
          );
        }
      }
    }

    // 8. 4-Way Contract check (when a linked Contract is provided)
    if (contract) {
      matchedFields.contract_number = contract.contract_number;
      if (contract.status === "expired" || invoice.invoice_date > contract.end_date) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.DATE_ANOMALY,
            severity: ExceptionSeverity.HIGH,
            title: "Invoice Outside Contract Term",
            explanation:
              `Contract ${contract.contract_number} (${contract.title}) expired on ${contract.end_date}, ` +
              `before invoice date ${invoice.invoice_date}.`,
            evidence: [
              `Contract: ${contract.contract_number}`,
              `End date: ${contract.end_date}`,
              `Invoice date: ${invoice.invoice_date}`,
            ],
            recommended_action:
              "Confirm contract renewal or route for executive exception approval.",
            related_fields: ["contract_number", "invoice_date"],
          })
        );
      }
      if (invoice.total > contract.max_value) {
        exceptions.push(
          createMatchException({
            category: ExceptionCategory.AMOUNT_MISMATCH,
            severity: ExceptionSeverity.HIGH,
            title: "Invoice Exceeds Contract Ceiling",
            explanation:
              `Invoice total ${invoice.currency} ${formatMoney(invoice.total)} exceeds ` +
              `contract ${contract.contract_number} ceiling (${contract.currency} ${formatMoney(contract.max_value)}).`,
            evidence: [
              `Invoice total: ${invoice.total}`,
              `Contract ceiling: ${contract.max_value}`,
            ],
            recommended_action:
              "Hold payment and request a contract amendment or procurement review.",
            related_fields: ["total", "contract_number"],
          })
        );
      }
      audit.push(`4-way contract check evaluated (${contract.contract_number})`);
    }

    // 9. Score & status
    const { score, status } = this.computeScoreAndStatus(
      exceptions,
      purchaseOrder !== null,
      primaryReceipt !== null
    );
    const requiresReview = status !== MatchStatus.PERFECT_MATCH;
    const summary = this.buildSummary(
      invoice,
      purchaseOrder,
      primaryReceipt,
      contract,
      exceptions,
      status,
      score
    );
    audit.push(`Match completed: status=${status}, score=${score.toFixed(1)}`);

    return createMatchResult({
      invoice_id: invoice.id,
      po_number: purchaseOrder ? purchaseOrder.po_number : invoice.po_number,
      receipt_number: primaryReceipt ? primaryReceipt.receipt_number : null,
      receipt_numbers: receiptsList.map((r) => r.receipt_number),
      contract_number: contract ? contract.contract_number : invoice.contract_number ?? null,
      suggested_po_number: suggestedPoNumber,
      match_mode: matchMode,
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
    contract: Contract | null,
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
    if (contract) {
      parts.push(`Contract ${contract.contract_number} verified (4-way).`);
    }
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
