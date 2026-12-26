"""
3-Way Matching Engine (Invoice × PO × Receipt)
Exception-first design with transparent scoring and evidence.
"""

from __future__ import annotations

from typing import Optional
from datetime import date

from .models import (
    Invoice,
    PurchaseOrder,
    GoodsReceipt,
    ThreeWayMatchResult,
    MatchException,
    MatchStatus,
    ExceptionCategory,
    ExceptionSeverity,
    LineItem,
)


class ThreeWayMatchingEngine:
    """
    Performs classic 3-way match with explicit exception generation
    and human-readable explanations.
    """

    # Tolerances
    AMOUNT_TOLERANCE_PCT = 0.02  # 2%
    AMOUNT_TOLERANCE_ABS = 1.00  # $1
    QTY_TOLERANCE = 0.01

    def match(
        self,
        invoice: Invoice,
        purchase_order: Optional[PurchaseOrder] = None,
        receipt: Optional[GoodsReceipt] = None,
        known_invoices: Optional[list[Invoice]] = None,
    ) -> ThreeWayMatchResult:
        exceptions: list[MatchException] = []
        matched_fields: dict = {}
        differences: dict = {}
        audit: list[str] = []

        audit.append(f"Started 3-way match for invoice {invoice.invoice_number}")

        # 1. Duplicate detection
        if known_invoices:
            for prev in known_invoices:
                if (
                    prev.invoice_number == invoice.invoice_number
                    and prev.vendor_name.lower() == invoice.vendor_name.lower()
                    and abs(prev.total - invoice.total) < 0.01
                ):
                    exceptions.append(
                        MatchException(
                            category=ExceptionCategory.DUPLICATE_INVOICE,
                            severity=ExceptionSeverity.CRITICAL,
                            title="Potential Duplicate Invoice",
                            explanation=(
                                f"Invoice {invoice.invoice_number} from {invoice.vendor_name} "
                                f"for {invoice.currency} {invoice.total:.2f} appears to match a previously "
                                f"processed invoice (ID: {prev.id})."
                            ),
                            evidence=[
                                f"Matching invoice number: {invoice.invoice_number}",
                                f"Matching vendor: {invoice.vendor_name}",
                                f"Matching amount: {invoice.total}",
                            ],
                            recommended_action="Reject or investigate for duplicate payment risk. Do not approve without verification.",
                            related_fields=["invoice_number", "vendor_name", "total"],
                            auto_resolvable=False,
                        )
                    )
                    audit.append("Duplicate invoice signal raised")

        # 2. OCR confidence
        if invoice.ocr_confidence < 0.75:
            exceptions.append(
                MatchException(
                    category=ExceptionCategory.OCR_LOW_CONFIDENCE,
                    severity=ExceptionSeverity.HIGH if invoice.ocr_confidence < 0.55 else ExceptionSeverity.MEDIUM,
                    title="Low OCR / Extraction Confidence",
                    explanation=(
                        f"Document extraction confidence is {invoice.ocr_confidence:.0%}. "
                        "Critical fields may be incomplete or incorrect. Manual review of source PDF recommended."
                    ),
                    evidence=[f"OCR confidence score: {invoice.ocr_confidence}"],
                    recommended_action="Open original PDF and verify extracted values before matching decisions.",
                    related_fields=["ocr_confidence"],
                    auto_resolvable=False,
                )
            )
            audit.append(f"Low OCR confidence: {invoice.ocr_confidence}")

        # 3. Missing PO
        if not purchase_order:
            if invoice.po_number:
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.MISSING_PO,
                        severity=ExceptionSeverity.HIGH,
                        title="Purchase Order Not Found",
                        explanation=(
                            f"Invoice references PO {invoice.po_number}, but no matching open PO "
                            "was located in the system."
                        ),
                        evidence=[f"Invoice PO reference: {invoice.po_number}"],
                        recommended_action="Locate the PO or route for non-PO invoice approval process.",
                        related_fields=["po_number"],
                    )
                )
            else:
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.MISSING_PO,
                        severity=ExceptionSeverity.MEDIUM,
                        title="No PO Reference on Invoice",
                        explanation="Invoice does not contain a purchase order number. Non-PO processing may be required.",
                        evidence=["No PO number extracted"],
                        recommended_action="Confirm whether this is a valid non-PO invoice and apply policy.",
                        related_fields=["po_number"],
                    )
                )
            audit.append("PO missing or unmatched")

        # 4. Missing Receipt
        if purchase_order and not receipt:
            exceptions.append(
                MatchException(
                    category=ExceptionCategory.MISSING_RECEIPT,
                    severity=ExceptionSeverity.HIGH,
                    title="Goods Receipt Not Found",
                    explanation=(
                        f"PO {purchase_order.po_number} exists, but no goods receipt has been recorded. "
                        "3-way match cannot be completed."
                    ),
                    evidence=[f"PO: {purchase_order.po_number}", "Receipt: not found"],
                    recommended_action="Confirm goods/services receipt or put invoice on hold pending receipt.",
                    related_fields=["receipt"],
                )
            )
            audit.append("Receipt missing")

        # 5. Header-level matches when PO present
        if purchase_order:
            # Vendor
            if self._normalize(invoice.vendor_name) != self._normalize(purchase_order.vendor_name):
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.VENDOR_MISMATCH,
                        severity=ExceptionSeverity.CRITICAL,
                        title="Vendor Name Mismatch",
                        explanation=(
                            f"Invoice vendor '{invoice.vendor_name}' does not match "
                            f"PO vendor '{purchase_order.vendor_name}'."
                        ),
                        evidence=[
                            f"Invoice vendor: {invoice.vendor_name}",
                            f"PO vendor: {purchase_order.vendor_name}",
                        ],
                        recommended_action="Verify correct vendor and PO association. Possible wrong PO or fraud signal.",
                        related_fields=["vendor_name"],
                    )
                )
                differences["vendor"] = {
                    "invoice": invoice.vendor_name,
                    "po": purchase_order.vendor_name,
                }
            else:
                matched_fields["vendor_name"] = invoice.vendor_name

            # Amount
            inv_total = invoice.total
            po_total = purchase_order.total
            if not self._amount_within_tolerance(inv_total, po_total):
                pct = abs(inv_total - po_total) / max(po_total, 0.01) * 100
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.AMOUNT_MISMATCH,
                        severity=ExceptionSeverity.HIGH if pct > 5 else ExceptionSeverity.MEDIUM,
                        title="Invoice vs PO Amount Mismatch",
                        explanation=(
                            f"Invoice total {invoice.currency} {inv_total:,.2f} differs from "
                            f"PO total {purchase_order.currency} {po_total:,.2f} "
                            f"(difference: {abs(inv_total - po_total):,.2f}, {pct:.1f}%)."
                        ),
                        evidence=[
                            f"Invoice total: {inv_total}",
                            f"PO total: {po_total}",
                            f"Tolerance: {self.AMOUNT_TOLERANCE_PCT:.0%} or ${self.AMOUNT_TOLERANCE_ABS}",
                        ],
                        recommended_action="Investigate price/quantity changes, freight, tax, or partial invoicing.",
                        related_fields=["total"],
                    )
                )
                differences["amount"] = {"invoice": inv_total, "po": po_total, "delta": inv_total - po_total}
            else:
                matched_fields["total"] = inv_total
                audit.append("Amount within tolerance")

            # Line items comparison (simplified)
            line_excs = self._compare_line_items(
                invoice.line_items, purchase_order.line_items, "PO"
            )
            exceptions.extend(line_excs)

        # 6. Receipt-level checks
        if receipt and purchase_order:
            # Quantity received vs invoiced
            inv_qty = sum(li.quantity for li in invoice.line_items) or 1.0
            rec_qty = sum(li.quantity for li in receipt.line_items) or receipt.total_received or 0.0
            if inv_qty > rec_qty + self.QTY_TOLERANCE and rec_qty > 0:
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.QUANTITY_MISMATCH,
                        severity=ExceptionSeverity.HIGH,
                        title="Invoiced Quantity Exceeds Received",
                        explanation=(
                            f"Invoice quantity ({inv_qty}) exceeds goods receipt quantity ({rec_qty}). "
                            "Risk of paying for unreceived goods."
                        ),
                        evidence=[f"Invoice qty: {inv_qty}", f"Receipt qty: {rec_qty}"],
                        recommended_action="Hold payment until receipt is confirmed or corrected.",
                        related_fields=["quantity"],
                    )
                )
                differences["quantity"] = {"invoice": inv_qty, "receipt": rec_qty}

            if receipt.po_number != purchase_order.po_number:
                exceptions.append(
                    MatchException(
                        category=ExceptionCategory.LINE_ITEM_MISMATCH,
                        severity=ExceptionSeverity.MEDIUM,
                        title="Receipt PO Reference Mismatch",
                        explanation=f"Receipt references PO {receipt.po_number} while matched PO is {purchase_order.po_number}.",
                        evidence=[f"Receipt PO: {receipt.po_number}", f"Matched PO: {purchase_order.po_number}"],
                        recommended_action="Verify correct receipt linkage.",
                        related_fields=["po_number"],
                    )
                )

        # 7. Score & status
        score, status = self._compute_score_and_status(exceptions, purchase_order is not None, receipt is not None)
        requires_review = status not in (MatchStatus.PERFECT_MATCH,)

        summary = self._build_summary(invoice, purchase_order, receipt, exceptions, status, score)
        audit.append(f"Match completed: status={status.value}, score={score:.1f}")

        return ThreeWayMatchResult(
            invoice_id=invoice.id,
            po_number=purchase_order.po_number if purchase_order else invoice.po_number,
            receipt_number=receipt.receipt_number if receipt else None,
            status=status,
            overall_score=score,
            exceptions=exceptions,
            matched_fields=matched_fields,
            differences=differences,
            explanation_summary=summary,
            requires_human_review=requires_review,
            audit_trail=audit,
        )

    def _normalize(self, s: str) -> str:
        return re.sub(r"[^a-z0-9]", "", s.lower()) if s else ""

    def _amount_within_tolerance(self, a: float, b: float) -> bool:
        if abs(a - b) <= self.AMOUNT_TOLERANCE_ABS:
            return True
        if b == 0:
            return abs(a) <= self.AMOUNT_TOLERANCE_ABS
        return abs(a - b) / abs(b) <= self.AMOUNT_TOLERANCE_PCT

    def _compare_line_items(
        self, inv_items: list[LineItem], ref_items: list[LineItem], ref_label: str
    ) -> list[MatchException]:
        exceptions: list[MatchException] = []
        if not inv_items or not ref_items:
            return exceptions

        # Simple total quantity & amount check
        inv_amt = sum(i.amount for i in inv_items)
        ref_amt = sum(i.amount for i in ref_items)
        if inv_amt and ref_amt and not self._amount_within_tolerance(inv_amt, ref_amt):
            exceptions.append(
                MatchException(
                    category=ExceptionCategory.LINE_ITEM_MISMATCH,
                    severity=ExceptionSeverity.MEDIUM,
                    title=f"Line Item Total vs {ref_label} Mismatch",
                    explanation=(
                        f"Sum of invoice line amounts ({inv_amt:,.2f}) differs from "
                        f"{ref_label} line total ({ref_amt:,.2f})."
                    ),
                    evidence=[f"Invoice lines total: {inv_amt}", f"{ref_label} lines total: {ref_amt}"],
                    recommended_action="Review individual line items for price or quantity variances.",
                    related_fields=["line_items"],
                )
            )
        return exceptions

    def _compute_score_and_status(
        self, exceptions: list[MatchException], has_po: bool, has_receipt: bool
    ) -> tuple[float, MatchStatus]:
        if not exceptions:
            if has_po and has_receipt:
                return 100.0, MatchStatus.PERFECT_MATCH
            if has_po:
                return 85.0, MatchStatus.PARTIAL_MATCH
            return 70.0, MatchStatus.PENDING_REVIEW

        critical = sum(1 for e in exceptions if e.severity == ExceptionSeverity.CRITICAL)
        high = sum(1 for e in exceptions if e.severity == ExceptionSeverity.HIGH)

        if critical > 0:
            score = max(10.0, 40.0 - critical * 15)
            status = MatchStatus.EXCEPTION
        elif high > 0:
            score = max(30.0, 65.0 - high * 10)
            status = MatchStatus.MISMATCH if high >= 2 else MatchStatus.PARTIAL_MATCH
        else:
            score = max(50.0, 80.0 - len(exceptions) * 5)
            status = MatchStatus.PARTIAL_MATCH

        # Duplicate elevates to exception
        if any(e.category == ExceptionCategory.DUPLICATE_INVOICE for e in exceptions):
            status = MatchStatus.DUPLICATE_SUSPECT
            score = min(score, 25.0)

        return round(score, 1), status

    def _build_summary(
        self,
        invoice: Invoice,
        po: Optional[PurchaseOrder],
        receipt: Optional[GoodsReceipt],
        exceptions: list[MatchException],
        status: MatchStatus,
        score: float,
    ) -> str:
        parts = [
            f"Invoice {invoice.invoice_number} from {invoice.vendor_name} "
            f"({invoice.currency} {invoice.total:,.2f})."
        ]
        if po:
            parts.append(f"Linked to PO {po.po_number}.")
        else:
            parts.append("No matching PO found.")
        if receipt:
            parts.append(f"Receipt {receipt.receipt_number} present.")
        else:
            parts.append("No goods receipt recorded.")

        parts.append(f"Match status: {status.value.replace('_', ' ').title()} (score {score}/100).")

        if exceptions:
            crit = [e for e in exceptions if e.severity in (ExceptionSeverity.CRITICAL, ExceptionSeverity.HIGH)]
            if crit:
                parts.append(
                    f"{len(crit)} high/critical exception(s) require attention: "
                    + "; ".join(e.title for e in crit[:3])
                )
            else:
                parts.append(f"{len(exceptions)} lower-severity exception(s) noted.")
        else:
            parts.append("No material exceptions detected.")

        return " ".join(parts)


# local import for normalize
import re