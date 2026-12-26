"""
OCR & Document Intelligence Engine for MATCHPILOT AP.
Supports PDF text extraction with confidence scoring and fallback heuristics.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from pathlib import Path
from typing import Optional
import pdfplumber
from pypdf import PdfReader

from .models import Invoice, LineItem, DocumentType


class OCREngine:
    """
    Exception-aware document extraction.
    Prefers structured text extraction; falls back to heuristics
    and surfaces low-confidence regions as exceptions.
    """

    def __init__(self, confidence_threshold: float = 0.75):
        self.confidence_threshold = confidence_threshold

    def extract_text_from_pdf(self, path: str | Path) -> tuple[str, float]:
        path = Path(path)
        if not path.exists():
            raise FileNotFoundError(f"PDF not found: {path}")

        text_parts: list[str] = []
        confidences: list[float] = []

        try:
            with pdfplumber.open(path) as pdf:
                for page in pdf.pages:
                    page_text = page.extract_text() or ""
                    text_parts.append(page_text)
                    # Heuristic confidence: presence of digits, currency, keywords
                    conf = self._page_confidence(page_text)
                    confidences.append(conf)
        except Exception:
            # Fallback to pypdf
            reader = PdfReader(str(path))
            for page in reader.pages:
                page_text = page.extract_text() or ""
                text_parts.append(page_text)
                confidences.append(self._page_confidence(page_text))

        full_text = "\n".join(text_parts).strip()
        avg_conf = sum(confidences) / len(confidences) if confidences else 0.5
        return full_text, avg_conf

    def _page_confidence(self, text: str) -> float:
        if not text or len(text.strip()) < 20:
            return 0.3
        score = 0.5
        if re.search(r"\binvoice\b", text, re.I):
            score += 0.15
        if re.search(r"\$[\d,]+\.?\d*", text) or re.search(r"total", text, re.I):
            score += 0.15
        if re.search(r"\d{1,2}[/-]\d{1,2}[/-]\d{2,4}", text):
            score += 0.1
        if len(text) > 200:
            score += 0.1
        return min(score, 1.0)

    def parse_invoice_from_text(
        self,
        text: str,
        source_file: Optional[str] = None,
        ocr_confidence: float = 1.0,
    ) -> Invoice:
        """
        Rule + regex based invoice parser with confidence-aware extraction.
        Designed to surface uncertainty rather than invent values.
        """
        notes: list[str] = []

        inv_num = self._extract(
            text,
            [
                r"invoice\s*(?:number|no\.?|#)\s*[:\-]?\s*([A-Z0-9\-/]+)",
                r"inv\s*#?\s*[:\-]?\s*([A-Z0-9\-/]+)",
            ],
        )
        if not inv_num:
            inv_num = f"UNK-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}"
            notes.append("Invoice number not found; generated temporary ID")

        vendor = self._extract(
            text,
            [
                r"(?:vendor|supplier|from|bill\s*from)\s*[:\-]?\s*([A-Za-z0-9 &.,'\-]{3,60})",
                r"^([A-Z][A-Za-z0-9 &.,'\-]{4,50})\s*$",
            ],
        )
        if not vendor:
            vendor = "UNKNOWN VENDOR"
            notes.append("Vendor name not confidently extracted")

        inv_date = self._extract_date(text, ["invoice date", "date", "inv date"])
        if not inv_date:
            inv_date = date.today()
            notes.append("Invoice date missing; defaulted to today")

        due_date = self._extract_date(text, ["due date", "payment due"])

        po_number = self._extract(
            text,
            [
                r"(?:^|\n|\s)(?:PO|P\.O\.|Purchase\s+Order)\s*(?:Number|No\.?|#)?\s*[:\-]?\s*([A-Z]{0,3}[-/]?\d[\w\-/]*)",
                r"PO\s*Number\s*[:\-]?\s*([A-Z0-9\-/]+)",
            ],
        )

        total = self._extract_amount(
            text,
            [
                r"total\s+amount\s+due\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)",
                r"amount\s*due\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)",
                r"(?<!sub)total\s*(?:amount)?\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)",
            ],
        )
        subtotal = self._extract_amount(text, [r"subtotal\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)"])
        tax = self._extract_amount(text, [r"(?:tax|vat|gst)\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)"])

        if total == 0.0 and subtotal > 0:
            total = subtotal + tax
            notes.append("Total computed from subtotal + tax")
        elif tax > 0 and subtotal > 0 and abs(total - subtotal) < 0.01:
            total = subtotal + tax
            notes.append("Adjusted total = subtotal + tax")

        line_items = self._extract_line_items(text)

        currency = "USD"
        if re.search(r"\bEUR\b|€", text):
            currency = "EUR"
        elif re.search(r"\bGBP\b|£", text):
            currency = "GBP"
        elif re.search(r"\bINR\b|₹", text):
            currency = "INR"

        # Adjust confidence if critical fields missing
        conf = ocr_confidence
        if inv_num.startswith("UNK-") or vendor == "UNKNOWN VENDOR":
            conf = min(conf, 0.55)
        if total == 0.0:
            conf = min(conf, 0.6)
            notes.append("Total amount not found or zero")

        invoice = Invoice(
            invoice_number=inv_num.strip(),
            vendor_name=vendor.strip().title(),
            invoice_date=inv_date,
            due_date=due_date,
            currency=currency,
            subtotal=subtotal,
            tax=tax,
            total=total,
            po_number=po_number.strip() if po_number else None,
            line_items=line_items,
            source_file=source_file,
            ocr_confidence=round(conf, 3),
            raw_text=text[:5000] if text else None,
            metadata={"extraction_notes": notes},
        )
        return invoice

    def process_pdf(self, path: str | Path) -> Invoice:
        text, conf = self.extract_text_from_pdf(path)
        return self.parse_invoice_from_text(text, source_file=str(path), ocr_confidence=conf)

    # ── helpers ──────────────────────────────────────────────

    def _extract(self, text: str, patterns: list[str]) -> Optional[str]:
        for pat in patterns:
            m = re.search(pat, text, re.I | re.M)
            if m:
                return m.group(1).strip()
        return None

    def _extract_date(self, text: str, keywords: list[str]) -> Optional[date]:
        for kw in keywords:
            pat = rf"{kw}\s*[:\-]?\s*(\d{{1,2}}[/\-]\d{{1,2}}[/\-]\d{{2,4}})"
            m = re.search(pat, text, re.I)
            if m:
                return self._parse_date(m.group(1))
        # any date-like
        m = re.search(r"(\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4})", text)
        if m:
            return self._parse_date(m.group(1))
        return None

    def _parse_date(self, s: str) -> Optional[date]:
        for fmt in ("%m/%d/%Y", "%d/%m/%Y", "%m-%d-%Y", "%d-%m-%Y", "%Y-%m-%d", "%m/%d/%y", "%d/%m/%y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                continue
        return None

    def _extract_amount(self, text: str, patterns: list[str]) -> float:
        for pat in patterns:
            m = re.search(pat, text, re.I)
            if m:
                raw = m.group(1).replace(",", "")
                try:
                    return float(raw)
                except ValueError:
                    continue
        return 0.0

    def _extract_line_items(self, text: str) -> list[LineItem]:
        items: list[LineItem] = []
        # Simple pattern: qty  desc  price  amount
        lines = text.splitlines()
        for i, line in enumerate(lines):
            m = re.search(
                r"(\d+(?:\.\d+)?)\s+([A-Za-z0-9 \-/,.]{5,40})\s+\$?([\d,]+\.?\d*)\s+\$?([\d,]+\.?\d*)",
                line,
            )
            if m:
                try:
                    qty = float(m.group(1))
                    desc = m.group(2).strip()
                    price = float(m.group(3).replace(",", ""))
                    amt = float(m.group(4).replace(",", ""))
                    items.append(
                        LineItem(
                            line_number=len(items) + 1,
                            description=desc,
                            quantity=qty,
                            unit_price=price,
                            amount=amt,
                            confidence=0.85,
                        )
                    )
                except ValueError:
                    continue
        return items