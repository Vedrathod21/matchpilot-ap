import { createInvoice, createLineItem, type Invoice, type LineItem } from "./models.js";

function toTitleCase(input: string): string {
  return input.replace(/\S+/g, (word) =>
    word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
  );
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function compactTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    String(now.getUTCFullYear()) +
    pad(now.getUTCMonth() + 1) +
    pad(now.getUTCDate()) +
    pad(now.getUTCHours()) +
    pad(now.getUTCMinutes()) +
    pad(now.getUTCSeconds())
  );
}

/**
 * OCR & Document Intelligence Engine for MATCHPILOT AP.
 * Confidence-aware invoice parsing with heuristic fallback.
 */
export class OCREngine {
  public readonly confidenceThreshold: number;

  constructor(confidenceThreshold = 0.75) {
    this.confidenceThreshold = confidenceThreshold;
  }

  public pageConfidence(text: string): number {
    if (!text || text.trim().length < 20) {
      return 0.3;
    }
    let score = 0.5;
    if (/\binvoice\b/i.test(text)) {
      score += 0.15;
    }
    if (/\$[\d,]+\.?\d*/.test(text) || /total/i.test(text)) {
      score += 0.15;
    }
    if (/\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(text)) {
      score += 0.1;
    }
    if (text.length > 200) {
      score += 0.1;
    }
    return Math.min(score, 1.0);
  }

