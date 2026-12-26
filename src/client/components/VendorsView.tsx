import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  MessageSquare,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  addVendorCommunication,
  addVendorDocument,
  createVendor,
  deleteVendor,
  deleteVendorDocument,
  updateVendor,
} from "../api";
import {
  formatCompactUsd,
  formatMoney,
  formatShortTimestamp,
  matchStatusLabel,
  matchStatusTextColor,
  vendorStatusColor,
} from "../format";
import type {
  DuplicateVendorPair,
  QueueItem,
  VendorCommunication,
  VendorDocument,
  VendorScorecard,
} from "../types";

interface VendorsViewProps {
  vendors: VendorScorecard[];
  duplicates: DuplicateVendorPair[];
  items: QueueItem[];
  onOpenInvoice: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "ok" | "error") => void;
}

type VendorDetailTab = "invoices" | "rules" | "documents" | "comms";

export default function VendorsView({
  vendors,
  duplicates,
  items,
  onOpenInvoice,
  onRefresh,
  onNotify,
}: VendorsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<VendorDetailTab>("invoices");

  // Vendor detail form states
  const [ruleTolPct, setRuleTolPct] = useState("");
  const [ruleRequirePo, setRuleRequirePo] = useState(false);
  const [commChannel, setCommChannel] = useState<VendorCommunication["channel"]>("email");
  const [commSummary, setCommSummary] = useState("");
  const [docType, setDocType] = useState<VendorDocument["doc_type"]>("W-9");
  const [docRef, setDocRef] = useState("");
  const [docStatus, setDocStatus] = useState<VendorDocument["status"]>("verified");

  const [name, setName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [terms, setTerms] = useState("Net 30");
  const [department, setDepartment] = useState("Operations");
  const [currency, setCurrency] = useState("USD");
  const [bankAccount, setBankAccount] = useState("");
  const [bankRouting, setBankRouting] = useState("");
  const [notes, setNotes] = useState("");

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await createVendor({
        name: name.trim(),
        tax_id: taxId.trim() || "Pending",
        payment_terms: terms.trim() || "Net 30",
        department: department.trim() || "Operations",
        preferred_currency: currency,
        bank_account: bankAccount.trim() || undefined,
        bank_routing: bankRouting.trim() || undefined,
        notes: notes.trim(),
        verification_status: "pending",
      });
      await onRefresh();
      setName("");
      setTaxId("");
      setTerms("Net 30");
      setDepartment("Operations");
      setBankAccount("");
      setBankRouting("");
      setNotes("");
      setShowForm(false);
      onNotify("Vendor registered (banking details masked on storage).");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to create vendor", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(
    vendor: VendorScorecard,
    status: "verified" | "flagged" | "pending"
  ) {
    if (busy) return;
    setBusy(true);
    try {
      await updateVendor(vendor.id, { verification_status: status });
      await onRefresh();
      onNotify(`Updated ${vendor.name} status to ${status}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setBusy(false);
    }
  }

  const selectedVendor = useMemo(
    () => vendors.find((v) => v.id === selectedVendorId) ?? null,
    [vendors, selectedVendorId]
  );

  const selectedVendorInvoices = useMemo(() => {
    if (!selectedVendor) return [];
    const target = selectedVendor.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    return items.filter((item) => {
      const inv = item.invoice.vendor_name.toLowerCase().replace(/[^a-z0-9]/g, "");
      return inv.includes(target.slice(0, 6)) || target.includes(inv.slice(0, 6));
    });
  }, [selectedVendor, items]);

  function openVendorPanel(v: VendorScorecard) {
    setSelectedVendorId(v.id);
    setRuleTolPct(
      v.custom_amount_tolerance_pct != null
        ? String(Math.round(v.custom_amount_tolerance_pct * 1000) / 10)
        : ""
    );
    setRuleRequirePo(Boolean(v.require_po));
    setDetailTab("invoices");
  }

  async function handleSaveRules(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVendor || busy) return;
    setBusy(true);
    try {
      const parsed = ruleTolPct.trim() === "" ? null : Number.parseFloat(ruleTolPct) / 100;
      await updateVendor(selectedVendor.id, {
        custom_amount_tolerance_pct:
          parsed !== null && Number.isFinite(parsed) ? parsed : null,
        require_po: ruleRequirePo,
      });
      await onRefresh();
      onNotify(`Saved matching rules for ${selectedVendor.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save rules", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddComm(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVendor || !commSummary.trim() || busy) return;
    setBusy(true);
    try {
      await addVendorCommunication(selectedVendor.id, {
        channel: commChannel,
        summary: commSummary.trim(),
      });
      setCommSummary("");
      await onRefresh();
      onNotify("Vendor communication logged.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to log communication", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVendor || !docRef.trim() || busy) return;
    setBusy(true);
    try {
      await addVendorDocument(selectedVendor.id, {
        doc_type: docType,
        reference: docRef.trim(),
        status: docStatus,
      });
      setDocRef("");
      await onRefresh();
      onNotify(`Added ${docType} record for ${selectedVendor.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to add document", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl text-[#F4F3EF]">
            Vendor Intelligence
          </h2>
          <p className="mt-1 text-sm text-[#929CAB]">
            Vendor master database with masked remittance accounts, duplicate vendor detection, verification status controls, and live AP exception scorecards.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Vendor
        </button>
      </div>

      {/* Duplicate Vendor Alert Banner */}
      {duplicates.length > 0 && (
        <div className="border border-amber-500/40 bg-amber-950/20 px-5 py-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {duplicates.length} Potential Duplicate Vendor Pair(s) Detected
            </span>
          </div>
          <div className="space-y-1 text-xs text-[#D9E0E8]">
            {duplicates.map((pair) => (
              <p key={`${pair.vendor_a_id}-${pair.vendor_b_id}`}>
                <span className="font-medium text-[#F4F3EF]">{pair.vendor_a_name}</span>
                {" ↔ "}
                <span className="font-medium text-[#F4F3EF]">{pair.vendor_b_name}</span>
                <span className="text-[#929CAB]"> · {pair.reason}</span>
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Add Vendor Form */}
      {showForm && (
        <form
          onSubmit={handleAdd}
          className="border border-[#252F3D] bg-[#080F1D] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <label className="block sm:col-span-2">
            <span className="text-xs text-[#929CAB]">Vendor Legal Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Acme Industrial Supplies"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Tax ID / EIN</span>
            <input
              value={taxId}
              onChange={(e) => setTaxId(e.target.value)}
              placeholder="US-XX-XXXXXXX"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Payment Terms</span>
            <input
              value={terms}
              onChange={(e) => setTerms(e.target.value)}
              placeholder="Net 30"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Department</span>
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Manufacturing"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Currency</span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
              <option value="GBP">GBP</option>
              <option value="INR">INR</option>
            </select>
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Bank Account (auto-masked)</span>
            <input
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="Last 4 digits saved only"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block">
            <span className="text-xs text-[#929CAB]">Routing # (auto-masked)</span>
            <input
              value={bankRouting}
              onChange={(e) => setBankRouting(e.target.value)}
              placeholder="Last 4 digits saved only"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <label className="block sm:col-span-2 lg:col-span-3">
            <span className="text-xs text-[#929CAB]">Compliance Notes</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Supplier profile, SLA terms, or audit remarks"
              className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
            >
              Save Vendor
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3 py-2 text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Vendor Master Scorecard Table */}
      <div className="overflow-x-auto border border-[#252F3D]">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
              <th className="py-3 px-4 font-medium">Vendor</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium">Terms · Bank</th>
              <th className="py-3 px-4 font-medium text-right">Invoices</th>
              <th className="py-3 px-4 font-medium text-right">Spend</th>
              <th className="py-3 px-4 font-medium text-right">Exc. Rate</th>
              <th className="py-3 px-4 font-medium text-right">Avg Score</th>
              <th className="py-3 px-4 font-medium text-right">Controls</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
            {vendors.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[#929CAB]">
                  No vendors registered in the Vendor Master yet.
                </td>
              </tr>
            ) : (
              vendors.map((v) => {
                const isSelected = selectedVendorId === v.id;
                return (
                <tr
                  key={v.id}
                  onClick={() => openVendorPanel(v)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? "bg-[#101827] ring-1 ring-inset ring-[#C8A96B]/40" : "hover:bg-[#101827]/70"
                  }`}
                >
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-[#F4F3EF]">{v.name}</p>
                    <p className="text-[11px] font-mono text-[#929CAB]">
                      {v.tax_id} · {v.department}
                      {v.require_po ? " · PO Req" : ""}
                    </p>
                    {v.notes && (
                      <p className="mt-0.5 text-[11px] text-[#AAB7C8] max-w-xs truncate">
                        {v.notes}
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className={`font-medium capitalize ${vendorStatusColor(v.verification_status)}`}>
                      {v.verification_status}
                    </span>
                    {v.high_risk_count > 0 && (
                      <p className="text-[11px] text-rose-400">
                        {v.high_risk_count} high-risk inv
                      </p>
                    )}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular text-[#D9E0E8]">
                    {v.payment_terms} · {v.bank_account_masked}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular text-right text-[#D9E0E8]">
                    {v.invoice_count}
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular text-right text-[#F4F3EF]">
                    {formatCompactUsd(v.total_spend)}
                  </td>
                  <td
                    className={`py-3.5 px-4 font-mono-tabular text-right ${
                      v.exception_rate > 40
                        ? "text-rose-400"
                        : v.exception_rate > 15
                          ? "text-amber-300"
                          : "text-emerald-400"
                    }`}
                  >
                    {v.exception_rate.toFixed(1)}%
                  </td>
                  <td className="py-3.5 px-4 font-mono-tabular text-right text-[#C8A96B]">
                    {v.avg_match_score.toFixed(1)}
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="inline-flex items-center gap-2">
                      {v.verification_status !== "verified" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleStatusChange(v, "verified")}
                          title="Mark verified"
                          className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verify
                        </button>
                      )}
                      {v.verification_status !== "flagged" && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleStatusChange(v, "flagged")}
                          title="Flag for compliance review"
                          className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          Flag
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await deleteVendor(v.id);
                            if (selectedVendorId === v.id) setSelectedVendorId(null);
                            await onRefresh();
                            onNotify(`Removed vendor ${v.name}.`);
                          } catch (err) {
                            onNotify(
                              err instanceof Error ? err.message : "Delete failed",
                              "error"
                            );
                          } finally {
                            setBusy(false);
                          }
                        }}
                        aria-label={`Delete ${v.name}`}
                        className="text-[#929CAB] hover:text-rose-400 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Vendor Detail Intelligence Panel (E) */}
      {selectedVendor && (
        <section className="border border-[#252F3D] bg-[#080F1D]">
          <div className="px-5 py-4 border-b border-[#252F3D] bg-[#0B1322] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-2xl text-[#F4F3EF]">{selectedVendor.name}</h3>
              <p className="text-xs font-mono text-[#929CAB]">
                {selectedVendor.tax_id} · {selectedVendor.payment_terms} · Bank {selectedVendor.bank_account_masked} (routing {selectedVendor.bank_routing_masked})
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedVendorId(null)}
              className="text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
            >
              Close Panel
            </button>
          </div>

          <div className="px-5 flex items-center gap-6 border-b border-[#252F3D] overflow-x-auto">
            {(
              [
                { id: "invoices", label: `Invoice History (${selectedVendorInvoices.length})` },
                { id: "rules", label: "Matching Rules", icon: SlidersHorizontal },
                { id: "documents", label: `Documents (${selectedVendor.documents?.length ?? 0})`, icon: FileCheck2 },
                { id: "comms", label: `Communications (${selectedVendor.communications?.length ?? 0})`, icon: MessageSquare },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setDetailTab(t.id)}
                className={`py-3 text-xs font-medium border-b-2 whitespace-nowrap cursor-pointer ${
                  detailTab === t.id
                    ? "border-[#C8A96B] text-[#F4F3EF]"
                    : "border-transparent text-[#929CAB] hover:text-[#D9E0E8]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="p-5">
            {detailTab === "invoices" && (
              selectedVendorInvoices.length === 0 ? (
                <p className="text-xs text-[#929CAB]">No invoices matched to this vendor yet.</p>
              ) : (
                <div className="divide-y divide-[#252F3D] border border-[#252F3D]">
                  {selectedVendorInvoices.map((item) => (
                    <div key={item.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 bg-[#0B1322]">
                      <div className="text-xs space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-[#F4F3EF]">{item.invoice.invoice_number}</span>
                          <span className={matchStatusTextColor(item.match_result.status)}>
                            {matchStatusLabel(item.match_result.status)}
                          </span>
                          <span className="font-mono-tabular text-[#929CAB]">{item.invoice.invoice_date}</span>
                        </div>
                        <p className="text-[11px] text-[#929CAB]">
                          PO: {item.invoice.po_number ?? "None"} · Score {item.match_result.overall_score.toFixed(0)}/100
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono-tabular text-xs text-[#F4F3EF]">
                          {formatMoney(item.invoice.total, item.invoice.currency)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(item.id)}
                          className="inline-flex items-center gap-1 text-xs text-[#C8A96B] hover:underline cursor-pointer"
                        >
                          Open <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {detailTab === "rules" && (
              <form onSubmit={handleSaveRules} className="max-w-lg space-y-4 text-xs">
                <label className="block">
                  <span className="text-[#929CAB]">Custom Amount Variance Tolerance (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="50"
                    value={ruleTolPct}
                    onChange={(e) => setRuleTolPct(e.target.value)}
                    placeholder="Leave blank to use global policy"
                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                  />
                </label>
                <label className="flex items-center gap-2 text-[#D9E0E8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleRequirePo}
                    onChange={(e) => setRuleRequirePo(e.target.checked)}
                    className="accent-[#C8A96B]"
                  />
                  Require Purchase Order on every invoice from this vendor
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
                >
                  Save Vendor Rules
                </button>
              </form>
            )}

            {detailTab === "documents" && (
              <div className="space-y-4">
                <form onSubmit={handleAddDoc} className="flex flex-wrap items-end gap-2 text-xs">
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as VendorDocument["doc_type"])}
                    className="bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
                  >
                    <option value="W-9">W-9</option>
                    <option value="COI">COI</option>
                    <option value="MSA">MSA</option>
                    <option value="NDA">NDA</option>
                    <option value="Bank Letter">Bank Letter</option>
                    <option value="Other">Other</option>
                  </select>
                  <input
                    value={docRef}
                    onChange={(e) => setDocRef(e.target.value)}
                    placeholder="Reference ID / filename / expiry note"
                    className="flex-1 min-w-[200px] bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
                  />
                  <select
                    value={docStatus}
                    onChange={(e) => setDocStatus(e.target.value as VendorDocument["status"])}
                    className="bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
                  >
                    <option value="verified">Verified</option>
                    <option value="pending">Pending</option>
                    <option value="expired">Expired</option>
                  </select>
                  <button
                    type="submit"
                    disabled={busy || !docRef.trim()}
                    className="px-3.5 py-2 font-semibold bg-[#C8A96B] text-[#030509] cursor-pointer disabled:opacity-50"
                  >
                    Add Document
                  </button>
                </form>

                {(selectedVendor.documents?.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#929CAB]">No compliance documents recorded for this vendor.</p>
                ) : (
                  <div className="divide-y divide-[#252F3D] border border-[#252F3D]">
                    {selectedVendor.documents?.map((d) => (
                      <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs bg-[#0B1322]">
                        <div>
                          <span className="font-mono font-semibold text-[#C8A96B]">{d.doc_type}</span>
                          <span className="mx-2 text-[#252F3D]">·</span>
                          <span className="text-[#F4F3EF]">{d.reference}</span>
                          <span className="mx-2 text-[#252F3D]">·</span>
                          <span className={d.status === "verified" ? "text-emerald-400" : d.status === "expired" ? "text-rose-400" : "text-amber-300"}>
                            {d.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteVendorDocument(selectedVendor.id, d.id);
                            await onRefresh();
                            onNotify(`Removed ${d.doc_type} reference.`);
                          }}
                          className="text-[#929CAB] hover:text-rose-400 cursor-pointer"
                          aria-label="Remove document"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {detailTab === "comms" && (
              <div className="space-y-4">
                <form onSubmit={handleAddComm} className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={commChannel}
                    onChange={(e) => setCommChannel(e.target.value as VendorCommunication["channel"])}
                    className="bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
                  >
                    <option value="email">Email</option>
                    <option value="phone">Phone</option>
                    <option value="portal">Vendor Portal</option>
                    <option value="internal">Internal Note</option>
                  </select>
                  <input
                    value={commSummary}
                    onChange={(e) => setCommSummary(e.target.value)}
                    placeholder="Log vendor callback, bank verification, or dispute note..."
                    className="flex-1 min-w-[220px] bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
                  />
                  <button
                    type="submit"
                    disabled={busy || !commSummary.trim()}
                    className="px-3.5 py-2 font-semibold bg-[#C8A96B] text-[#030509] cursor-pointer disabled:opacity-50"
                  >
                    Log Entry
                  </button>
                </form>

                {(selectedVendor.communications?.length ?? 0) === 0 ? (
                  <p className="text-xs text-[#929CAB]">No vendor communications logged yet.</p>
                ) : (
                  <div className="divide-y divide-[#252F3D] border border-[#252F3D]">
                    {selectedVendor.communications?.map((c) => (
                      <div key={c.id} className="px-4 py-3 text-xs bg-[#0B1322] space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#C8A96B] capitalize">{c.channel} · {c.author}</span>
                          <span className="font-mono-tabular text-[#929CAB]">{formatShortTimestamp(c.timestamp)}</span>
                        </div>
                        <p className="text-[#D9E0E8]">{c.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
