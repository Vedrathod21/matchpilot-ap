"""
MATCHPILOT AP — Unit & Integration Tests
Verified exception-first 3-way matching behaviour.
"""

from __future__ import annotations

from datetime import date
import pytest

from matchpilot.models import (
    Invoice,
    PurchaseOrder,
    GoodsReceipt,
    LineItem,
    MatchStatus,
    ExceptionCategory,
    ExceptionSeverity,
)
from matchpilot.matching_engine import ThreeWayMatchingEngine
from matchpilot.exception_engine import ExceptionEngine
from matchpilot.copilot import MatchPilotAP
from matchpilot.ocr_engine import OCREngine


@pytest.fixture
def engine():
    return ThreeWayMatchingEngine()


@pytest.fixture
def sample_po():
    return PurchaseOrder(
        po_number="PO-2024-1001",
        vendor_name="Acme Industrial Supplies",
        order_date=date(2024, 11, 1),
        total=1500.00,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )


@pytest.fixture
def sample_receipt():
    return GoodsReceipt(
        receipt_number="GR-7788",
        po_number="PO-2024-1001",
        receipt_date=date(2024, 11, 15),
        vendor_name="Acme Industrial Supplies",
        total_received=1500.0,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )


@pytest.fixture
def clean_invoice():
    return Invoice(
        invoice_number="INV-9001",
        vendor_name="Acme Industrial Supplies",
        invoice_date=date(2024, 11, 20),
        total=1500.00,
        subtotal=1500.00,
        tax=0.0,
        po_number="PO-2024-1001",
        ocr_confidence=0.95,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )


def test_perfect_three_way_match(engine, clean_invoice, sample_po, sample_receipt):
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    assert result.status == MatchStatus.PERFECT_MATCH
    assert result.overall_score == 100.0
    assert len(result.exceptions) == 0
    assert result.requires_human_review is False
    assert "No material exceptions" in result.explanation_summary


def test_amount_mismatch(engine, clean_invoice, sample_po, sample_receipt):
    clean_invoice.total = 1750.00  # +250
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    assert result.status in (MatchStatus.MISMATCH, MatchStatus.PARTIAL_MATCH, MatchStatus.EXCEPTION)
    assert any(e.category == ExceptionCategory.AMOUNT_MISMATCH for e in result.exceptions)
    assert result.requires_human_review is True
    assert result.overall_score < 100


def test_vendor_mismatch(engine, clean_invoice, sample_po, sample_receipt):
    clean_invoice.vendor_name = "Different Vendor LLC"
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    assert any(e.category == ExceptionCategory.VENDOR_MISMATCH for e in result.exceptions)
    assert any(e.severity == ExceptionSeverity.CRITICAL for e in result.exceptions)


def test_missing_po(engine, clean_invoice):
    clean_invoice.po_number = "PO-DOES-NOT-EXIST"
    result = engine.match(clean_invoice, None, None)
    assert any(e.category == ExceptionCategory.MISSING_PO for e in result.exceptions)
    assert result.requires_human_review is True


def test_missing_receipt(engine, clean_invoice, sample_po):
    result = engine.match(clean_invoice, sample_po, None)
    assert any(e.category == ExceptionCategory.MISSING_RECEIPT for e in result.exceptions)


def test_duplicate_detection(engine, clean_invoice, sample_po, sample_receipt):
    # First match
    engine.match(clean_invoice, sample_po, sample_receipt)
    # Second identical invoice
    result = engine.match(clean_invoice, sample_po, sample_receipt, known_invoices=[clean_invoice])
    assert any(e.category == ExceptionCategory.DUPLICATE_INVOICE for e in result.exceptions)
    assert result.status == MatchStatus.DUPLICATE_SUSPECT


def test_low_ocr_confidence(engine, clean_invoice, sample_po, sample_receipt):
    clean_invoice.ocr_confidence = 0.45
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    assert any(e.category == ExceptionCategory.OCR_LOW_CONFIDENCE for e in result.exceptions)


def test_quantity_over_receipt(engine, clean_invoice, sample_po, sample_receipt):
    clean_invoice.line_items[0].quantity = 15  # received only 10
    clean_invoice.line_items[0].amount = 1500.0
    clean_invoice.total = 2000.0
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    assert any(e.category == ExceptionCategory.QUANTITY_MISMATCH for e in result.exceptions)


def test_exception_engine_prioritization(engine, clean_invoice, sample_po, sample_receipt):
    clean_invoice.vendor_name = "Wrong Vendor"
    clean_invoice.total = 2000.0
    clean_invoice.ocr_confidence = 0.4
    result = engine.match(clean_invoice, sample_po, sample_receipt)

    ee = ExceptionEngine()
    ordered = ee.prioritize(result)
    assert ordered[0].severity == ExceptionSeverity.CRITICAL  # vendor first
    plan = ee.build_action_plan(result)
    assert len(plan) >= 1
    narrative = ee.explain_for_human(result)
    assert "MATCHPILOT AP" in narrative
    assert "EXCEPTION" in narrative.upper() or "exceptions" in narrative.lower()


def test_copilot_end_to_end(sample_po, sample_receipt, clean_invoice):
    copilot = MatchPilotAP()
    copilot.register_po(sample_po)
    copilot.register_receipt(sample_receipt)

    pr = copilot.process_invoice_object(clean_invoice)
    assert pr.success is True
    assert pr.match_result is not None
    assert pr.match_result.status == MatchStatus.PERFECT_MATCH
    assert pr.processing_time_ms >= 0

    explanation = copilot.explain(pr.match_result)
    assert "INV-9001" in explanation or "1500" in explanation

    status = copilot.get_status_summary()
    assert status["registered_pos"] == 1
    assert status["product"] == "MATCHPILOT AP"


def test_ocr_parser_basic():
    ocr = OCREngine()
    sample_text = """
    INVOICE
    Invoice Number: INV-5555
    Vendor: Beta Components Inc
    Invoice Date: 12/01/2024
    PO Number: PO-8888
    Subtotal: $800.00
    Tax: $64.00
    Total Amount Due: $864.00
    """
    inv = ocr.parse_invoice_from_text(sample_text, ocr_confidence=0.9)
    assert inv.invoice_number == "INV-5555"
    assert "Beta" in inv.vendor_name
    assert inv.total == 864.00
    assert inv.po_number == "PO-8888"
    assert inv.ocr_confidence >= 0.9


def test_amount_tolerance(engine, clean_invoice, sample_po, sample_receipt):
    # Within $1 tolerance
    clean_invoice.total = 1500.50
    result = engine.match(clean_invoice, sample_po, sample_receipt)
    # Should not raise amount mismatch due to absolute tolerance
    amount_excs = [e for e in result.exceptions if e.category == ExceptionCategory.AMOUNT_MISMATCH]
    assert len(amount_excs) == 0


if __name__ == "__main__":
    pytest.main([__file__, "-v"])