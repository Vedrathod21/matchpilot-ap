import {
  createInvoice,
  createLineItem,
  type Invoice,
  type LineItem,
  type OcrFieldDiagnostic,
  type OcrQualityReport,
} from "./models.js";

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
 * Confidence-aware invoice parsing with garbled-text diagnostics and heuristic fallback.
 */
export class OCREngine {
  public confidenceThreshold: number;

  constructor(confidenceThreshold = 0.75) {
    this.confidenceThreshold = confidenceThreshold;
  }

  public analyzeTextQuality(text: string): {
    isGarbled: boolean;
    noiseRatio: number;
    issues: string[];
  } {
    const trimmed = text.trim();
    const issues: string[] = [];

    if (!trimmed) {
      return {
        isGarbled: true,
        noiseRatio: 1,
        issues: ["Document contains no selectable text (likely scanned image or blank page)."],
      };
    }

    if (trimmed.length < 30) {
      issues.push("Extracted text is unusually short; manual inspection of source document required.");
    }

    const replacementMatches = trimmed.match(/\uFFFD/g) ?? [];
    if (replacementMatches.length > 0) {
      issues.push(`Detected ${replacementMatches.length} unreadable replacement character(s) from OCR.`);
    }

    // Count unusual OCR noise glyphs (excluding normal punctuation, currency, and digits)
    const weirdMatches = trimmed.match(/[\^~`|\\{}<>\[\]@*#_=]{1,}/g) ?? [];
    const weirdChars = weirdMatches.reduce((acc, m) => acc + m.length, 0);
    const nonAsciiMatches = trimmed.match(/[^\x09\x0A\x0D\x20-\x7E€£₹]/g) ?? [];
    const noiseCount = weirdChars + nonAsciiMatches.length + replacementMatches.length * 2;
    const noiseRatio = Math.min(1, Math.round((noiseCount / Math.max(trimmed.length, 1)) * 1000) / 1000);

    if (noiseRatio >= 0.035) {
      issues.push(
        `High symbol/noise density (${(noiseRatio * 100).toFixed(1)}%) indicates garbled OCR scan output.`
      );
    }

    // Detect digit/letter substitution patterns typical of poor scans (e.g. "lNV-", "T0TAL", "$l,5OO")
    const confusedTokenMatches =
      trimmed.match(/\b(?:l[A-Z0-9]{2,}|[A-Z]{2,}0[A-Z]+|[\$€£₹]\s*[lIO][,\dO.]+|\d+\s+[,.]\s+\d+)\b/g) ??
      [];
    if (confusedTokenMatches.length > 0) {
      issues.push(
        `Suspected OCR character substitution in: ${confusedTokenMatches.slice(0, 4).join(", ")}.`
      );
    }

    if (/\?{2,}|\[illegible\]|\[unreadable\]/i.test(trimmed)) {
      issues.push("Illegible character sequences detected in extracted text.");
    }

    const isGarbled =
      replacementMatches.length > 0 ||
      noiseRatio >= 0.035 ||
      confusedTokenMatches.length >= 2 ||
      /\?{2,}|\[illegible\]/i.test(trimmed) ||
      trimmed.length < 25;

    return { isGarbled, noiseRatio, issues };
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

    const quality = this.analyzeTextQuality(text);
    if (quality.isGarbled) {
      score = Math.min(score - 0.3, 0.48);
    } else if (quality.noiseRatio > 0.015) {
      score = Math.max(0.3, score - 0.15);
    }

    return Math.max(0.1, Math.min(score, 1.0));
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
    const quality = this.analyzeTextQuality(text);
    for (const issue of quality.issues) {
      notes.push(issue);
    }

    let invNum = this.extract(text, [
      /invoice\s*(?:number|no\.?|#)\s*[:\-]?\s*([A-Z0-9\-/]+)/im,
      /\b(INV[-/][A-Z0-9\-/]+)/im,
      /\binv\s*(?:no\.?|#|:)\s*([A-Z0-9\-/]+)/im,
    ]);
    const invNumFound = Boolean(invNum);
    if (!invNum) {
      invNum = `UNK-${compactTimestamp()}`;
      notes.push("Invoice number not found; generated temporary ID");
    }

    let vendor = this.extract(text, [
      /(?:vendor|supplier|from|bill\s*from)\s*[:\-]?\s*([A-Za-z0-9 &.,'\-]{3,60})/im,
      /^([A-Z][A-Za-z0-9 &.,'\-]{4,50})\s*$/im,
    ]);
    const vendorFound = Boolean(vendor);
    if (!vendor) {
      vendor = "UNKNOWN VENDOR";
      notes.push("Vendor name not confidently extracted");
    }

    let invDate = this.extractDate(text, ["invoice date", "date", "inv date"]);
    const invDateFound = Boolean(invDate);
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
    const freight = this.extractAmount(text, [/(?:freight|shipping|delivery\s+fee)\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)/i]);
    const paymentTerms = this.extract(text, [
      /(?:payment\s*terms|terms)\s*[:\-]?\s*(Net\s*\d+|Due\s+on\s+Receipt|COD|2\/10\s*Net\s*30)/i,
      /\b(Net\s*(?:15|30|45|60|90)|Due\s+on\s+Receipt)\b/i,
    ]);
    const rawBankDigits = this.extract(text, [
      /(?:account|acct|iban|routing)\s*(?:no\.?|number|#)?\s*[:\-]?\s*([A-Z0-9\-\s*]{6,32})/i,
    ]);
    let bankAccountHint: string | null = null;
    if (rawBankDigits) {
      const digitsOnly = rawBankDigits.replace(/\D/g, "");
      if (digitsOnly.length >= 4) {
        bankAccountHint = `•••• ${digitsOnly.slice(-4)}`;
      }
    }
    const documentType = this.classifyDocument(text);
    const detectedLanguage = this.detectLanguage(text);

    if (total === 0.0 && subtotal > 0) {
      total = subtotal + tax + freight;
      notes.push("Total computed from subtotal + tax + freight");
    } else if (tax > 0 && subtotal > 0 && Math.abs(total - subtotal) < 0.01) {
      total = subtotal + tax + freight;
      notes.push("Adjusted total = subtotal + tax + freight");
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
    if (quality.isGarbled) {
      conf = Math.min(conf, 0.45);
    }
    if (!invNumFound || !vendorFound) {
      conf = Math.min(conf, 0.55);
    }
    if (total === 0.0) {
      conf = Math.min(conf, 0.6);
      notes.push("Total amount not found or zero");
    }

    const roundedConf = Math.round(conf * 1000) / 1000;
    const fields: OcrFieldDiagnostic[] = [
      {
        field: "invoice_number",
        label: "Invoice Number",
        value: invNum.trim(),
        confidence: invNumFound ? (quality.isGarbled ? 0.55 : Math.max(0.85, roundedConf)) : 0.2,
        issue: invNumFound ? undefined : "Not located — temporary ID assigned",
      },
      {
        field: "vendor_name",
        label: "Vendor Name",
        value: toTitleCase(vendor.trim()),
        confidence: vendorFound ? (quality.isGarbled ? 0.5 : Math.max(0.85, roundedConf)) : 0.2,
        issue: vendorFound ? undefined : "Not extracted — verify supplier from source",
      },
      {
        field: "invoice_date",
        label: "Invoice Date",
        value: invDate,
        confidence: invDateFound ? Math.max(0.85, roundedConf) : 0.4,
        issue: invDateFound ? undefined : "Missing — defaulted to today's date",
      },
      {
        field: "po_number",
        label: "PO Reference",
        value: poNumber ? poNumber.trim() : "Missing",
        confidence: poNumber ? Math.max(0.85, roundedConf) : 0.35,
        issue: poNumber ? undefined : "No PO number extracted",
      },
      {
        field: "total",
        label: "Total Amount",
        value: total > 0 ? `${currency} ${total.toFixed(2)}` : `${currency} 0.00`,
        confidence: total > 0 ? (quality.isGarbled ? 0.5 : Math.max(0.85, roundedConf)) : 0.2,
        issue: total > 0 ? undefined : "Total missing or zero — verify against document",
      },
      {
        field: "line_items",
        label: "Line Items",
        value: lineItems.length > 0 ? `${lineItems.length} extracted` : "None extracted",
        confidence: lineItems.length > 0 ? 0.85 : 0.5,
        issue:
          lineItems.length > 0
            ? undefined
            : "No structured line-item rows parsed; check document formatting",
      },
    ];

    const qualityReport: OcrQualityReport = {
      overall_score: roundedConf,
      is_garbled: quality.isGarbled,
      noise_ratio: quality.noiseRatio,
      issues: quality.issues,
      fields,
      extractor: "deterministic",
      document_type: documentType,
      detected_language: detectedLanguage,
    };

    return createInvoice({
      invoice_number: invNum.trim(),
      vendor_name: toTitleCase(vendor.trim()),
      invoice_date: invDate,
      due_date: dueDate,
      currency,
      subtotal,
      tax,
      freight,
      total,
      po_number: poNumber ? poNumber.trim() : null,
      payment_terms: paymentTerms,
      bank_account_hint: bankAccountHint,
      language: detectedLanguage,
      line_items: lineItems,
      source_file: sourceFile,
      ocr_confidence: roundedConf,
      raw_text: text ? text.slice(0, 5000) : null,
      metadata: {
        extraction_notes: notes,
        ocr_quality: qualityReport,
        document_type: documentType,
      },
    });
  }

  public classifyDocument(
    text: string
  ): "invoice" | "credit_memo" | "purchase_order" | "delivery_note" | "service_entry" | "unknown" {
    const lower = text.toLowerCase();
    if (/\bcredit\s*(?:memo|note)\b/.test(lower)) return "credit_memo";
    if (/\bservice\s*entry\s*sheet\b/.test(lower)) return "service_entry";
    if (/\b(?:delivery\s*note|packing\s*slip|goods\s*receipt)\b/.test(lower)) return "delivery_note";
    if (/\b(?:invoice|tax\s*invoice|rechnung|facture|factura|amount\s*due|l?nv0lce)\b/.test(lower)) {
      return "invoice";
    }
    if (/\bpurchase\s*order\b/.test(lower)) return "purchase_order";
    return "unknown";
  }

  public detectLanguage(text: string): string {
    const lower = text.toLowerCase();
    if (/\b(?:rechnung|betrag|mwst|gesamt|lieferant|datum)\b/.test(lower)) return "de";
    if (/\b(?:facture|montant|tva|fournisseur|total\s+ttc)\b/.test(lower)) return "fr";
    if (/\b(?:factura|importe|iva|proveedor|fecha)\b/.test(lower)) return "es";
    if (/\b(?:gst|challan|rupees)\b/.test(lower) || /₹/.test(text)) return "en-IN";
    return "en";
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
      const isoPat = new RegExp(`${kw}\\s*[:\\-]?\\s*(\\d{4}[/\\-]\\d{1,2}[/\\-]\\d{1,2})`, "i");
      const isoMatch = text.match(isoPat);
      if (isoMatch && isoMatch[1]) {
        return this.parseDate(isoMatch[1]);
      }
      const pat = new RegExp(`${kw}\\s*[:\\-]?\\s*(\\d{1,2}[/\\-]\\d{1,2}[/\\-]\\d{2,4})`, "i");
      const m = text.match(pat);
      if (m && m[1]) {
        return this.parseDate(m[1]);
      }
    }
    const anyIso = text.match(/\b(\d{4}[/\-]\d{1,2}[/\-]\d{1,2})\b/);
    if (anyIso && anyIso[1]) {
      return this.parseDate(anyIso[1]);
    }
    const anyDate = text.match(/\b(\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4})\b/);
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
      candidates.push([a, b, c]);
    } else {
      const year = c < 100 ? 2000 + c : c;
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
