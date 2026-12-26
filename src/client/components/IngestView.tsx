import { useRef, useState } from "react";
import { ArrowRight, FileText, Plus, Trash2, Upload } from "lucide-react";
import { submitManualInvoice, submitTextInvoice, uploadDocument } from "../api";
import { formatMoney, matchStatusLabel, matchStatusTextColor } from "../format";
import type { Contract, PurchaseOrder, QueueItem } from "../types";

type IngestMode = "document" | "text" | "manual";

interface IngestViewProps {
  pos: PurchaseOrder[];
  contracts: Contract[];
  aiConfigured: boolean;
  onIngested: (item: QueueItem, message: string) => Promise<void>;
  onOpenItem: (id: string) => void;
  onNotify: (message: string, tone?: "ok" | "error") => void;
}

const SAMPLE_TEXTS = [
  {
    id: "clean",
    label: "Clean Match",
    filename: "acme_inv_9100.txt",
    text: `INVOICE
Invoice Number: INV-9100
Vendor: Acme Industrial Supplies
Invoice Date: 12/15/2024
PO Number: PO-2024-1001
10 Industrial Valve DN50 100.00 1000.00
20 Gasket Set 25.00 500.00
Subtotal: $1,500.00
Tax: $0.00
Total Amount Due: $1,500.00`,
  },
  {
    id: "fuzzy",
    label: "Fuzzy Vendor",
    filename: "acme_abbreviated_inv_9120.txt",
    text: `INVOICE
Invoice Number: INV-9120
Vendor: Acme Ind. Supplies Corp
Invoice Date: 12/18/2024
PO Number: PO-2024-1001
10 Industrial Valve DN50 100.00 1000.00
20 Gasket Set 25.00 500.00
Subtotal: $1,500.00
Tax: $0.00
Total Amount Due: $1,500.00`,
  },
  {
    id: "tax_mismatch",
    label: "Tax Mismatch",
    filename: "acme_inv_9130_tax.txt",
    text: `INVOICE
Invoice Number: INV-9130
Vendor: Acme Industrial Supplies
Invoice Date: 12/19/2024
PO Number: PO-2024-1001
Subtotal: $1,200.00
Tax: $120.00
Total Amount Due: $1,500.00`,
  },
  {
    id: "variance",
    label: "Price Variance (+15%)",
    filename: "acme_inv_9105_price_hike.txt",
    text: `INVOICE
Invoice Number: INV-9105
Vendor: Acme Industrial Supplies
Invoice Date: 12/16/2024
PO Number: PO-2024-1001
10 Industrial Valve DN50 122.50 1225.00
20 Gasket Set 25.00 500.00
Subtotal: $1,725.00
Tax: $0.00
Total Amount Due: $1,725.00`,
  },
  {
    id: "garbled",
    label: "Garbled OCR",
    filename: "fax_scan_noisy.pdf",
    text: `lNV0lCE  ##  [illegible]
Fr0m:  AC^^E  lNDUSTRlAL  ??  SUPPLlES
D@te:  12 / ?? / 2O24
P.O.  No:  [unreadable]
1O   Val^e DN~50  %%%   1O0.??   ???
T0TAL  AM0UNT  DUE:  $l,5OO.??`,
  },
  {
    id: "duplicate",
    label: "Duplicate Risk",
    filename: "acme_inv_9001_resend.txt",
    text: `INVOICE
Invoice Number: INV-9001
Vendor: Acme Industrial Supplies
Invoice Date: 11/20/2024
PO Number: PO-2024-1001
Subtotal: $1,500.00
Total Amount Due: $1,500.00`,
  },
];

interface DraftLine {
  description: string;
  quantity: string;
  unit_price: string;
}

const ACCEPTED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/tiff",
]);

function inferMimeType(file: File): string | null {
  if (ACCEPTED_MIME_TYPES.has(file.type)) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".tif") || lower.endsWith(".tiff")) return "image/tiff";
  return null;
}

