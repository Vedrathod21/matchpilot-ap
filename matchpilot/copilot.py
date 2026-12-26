"""
MATCHPILOT AP — Main Copilot Orchestrator
Exception-first AP workflow for paper/PDF invoices + 3-way matching.
"""

from __future__ import annotations

import time
from pathlib import Path
from typing import Optional
from datetime import date

from .models import (
    Invoice,
    PurchaseOrder,
    GoodsReceipt,
    ProcessingResult,
    ThreeWayMatchResult,
)
from .ocr_engine import OCREngine
from .matching_engine import ThreeWayMatchingEngine
from .exception_engine import ExceptionEngine


class MatchPilotAP:
    """
    Primary entry point for the AP Copilot.

    Workflow:
      1. Ingest PDF / text invoice
      2. Extract structured data (OCR-aware)
      3. Locate PO + Receipt
      4. Execute 3-way match
      5. Generate exceptions + explanations
      6. Produce action plan for AP team
    """

    def __init__(self):
        self.ocr = OCREngine()
        self.matcher = ThreeWayMatchingEngine()
        self.exception_engine = ExceptionEngine()
        self._invoice_store: list[Invoice] = []
        self._po_store: dict[str, PurchaseOrder] = {}
        self._receipt_store: dict[str, GoodsReceipt] = {}  # keyed by po_number

    # ── Master Data ──────────────────────────────────────────

    def register_po(self, po: PurchaseOrder) -> None:
        self._po_store[po.po_number.upper()] = po

    def register_receipt(self, receipt: GoodsReceipt) -> None:
        self._receipt_store[receipt.po_number.upper()] = receipt

    def register_invoice_history(self, invoice: Invoice) -> None:
        self._invoice_store.append(invoice)

    def get_po(self, po_number: Optional[str]) -> Optional[PurchaseOrder]:
        if not po_number:
            return None
        return self._po_store.get(po_number.upper())

    def get_receipt_for_po(self, po_number: Optional[str]) -> Optional[GoodsReceipt]:
        if not po_number:
            return None
        return self._receipt_store.get(po_number.upper())

    # ── Core Processing ──────────────────────────────────────

    def process_pdf(self, pdf_path: str | Path) -> ProcessingResult:
        t0 = time.perf_counter()
        try:
            invoice = self.ocr.process_pdf(pdf_path)
            result = self._run_match(invoice)
            elapsed = (time.perf_counter() - t0) * 1000
            return ProcessingResult(
                invoice=invoice,
                match_result=result,
                extraction_notes=invoice.metadata.get("extraction_notes", []),
                processing_time_ms=round(elapsed, 2),
                success=True,
            )
        except Exception as exc:
            elapsed = (time.perf_counter() - t0) * 1000
            # Minimal fallback invoice
            from .models import Invoice
            dummy = Invoice(
                invoice_number="ERROR",
                vendor_name="UNKNOWN",
                invoice_date=date.today(),
                total=0.0,
            )
            return ProcessingResult(
                invoice=dummy,
                match_result=None,
                processing_time_ms=round(elapsed, 2),
                success=False,
                error=str(exc),
            )

    def process_invoice_object(self, invoice: Invoice) -> ProcessingResult:
        t0 = time.perf_counter()
        result = self._run_match(invoice)
        elapsed = (time.perf_counter() - t0) * 1000
        return ProcessingResult(
            invoice=invoice,
            match_result=result,
            extraction_notes=invoice.metadata.get("extraction_notes", []),
            processing_time_ms=round(elapsed, 2),
            success=True,
        )

    def _run_match(self, invoice: Invoice) -> ThreeWayMatchResult:
        po = self.get_po(invoice.po_number)
        receipt = self.get_receipt_for_po(invoice.po_number) if po else None
        match_result = self.matcher.match(
            invoice=invoice,
            purchase_order=po,
            receipt=receipt,
            known_invoices=self._invoice_store,
        )
        # Store for future duplicate detection
        self.register_invoice_history(invoice)
        return match_result

    def explain(self, result: ThreeWayMatchResult) -> str:
        return self.exception_engine.explain_for_human(result)

    def action_plan(self, result: ThreeWayMatchResult) -> list[dict]:
        return self.exception_engine.build_action_plan(result)

    def get_status_summary(self) -> dict:
        return {
            "registered_pos": len(self._po_store),
            "registered_receipts": len(self._receipt_store),
            "processed_invoices": len(self._invoice_store),
            "product": "MATCHPILOT AP",
            "brand": "Cloud Dynasty",
            "version": "1.0.0",
        }