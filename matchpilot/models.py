"""
Data models for MATCHPILOT AP.
"""

from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from typing import Any, Optional
from pydantic import BaseModel, Field
import uuid


class DocumentType(str, Enum):
    INVOICE = "invoice"
    PURCHASE_ORDER = "purchase_order"
    RECEIPT = "receipt"
    UNKNOWN = "unknown"


class MatchStatus(str, Enum):
    PERFECT_MATCH = "perfect_match"
    PARTIAL_MATCH = "partial_match"
    MISMATCH = "mismatch"
    MISSING_DOCUMENT = "missing_document"
    DUPLICATE_SUSPECT = "duplicate_suspect"
    PENDING_REVIEW = "pending_review"
    EXCEPTION = "exception"


class ExceptionSeverity(str, Enum):
    CRITICAL = "critical"
    HIGH = "high"
    MEDIUM = "medium"
    LOW = "low"
    INFO = "info"


class ExceptionCategory(str, Enum):
    AMOUNT_MISMATCH = "amount_mismatch"
    QUANTITY_MISMATCH = "quantity_mismatch"
    PRICE_MISMATCH = "price_mismatch"
    VENDOR_MISMATCH = "vendor_mismatch"
    DATE_ANOMALY = "date_anomaly"
    MISSING_PO = "missing_po"
    MISSING_RECEIPT = "missing_receipt"
    DUPLICATE_INVOICE = "duplicate_invoice"
    OCR_LOW_CONFIDENCE = "ocr_low_confidence"
    LINE_ITEM_MISMATCH = "line_item_mismatch"
    TAX_MISMATCH = "tax_mismatch"
    CURRENCY_MISMATCH = "currency_mismatch"
    UNMATCHED_INVOICE = "unmatched_invoice"
    PO_OVERRECEIPT = "po_overreceipt"
    FRAUD_SIGNAL = "fraud_signal"


class LineItem(BaseModel):
    line_number: int = 1
    description: str = ""
    quantity: float = 0.0
    unit_price: float = 0.0
    amount: float = 0.0
    uom: str = "EA"
    sku: Optional[str] = None
    confidence: float = 1.0


class Invoice(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    invoice_number: str
    vendor_name: str
    vendor_id: Optional[str] = None
    invoice_date: date
    due_date: Optional[date] = None
    currency: str = "USD"
    subtotal: float = 0.0
    tax: float = 0.0
    total: float = 0.0
    po_number: Optional[str] = None
    line_items: list[LineItem] = Field(default_factory=list)
    source_file: Optional[str] = None
    ocr_confidence: float = 1.0
    raw_text: Optional[str] = None
    extracted_at: datetime = Field(default_factory=datetime.utcnow)
    metadata: dict[str, Any] = Field(default_factory=dict)


class PurchaseOrder(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    po_number: str
    vendor_name: str
    vendor_id: Optional[str] = None
    order_date: date
    currency: str = "USD"
    total: float = 0.0
    status: str = "open"
    line_items: list[LineItem] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)


class GoodsReceipt(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    receipt_number: str
    po_number: str
    receipt_date: date
    vendor_name: str
    line_items: list[LineItem] = Field(default_factory=list)
    total_received: float = 0.0
    metadata: dict[str, Any] = Field(default_factory=dict)


class MatchException(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    category: ExceptionCategory
    severity: ExceptionSeverity
    title: str
    explanation: str
    evidence: list[str] = Field(default_factory=list)
    recommended_action: str
    related_fields: list[str] = Field(default_factory=list)
    confidence: float = 1.0
    auto_resolvable: bool = False


class ThreeWayMatchResult(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    invoice_id: str
    po_number: Optional[str] = None
    receipt_number: Optional[str] = None
    status: MatchStatus
    overall_score: float = 0.0  # 0-100
    exceptions: list[MatchException] = Field(default_factory=list)
    matched_fields: dict[str, Any] = Field(default_factory=dict)
    differences: dict[str, Any] = Field(default_factory=dict)
    explanation_summary: str = ""
    requires_human_review: bool = True
    created_at: datetime = Field(default_factory=datetime.utcnow)
    audit_trail: list[str] = Field(default_factory=list)


class ProcessingResult(BaseModel):
    invoice: Invoice
    match_result: Optional[ThreeWayMatchResult] = None
    extraction_notes: list[str] = Field(default_factory=list)
    processing_time_ms: float = 0.0
    success: bool = True
    error: Optional[str] = None