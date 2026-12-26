import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  createContract,
  createPo,
  createReceipt,
  deleteContract,
  deletePo,
  deleteReceipt,
} from "../api";
import { formatMoney } from "../format";
import type { Contract, GoodsReceipt, PurchaseOrder } from "../types";

interface RecordsViewProps {
  pos: PurchaseOrder[];
  receipts: GoodsReceipt[];
  contracts: Contract[];
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "ok" | "error") => void;
}

export default function RecordsView({
  pos,
  receipts,
  contracts,
  onRefresh,
  onNotify,
}: RecordsViewProps) {
  const [showPoForm, setShowPoForm] = useState(false);
  const [showGrForm, setShowGrForm] = useState(false);
  const [showContractForm, setShowContractForm] = useState(false);
  const [busy, setBusy] = useState(false);

  // Contract form
  const [cNumber, setCNumber] = useState("");
  const [cVendor, setCVendor] = useState("");
  const [cTitle, setCTitle] = useState("");
  const [cStart, setCStart] = useState("2024-01-01");
  const [cEnd, setCEnd] = useState("2026-12-31");
  const [cMaxVal, setCMaxVal] = useState("");
  const [cCurrency, setCCurrency] = useState("USD");
  const [cTerms, setCTerms] = useState("Net 30");

  // PO form
  const [poNumber, setPoNumber] = useState("");
  const [poVendor, setPoVendor] = useState("");
  const [poDate, setPoDate] = useState(new Date().toISOString().slice(0, 10));
  const [poCurrency, setPoCurrency] = useState("USD");
  const [poTotal, setPoTotal] = useState("");
  const [poDesc, setPoDesc] = useState("");
  const [poQty, setPoQty] = useState("1");

  // Receipt form
  const [grNumber, setGrNumber] = useState("");
  const [grPoNumber, setGrPoNumber] = useState("");
  const [grVendor, setGrVendor] = useState("");
  const [grDate, setGrDate] = useState(new Date().toISOString().slice(0, 10));
  const [grTotal, setGrTotal] = useState("");
  const [grQty, setGrQty] = useState("1");
  const [grDocType, setGrDocType] = useState<"goods_receipt" | "delivery_note" | "service_entry">(
    "goods_receipt"
  );

  async function handleAddContract(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const maxVal = Number.parseFloat(cMaxVal);
    if (!Number.isFinite(maxVal) || maxVal <= 0) {
      onNotify("Enter a valid positive contract ceiling.", "error");
      return;
    }
    setBusy(true);
    try {
      await createContract({
        contract_number: cNumber.trim(),
        vendor_name: cVendor.trim(),
        title: cTitle.trim(),
        start_date: cStart,
        end_date: cEnd,
        currency: cCurrency,
        max_value: maxVal,
        payment_terms: cTerms.trim() || "Net 30",
        status: "active",
      });
      await onRefresh();
      setCNumber("");
      setCVendor("");
      setCTitle("");
      setCMaxVal("");
      setShowContractForm(false);
      onNotify("Contract registered and 4-way matches re-evaluated.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save contract", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddPo(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const total = Number.parseFloat(poTotal);
    const qty = Number.parseFloat(poQty) || 1;
    if (!Number.isFinite(total) || total < 0) {
      onNotify("Enter a valid PO total.", "error");
      return;
    }
    setBusy(true);
    try {
      await createPo({
        po_number: poNumber.trim(),
        vendor_name: poVendor.trim(),
        order_date: poDate,
        currency: poCurrency,
        total,
        line_items: [
          {
            line_number: 1,
            description: poDesc.trim() || "Order Line Item",
            quantity: qty,
            unit_price: qty > 0 ? Math.round((total / qty) * 100) / 100 : total,
            amount: total,
          },
        ],
      });
      await onRefresh();
      setPoNumber("");
      setPoVendor("");
      setPoTotal("");
      setPoDesc("");
      setPoQty("1");
      setShowPoForm(false);
      onNotify("Purchase Order registered and open invoices re-matched.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save PO", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddReceipt(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const total = Number.parseFloat(grTotal);
    const qty = Number.parseFloat(grQty) || 1;
    if (!Number.isFinite(total) || total < 0) {
      onNotify("Enter a valid received amount.", "error");
      return;
    }
    setBusy(true);
    try {
      await createReceipt({
        receipt_number: grNumber.trim(),
        po_number: grPoNumber.trim(),
        vendor_name: grVendor.trim(),
        receipt_date: grDate,
        document_type: grDocType,
        total_received: total,
        line_items: [
          {
            line_number: 1,
            description: "Received Goods",
            quantity: qty,
            unit_price: qty > 0 ? Math.round((total / qty) * 100) / 100 : total,
            amount: total,
          },
        ],
      });
      await onRefresh();
      setGrNumber("");
      setGrPoNumber("");
      setGrVendor("");
      setGrTotal("");
      setGrQty("1");
      setShowGrForm(false);
      onNotify("Receipt recorded and open invoices re-matched.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save receipt", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">3-Way & Contracts</h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Manage Purchase Orders, Goods Receipts (or Delivery Notes / Service Entry Sheets), and Master Service Contracts for 3-way and 4-way matching. Any change immediately re-evaluates the queue.
        </p>
      </div>

      {/* Purchase Orders */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-[#C8A96B]">
            Purchase Orders ({pos.length})
          </h3>
          <button
            type="button"
            onClick={() => setShowPoForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New PO
          </button>
        </div>

        {showPoForm && (
          <form
            onSubmit={handleAddPo}
            className="border border-[#252F3D] bg-[#080F1D] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <label className="block">
              <span className="text-xs text-[#929CAB]">PO Number</span>
              <input
                required
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                placeholder="PO-2024-3005"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Vendor Name</span>
              <input
                required
                value={poVendor}
                onChange={(e) => setPoVendor(e.target.value)}
                placeholder="Vendor Corp"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Order Date</span>
              <input
                type="date"
                required
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Total Amount</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={poTotal}
                onChange={(e) => setPoTotal(e.target.value)}
                placeholder="1500.00"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Quantity</span>
              <input
                type="number"
                step="1"
                min="1"
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Currency</span>
              <select
                value={poCurrency}
                onChange={(e) => setPoCurrency(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR</option>
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs text-[#929CAB]">Primary Line Description</span>
              <input
                value={poDesc}
                onChange={(e) => setPoDesc(e.target.value)}
                placeholder="Industrial parts or services"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
              >
                Save PO
              </button>
              <button
                type="button"
                onClick={() => setShowPoForm(false)}
                className="px-3 py-2 text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto border border-[#252F3D]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                <th className="py-2.5 px-4 font-medium">PO Number</th>
                <th className="py-2.5 px-4 font-medium">Vendor</th>
                <th className="py-2.5 px-4 font-medium">Order Date</th>
                <th className="py-2.5 px-4 font-medium text-right">Lines</th>
                <th className="py-2.5 px-4 font-medium text-right">Total</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
              {pos.map((po) => (
                <tr key={po.po_number} className="hover:bg-[#101827]/70 transition-colors">
                  <td className="py-3 px-4 font-mono-tabular text-[#F4F3EF]">
                    {po.po_number}
                  </td>
                  <td className="py-3 px-4 text-[#D9E0E8]">{po.vendor_name}</td>
                  <td className="py-3 px-4 font-mono-tabular text-[#929CAB]">
                    {po.order_date}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-right text-[#D9E0E8]">
                    {po.line_items.length}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-right text-[#F4F3EF]">
                    {formatMoney(po.total, po.currency)}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deletePo(po.po_number);
                          await onRefresh();
                          onNotify(`Removed ${po.po_number}.`);
                        } catch (err) {
                          onNotify(
                            err instanceof Error ? err.message : "Delete failed",
                            "error"
                          );
                        }
                      }}
                      aria-label={`Delete ${po.po_number}`}
                      className="text-[#929CAB] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Goods Receipts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-[#C8A96B]">
            Goods Receipts ({receipts.length})
          </h3>
          <button
            type="button"
            onClick={() => setShowGrForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Record Receipt
          </button>
        </div>

        {showGrForm && (
          <form
            onSubmit={handleAddReceipt}
            className="border border-[#252F3D] bg-[#080F1D] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            <label className="block">
              <span className="text-xs text-[#929CAB]">Receipt Number</span>
              <input
                required
                value={grNumber}
                onChange={(e) => setGrNumber(e.target.value)}
                placeholder="GR-9055"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Linked PO Number</span>
              <input
                required
                value={grPoNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setGrPoNumber(val);
                  const matched = pos.find(
                    (p) => p.po_number.toUpperCase() === val.toUpperCase()
                  );
                  if (matched && !grVendor) setGrVendor(matched.vendor_name);
                }}
                list="gr-pos"
                placeholder="PO-2024-2044"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
              <datalist id="gr-pos">
                {pos.map((p) => (
                  <option key={p.po_number} value={p.po_number}>
                    {p.vendor_name}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Vendor Name</span>
              <input
                required
                value={grVendor}
                onChange={(e) => setGrVendor(e.target.value)}
                placeholder="NovaTech Electronics"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Receipt Date</span>
              <input
                type="date"
                required
                value={grDate}
                onChange={(e) => setGrDate(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Total Received Value</span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={grTotal}
                onChange={(e) => setGrTotal(e.target.value)}
                placeholder="4200.00"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Total Units Received</span>
              <input
                type="number"
                step="1"
                min="1"
                value={grQty}
                onChange={(e) => setGrQty(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Document Type</span>
              <select
                value={grDocType}
                onChange={(e) =>
                  setGrDocType(
                    e.target.value as "goods_receipt" | "delivery_note" | "service_entry"
                  )
                }
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              >
                <option value="goods_receipt">Goods Receipt</option>
                <option value="delivery_note">Delivery Note</option>
                <option value="service_entry">Service Entry Sheet</option>
              </select>
            </label>
            <div className="sm:col-span-2 lg:col-span-2 flex items-end gap-2">
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
              >
                Save Receipt
              </button>
              <button
                type="button"
                onClick={() => setShowGrForm(false)}
                className="px-3 py-2 text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto border border-[#252F3D]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                <th className="py-2.5 px-4 font-medium">Receipt #</th>
                <th className="py-2.5 px-4 font-medium">PO Number</th>
                <th className="py-2.5 px-4 font-medium">Vendor</th>
                <th className="py-2.5 px-4 font-medium">Receipt Date</th>
                <th className="py-2.5 px-4 font-medium text-right">Qty</th>
                <th className="py-2.5 px-4 font-medium text-right">Received Value</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
              {receipts.map((rec) => {
                const qty = rec.line_items.reduce((s, li) => s + li.quantity, 0);
                return (
                  <tr
                    key={rec.receipt_number}
                    className="hover:bg-[#101827]/70 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono-tabular text-[#F4F3EF]">
                      {rec.receipt_number}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-[#C8A96B]">
                      {rec.po_number}
                    </td>
                    <td className="py-3 px-4 text-[#D9E0E8]">{rec.vendor_name}</td>
                    <td className="py-3 px-4 font-mono-tabular text-[#929CAB]">
                      {rec.receipt_date}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-right text-[#D9E0E8]">
                      {qty}
                    </td>
                    <td className="py-3 px-4 font-mono-tabular text-right text-[#F4F3EF]">
                      {formatMoney(rec.total_received, "USD")}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteReceipt(rec.receipt_number);
                            await onRefresh();
                            onNotify(`Removed ${rec.receipt_number}.`);
                          } catch (err) {
                            onNotify(
                              err instanceof Error ? err.message : "Delete failed",
                              "error"
                            );
                          }
                        }}
                        aria-label={`Delete ${rec.receipt_number}`}
                        className="text-[#929CAB] hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Contracts (4-Way Matching) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <h3 className="text-sm font-semibold text-[#C8A96B]">
            Contracts — 4-Way Matching ({contracts.length})
          </h3>
          <button
            type="button"
            onClick={() => setShowContractForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Contract
          </button>
        </div>

        {showContractForm && (
          <form
            onSubmit={handleAddContract}
            className="border border-[#252F3D] bg-[#080F1D] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <label className="block">
              <span className="text-xs text-[#929CAB]">Contract #</span>
              <input
                required
                value={cNumber}
                onChange={(e) => setCNumber(e.target.value)}
                placeholder="MSA-2025-ACME"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Vendor Name</span>
              <input
                required
                value={cVendor}
                onChange={(e) => setCVendor(e.target.value)}
                placeholder="Acme Industrial Supplies"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-xs text-[#929CAB]">Agreement Title</span>
              <input
                required
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
                placeholder="Annual Master Supply Agreement"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Start Date</span>
              <input
                type="date"
                required
                value={cStart}
                onChange={(e) => setCStart(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">End Date</span>
              <input
                type="date"
                required
                value={cEnd}
                onChange={(e) => setCEnd(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <label className="block">
              <span className="text-xs text-[#929CAB]">Ceiling Value</span>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={cMaxVal}
                onChange={(e) => setCMaxVal(e.target.value)}
                placeholder="50000"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
            <div className="flex items-end gap-2">
              <select
                value={cCurrency}
                onChange={(e) => setCCurrency(e.target.value)}
                className="bg-[#030509] border border-[#252F3D] px-2.5 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setShowContractForm(false)}
                className="px-2 py-2 text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        <div className="overflow-x-auto border border-[#252F3D]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                <th className="py-2.5 px-4 font-medium">Contract #</th>
                <th className="py-2.5 px-4 font-medium">Vendor</th>
                <th className="py-2.5 px-4 font-medium">Agreement</th>
                <th className="py-2.5 px-4 font-medium">Term</th>
                <th className="py-2.5 px-4 font-medium text-right">Ceiling</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
              {contracts.map((c) => (
                <tr key={c.contract_number} className="hover:bg-[#101827]/70 transition-colors">
                  <td className="py-3 px-4 font-mono-tabular text-[#F4F3EF]">
                    {c.contract_number}
                  </td>
                  <td className="py-3 px-4 text-[#D9E0E8]">{c.vendor_name}</td>
                  <td className="py-3 px-4 text-[#AAB7C8]">{c.title}</td>
                  <td className="py-3 px-4 font-mono-tabular text-[#929CAB]">
                    {c.start_date} – {c.end_date}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-right text-[#F4F3EF]">
                    {formatMoney(c.max_value, c.currency)}
                  </td>
                  <td
                    className={`py-3 px-4 capitalize font-medium ${
                      c.status === "active"
                        ? "text-emerald-400"
                        : c.status === "expired"
                          ? "text-rose-400"
                          : "text-amber-300"
                    }`}
                  >
                    {c.status}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await deleteContract(c.contract_number);
                          await onRefresh();
                          onNotify(`Removed ${c.contract_number}.`);
                        } catch (err) {
                          onNotify(
                            err instanceof Error ? err.message : "Delete failed",
                            "error"
                          );
                        }
                      }}
                      aria-label={`Delete ${c.contract_number}`}
                      className="text-[#929CAB] hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