  /**
   * Rule + regex based invoice parser with confidence-aware extraction.
   * Designed to surface uncertainty rather than invent values.
   */
  public parseInvoiceFromText(
    text: string,
    sourceFile: string | null = null,
    ocrConfidence = 1.0
  ): Invoice {
    const notes: string[] = [];

    let invNum = this.extract(text, [
      /invoice\s*(?:number|no\.?|#)\s*[:\-]?\s*([A-Z0-9\-/]+)/im,
      /inv\s*#?\s*[:\-]?\s*([A-Z0-9\-/]+)/im,
    ]);
    if (!invNum) {
      invNum = `UNK-${compactTimestamp()}`;
      notes.push("Invoice number not found; generated temporary ID");
    }

    let vendor = this.extract(text, [
      /(?:vendor|supplier|from|bill\s*from)\s*[:\-]?\s*([A-Za-z0-9 &.,'\-]{3,60})/im,
      /^([A-Z][A-Za-z0-9 &.,'\-]{4,50})\s*$/im,
    ]);
    if (!vendor) {
      vendor = "UNKNOWN VENDOR";
      notes.push("Vendor name not confidently extracted");
    }

    let invDate = this.extractDate(text, ["invoice date", "date", "inv date"]);
    if (!invDate) {
      invDate = todayIso();
      notes.push("Invoice date missing; defaulted to today");
    }

    const dueDate = this.extractDate(text, ["due date", "payment due"]);

    const poNumber = this.extract(text, [
      /(?:^|\n|\s)(?:PO|P\.O\.|Purchase\s+Order)\s*(?:Number|No\.?|#)?\s*[:\-]?\s*([A-Z]{0,3}[-/]?\d[\w\-/]*)/im,
      /PO\s*Number\s*[:\-]?\s*([A-Z0-9\-/]+)/im,
    ]);

    let total = this.extractAmount(text, [
      /total\s+amount\s+due\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i,
      /amount\s*due\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i,
      /(?<!sub)total\s*(?:amount)?\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i,
    ]);
    const subtotal = this.extractAmount(text, [/subtotal\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i]);
    const tax = this.extractAmount(text, [/(?:tax|vat|gst)\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i]);

    if (total === 0.0 && subtotal > 0) {
      total = subtotal + tax;
      notes.push("Total computed from subtotal + tax");
    } else if (tax > 0 && subtotal > 0 && Math.abs(total - subtotal) < 0.01) {
      total = subtotal + tax;
      notes.push("Adjusted total = subtotal + tax");
    }

    const lineItems = this.extractLineItems(text);

    let currency = "USD";
    if (/\bEUR\b|€/.test(text)) {
      currency = "EUR";
    } else if (/\bGBP\b|£/.test(text)) {
      currency = "GBP";
    } else if (/\bINR\b|₹/.test(text)) {
      currency = "INR";
    }

    let conf = ocrConfidence;
    if (invNum.startsWith("UNK-") || vendor === "UNKNOWN VENDOR") {
      conf = Math.min(conf, 0.55);
    }
    if (total === 0.0) {
      conf = Math.min(conf, 0.6);
      notes.push("Total amount not found or zero");
    }

    return createInvoice({
      invoice_number: invNum.trim(),
      vendor_name: toTitleCase(vendor.trim()),
      invoice_date: invDate,
      due_date: dueDate,
      currency,
      subtotal,
      tax,
      total,
      po_number: poNumber ? poNumber.trim() : null,
      line_items: lineItems,
      source_file: sourceFile,
      ocr_confidence: Math.round(conf * 1000) / 1000,
      raw_text: text ? text.slice(0, 5000) : null,
      metadata: { extraction_notes: notes },
    });
  }

  private extract(text: string, patterns: RegExp[]): string | null {
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m && m[1]) {
        return m[1].trim();
      }
    }
    return null;
  }

  private extractDate(text: string, keywords: string[]): string | null {
    for (const kw of keywords) {
      const pat = new RegExp(`${kw}\\s*[:\\-]?\\s*(\\d{1,2}[/\\-]\\d{1,2}[/\\-]\\d{2,4})`, "i");
      const m = text.match(pat);
      if (m && m[1]) {
        return this.parseDate(m[1]);
      }
    }
    const anyDate = text.match(/(\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4})/);
    if (anyDate && anyDate[1]) {
      return this.parseDate(anyDate[1]);
    }
    return null;
  }

  private parseDate(raw: string): string | null {
    const parts = raw.split(/[/\-]/).map((p) => Number.parseInt(p, 10));
    if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) {
      return null;
    }

    const [a, b, c] = parts;
    const candidates: Array<[number, number, number]> = [];

    if (String(raw.split(/[/\-]/)[0]).length === 4) {
      // YYYY-MM-DD
      candidates.push([a, b, c]);
    } else {
      const year = c < 100 ? 2000 + c : c;
      // MM/DD/YYYY first (matches original Python format order), then DD/MM/YYYY
      candidates.push([year, a, b]);
      candidates.push([year, b, a]);
    }

    for (const [year, month, day] of candidates) {
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;
      const dt = new Date(Date.UTC(year, month - 1, day));
      if (
        dt.getUTCFullYear() === year &&
        dt.getUTCMonth() === month - 1 &&
        dt.getUTCDate() === day
      ) {
        return dt.toISOString().slice(0, 10);
      }
    }
    return null;
  }

  private extractAmount(text: string, patterns: RegExp[]): number {
    for (const pat of patterns) {
      const m = text.match(pat);
      if (m && m[1]) {
        const cleaned = m[1].replace(/,/g, "");
        const parsed = Number.parseFloat(cleaned);
        if (Number.isFinite(parsed)) {
          return parsed;
        }
      }
    }
    return 0.0;
  }

  private extractLineItems(text: string): LineItem[] {
    const items: LineItem[] = [];
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(
        /(\d+(?:\.\d+)?)\s+([A-Za-z0-9 \-/,.]{5,40})\s+\$?([\d,]+\.?\d*)\s+\$?([\d,]+\.?\d*)/
      );
      if (!m) continue;
      const qty = Number.parseFloat(m[1]);
      const desc = m[2].trim();
      const price = Number.parseFloat(m[3].replace(/,/g, ""));
      const amt = Number.parseFloat(m[4].replace(/,/g, ""));
      if ([qty, price, amt].every(Number.isFinite)) {
        items.push(
          createLineItem({
            line_number: items.length + 1,
            description: desc,
            quantity: qty,
            unit_price: price,
            amount: amt,
            confidence: 0.85,
          })
        );
      }
    }
    return items;
  }
}