export default function IngestView({
  pos,
  contracts,
  aiConfigured,
  onIngested,
  onOpenItem,
  onNotify,
}: IngestViewProps) {
  const [mode, setMode] = useState<IngestMode>("document");
  const [useAi, setUseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastResult, setLastResult] = useState<QueueItem | null>(null);

  // Document upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  // Text paste
  const [rawText, setRawText] = useState(SAMPLE_TEXTS[0].text);
  const [sourceName, setSourceName] = useState(SAMPLE_TEXTS[0].filename);

  // Manual entry
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [vendorName, setVendorName] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState("USD");
  const [poNumber, setPoNumber] = useState("");
  const [contractNumber, setContractNumber] = useState("");
  const [department, setDepartment] = useState("Operations");
  const [bankHint, setBankHint] = useState("");
  const [tax, setTax] = useState("0");
  const [lines, setLines] = useState<DraftLine[]>([
    { description: "", quantity: "1", unit_price: "0" },
  ]);

  const manualSubtotal = lines.reduce((sum, l) => {
    const q = Number.parseFloat(l.quantity) || 0;
    const p = Number.parseFloat(l.unit_price) || 0;
    return sum + q * p;
  }, 0);
  const manualTotal = manualSubtotal + (Number.parseFloat(tax) || 0);

  async function processUploadedFile(file: File) {
    const mimeType = inferMimeType(file);
    if (!mimeType) {
      onNotify("Unsupported file format. Upload PDF, PNG, JPG, WEBP, or TIFF.", "error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify("File exceeds the 10 MB limit.", "error");
      return;
    }
    setBusy(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error("Could not read file."));
        reader.readAsDataURL(file);
      });
      const res = await uploadDocument({
        filename: file.name,
        mime_type: mimeType,
        data_base64: base64,
        use_ai: useAi || mimeType.startsWith("image/"),
      });
      setLastResult(res.item);
      await onIngested(
        res.item,
        res.extractor === "gemini_ai"
          ? `Extracted ${file.name} via AI vision and ran matching.`
          : res.scanned_pdf
            ? `${file.name} appears to be a scanned PDF — flagged for manual OCR verification.`
            : `Extracted ${res.extracted_length} characters from ${file.name} and ran matching.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Document upload failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleTextSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rawText.trim() || busy) return;
    setBusy(true);
    try {
      const res = await submitTextInvoice({
        text: rawText,
        source_file: sourceName.trim() || "pasted_email_text",
        use_ai: useAi,
      });
      setLastResult(res.item);
      await onIngested(
        res.item,
        `Parsed ${res.item.invoice.invoice_number} and queued with score ${res.item.match_result.overall_score.toFixed(0)}/100.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Parsing failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const formattedLines = lines
        .filter((l) => l.description.trim())
        .map((l, idx) => {
          const q = Number.parseFloat(l.quantity) || 0;
          const p = Number.parseFloat(l.unit_price) || 0;
          return {
            line_number: idx + 1,
            description: l.description.trim(),
            quantity: q,
            unit_price: p,
            amount: Math.round(q * p * 100) / 100,
          };
        });

      const res = await submitManualInvoice({
        invoice_number: invoiceNumber.trim(),
        vendor_name: vendorName.trim(),
        invoice_date: invoiceDate,
        currency,
        po_number: poNumber.trim() || null,
        contract_number: contractNumber.trim() || null,
        department: department.trim() || "Operations",
        bank_account_hint: bankHint.trim() || null,
        subtotal: Math.round(manualSubtotal * 100) / 100,
        tax: Number.parseFloat(tax) || 0,
        total: Math.round(manualTotal * 100) / 100,
        line_items: formattedLines,
      });
      setLastResult(res.item);
      setInvoiceNumber("");
      setVendorName("");
      setPoNumber("");
      setContractNumber("");
      setBankHint("");
      setTax("0");
      setLines([{ description: "", quantity: "1", unit_price: "0" }]);
      await onIngested(
        res.item,
        `Logged ${res.item.invoice.invoice_number} and executed ${res.item.match_result.match_mode ?? "3-way"} match.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Submission failed", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">Ingest Document</h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Upload PDFs or invoice images (PNG, JPG, WEBP, TIFF), paste email/OCR text, or key in line items manually. Every invoice is checked for garbled OCR, duplicates, fraud risk, and 3-way/4-way match variances.
        </p>
      </div>

      {/* Mode Selector + AI toggle */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 bg-[#080F1D] border border-[#252F3D] p-1">
          {(
            [
              { id: "document", label: "Upload Document" },
              { id: "text", label: "Paste Email / Text" },
              { id: "manual", label: "Manual Entry" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              className={`px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === tab.id
                  ? "bg-[#141E30] text-[#C8A96B]"
                  : "text-[#929CAB] hover:text-[#F4F3EF]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {mode !== "manual" && (
          <label className="flex items-center gap-2 text-xs text-[#D9E0E8] cursor-pointer">
            <input
              type="checkbox"
              checked={useAi}
              disabled={!aiConfigured}
              onChange={(e) => setUseAi(e.target.checked)}
              className="accent-[#C8A96B] disabled:opacity-40"
            />
            <span>
              Use AI extraction{" "}
              <span className="text-[#929CAB]">
                {aiConfigured ? "(Gemini Vision)" : "(Requires GEMINI_API_KEY)"}
              </span>
            </span>
          </label>
        )}
      </div>

      {mode === "document" && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files[0];
            if (file) void processUploadedFile(file);
          }}
          className={`border border-dashed p-12 text-center transition-colors bg-[#080F1D] ${
            dragging ? "border-[#C8A96B] bg-[#101827]" : "border-[#252F3D]"
          }`}
        >
          <Upload className="w-7 h-7 mx-auto text-[#C8A96B]" />
          <p className="mt-4 text-sm font-medium text-[#F4F3EF]">
            Drop a PDF, PNG, JPG, WEBP, or TIFF invoice here
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            PDF text layers extract deterministically without an API key. Scanned images require <span className="font-mono">GEMINI_API_KEY</span> for AI vision extraction, or are flagged cleanly for manual entry (max 10 MB).
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,application/pdf,image/png,image/jpeg,image/webp,image/tiff"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void processUploadedFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="mt-6 px-5 py-2.5 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors cursor-pointer disabled:opacity-50"
          >
            {busy ? "Extracting & Matching..." : "Select Invoice File"}
          </button>
        </div>
      )}

      {mode === "text" && (
        <form onSubmit={handleTextSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-[#929CAB] mr-1">Load sample:</span>
            {SAMPLE_TEXTS.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => {
                  setRawText(sample.text);
                  setSourceName(sample.filename);
                }}
                className="px-3 py-1.5 text-xs border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors cursor-pointer whitespace-nowrap"
              >
                {sample.label}
              </button>
            ))}
          </div>

          <div className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
            <label className="block">
              <span className="text-xs text-[#929CAB]">Source Filename / Email Subject</span>
              <input
                type="text"
                value={sourceName}
                onChange={(e) => setSourceName(e.target.value)}
                placeholder="invoice_email.txt"
                className="mt-1.5 w-full sm:w-80 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">
                Raw Invoice Text (Email Body or OCR Output)
              </span>
              <textarea
                rows={10}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                required
                placeholder="Paste raw invoice text or OCR output here..."
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] p-3 text-xs font-mono text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B] leading-relaxed"
              />
            </label>

            <div className="flex items-center justify-end">
              <button
                type="submit"
                disabled={busy || !rawText.trim()}
                className="px-5 py-2.5 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors cursor-pointer disabled:opacity-50"
              >
                {busy ? "Parsing & Matching..." : "Extract & Run Match"}
              </button>
            </div>
          </div>
        </form>
      )}

      {mode === "manual" && (
        <form
          onSubmit={handleManualSubmit}
          className="border border-[#252F3D] bg-[#080F1D] p-6 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block">
              <span className="text-xs text-[#929CAB]">Invoice Number</span>
              <input
                type="text"
                required
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="INV-2040"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Vendor Name</span>
              <input
                type="text"
                required
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="Acme Industrial Supplies"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">PO Reference</span>
              <input
                type="text"
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                list="ingest-pos"
                placeholder="Optional (PO-2024-1001)"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
              <datalist id="ingest-pos">
                {pos.map((p) => (
                  <option key={p.po_number} value={p.po_number}>
                    {p.vendor_name}
                  </option>
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Contract # (4-Way)</span>
              <input
                type="text"
                value={contractNumber}
                onChange={(e) => setContractNumber(e.target.value)}
                list="ingest-contracts"
                placeholder="Optional (MSA-2024-ACME)"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
              <datalist id="ingest-contracts">
                {contracts.map((c) => (
                  <option key={c.contract_number} value={c.contract_number}>
                    {c.vendor_name}
                  </option>
                ))}
              </datalist>
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Invoice Date</span>
              <input
                type="date"
                required
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Currency</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR</option>
              </select>
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Department</span>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="Operations"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>

            <label className="block">
              <span className="text-xs text-[#929CAB]">Bank Last 4 (Fraud Check)</span>
              <input
                type="text"
                value={bankHint}
                onChange={(e) => setBankHint(e.target.value)}
                placeholder="Optional (e.g. 4821)"
                className="mt-1.5 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#C8A96B]">Line Items</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [...prev, { description: "", quantity: "1", unit_price: "0" }])
                }
                className="inline-flex items-center gap-1 text-xs text-[#D9E0E8] hover:text-[#C8A96B] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add line
              </button>
            </div>

            <div className="space-y-2">
              {lines.map((line, idx) => {
                const amt =
                  (Number.parseFloat(line.quantity) || 0) *
                  (Number.parseFloat(line.unit_price) || 0);
                return (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={line.description}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, description: e.target.value } : l
                          )
                        )
                      }
                      placeholder="Item description"
                      className="col-span-5 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantity: e.target.value } : l
                          )
                        )
                      }
                      placeholder="Qty"
                      className="col-span-2 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={line.unit_price}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, unit_price: e.target.value } : l
                          )
                        )
                      }
                      placeholder="Unit price"
                      className="col-span-2 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                    />
                    <span className="col-span-2 text-right font-mono-tabular text-xs text-[#D9E0E8]">
                      {amt.toFixed(2)}
                    </span>
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove line item"
                      className="col-span-1 flex justify-end text-[#929CAB] hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-4 border-t border-[#252F3D] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-[#929CAB]">
                Tax
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={tax}
                  onChange={(e) => setTax(e.target.value)}
                  className="w-24 bg-[#030509] border border-[#252F3D] px-2.5 py-1.5 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                />
              </label>
              <div className="text-xs text-[#929CAB]">
                Computed Total:{" "}
                <span className="font-mono-tabular text-base font-semibold text-[#F4F3EF] ml-1">
                  {formatMoney(manualTotal, currency)}
                </span>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors cursor-pointer disabled:opacity-50"
            >
              {busy ? "Matching..." : "Submit & Run Match"}
            </button>
          </div>
        </form>
      )}

      {/* Last Ingestion Summary */}
      {lastResult && (
        <div className="border border-[#252F3D] bg-[#080F1D] p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-[#929CAB]">
                <FileText className="w-3.5 h-3.5 text-[#C8A96B]" />
                <span>Latest Match Result</span>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-medium ${matchStatusTextColor(
                    lastResult.match_result.status
                  )}`}
                >
                  {matchStatusLabel(lastResult.match_result.status)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular text-[#C8A96B]">
                  {lastResult.match_result.overall_score.toFixed(1)}/100
                </span>
              </div>
              <p className="text-sm font-medium text-[#F4F3EF]">
                {lastResult.invoice.invoice_number} — {lastResult.invoice.vendor_name} (
                {formatMoney(lastResult.invoice.total, lastResult.invoice.currency)})
              </p>
              <p className="text-xs text-[#929CAB]">
                {lastResult.match_result.explanation_summary}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onOpenItem(lastResult.id)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-[#C8A96B] text-[#C8A96B] hover:bg-[#C8A96B] hover:text-[#030509] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open in Queue
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
