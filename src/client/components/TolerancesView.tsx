import { useEffect, useState } from "react";
import { saveApprovalPolicy, saveTolerances } from "../api";
import type { ApprovalPolicy, ToleranceConfig } from "../types";

interface TolerancesViewProps {
  tolerances: ToleranceConfig;
  approvalPolicy: ApprovalPolicy;
  onUpdated: () => Promise<void>;
  onNotify: (message: string, tone?: "ok" | "error") => void;
}

export default function TolerancesView({
  tolerances,
  approvalPolicy,
  onUpdated,
  onNotify,
}: TolerancesViewProps) {
  const [pct, setPct] = useState(String(Math.round(tolerances.amount_tolerance_pct * 1000) / 10));
  const [abs, setAbs] = useState(String(tolerances.amount_tolerance_abs));
  const [qty, setQty] = useState(String(tolerances.qty_tolerance));
  const [taxPct, setTaxPct] = useState(
    String(Math.round((tolerances.tax_tolerance_pct ?? 0.01) * 1000) / 10)
  );
  const [ocr, setOcr] = useState(String(Math.round(tolerances.ocr_confidence_threshold * 100)));

  const [autoLimit, setAutoLimit] = useState(String(approvalPolicy.auto_approve_limit));
  const [mgrLimit, setMgrLimit] = useState(String(approvalPolicy.manager_threshold));
  const [cfoLimit, setCfoLimit] = useState(String(approvalPolicy.cfo_threshold));
  const [slaCritical, setSlaCritical] = useState(String(approvalPolicy.sla_hours_critical));
  const [slaStandard, setSlaStandard] = useState(String(approvalPolicy.sla_hours_standard));
  const [delActive, setDelActive] = useState(Boolean(approvalPolicy.delegation?.active));
  const [delFromRole, setDelFromRole] = useState<"AP Manager" | "Department Manager" | "CFO Approval">(
    approvalPolicy.delegation?.from_role ?? "Department Manager"
  );
  const [delTo, setDelTo] = useState(approvalPolicy.delegation?.delegate_to ?? "");
  const [delUntil, setDelUntil] = useState(approvalPolicy.delegation?.until_date ?? "");

  const [busyTol, setBusyTol] = useState(false);
  const [busyPolicy, setBusyPolicy] = useState(false);

  useEffect(() => {
    setPct(String(Math.round(tolerances.amount_tolerance_pct * 1000) / 10));
    setAbs(String(tolerances.amount_tolerance_abs));
    setQty(String(tolerances.qty_tolerance));
    setTaxPct(String(Math.round((tolerances.tax_tolerance_pct ?? 0.01) * 1000) / 10));
    setOcr(String(Math.round(tolerances.ocr_confidence_threshold * 100)));
  }, [tolerances]);

  useEffect(() => {
    setAutoLimit(String(approvalPolicy.auto_approve_limit));
    setMgrLimit(String(approvalPolicy.manager_threshold));
    setCfoLimit(String(approvalPolicy.cfo_threshold));
    setSlaCritical(String(approvalPolicy.sla_hours_critical));
    setSlaStandard(String(approvalPolicy.sla_hours_standard));
    setDelActive(Boolean(approvalPolicy.delegation?.active));
    setDelFromRole(approvalPolicy.delegation?.from_role ?? "Department Manager");
    setDelTo(approvalPolicy.delegation?.delegate_to ?? "");
    setDelUntil(approvalPolicy.delegation?.until_date ?? "");
  }, [approvalPolicy]);

  async function handleSaveTolerances(e: React.FormEvent) {
    e.preventDefault();
    if (busyTol) return;
    setBusyTol(true);
    try {
      await saveTolerances({
        amount_tolerance_pct: (Number.parseFloat(pct) || 0) / 100,
        amount_tolerance_abs: Number.parseFloat(abs) || 0,
        qty_tolerance: Number.parseFloat(qty) || 0,
        tax_tolerance_pct: (Number.parseFloat(taxPct) || 0) / 100,
        ocr_confidence_threshold: (Number.parseFloat(ocr) || 75) / 100,
      });
      await onUpdated();
      onNotify("Matching tolerance rules saved and queue re-evaluated.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save tolerances", "error");
    } finally {
      setBusyTol(false);
    }
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    if (busyPolicy) return;
    setBusyPolicy(true);
    try {
      await saveApprovalPolicy({
        auto_approve_limit: Number.parseFloat(autoLimit) || 2500,
        manager_threshold: Number.parseFloat(mgrLimit) || 5000,
        cfo_threshold: Number.parseFloat(cfoLimit) || 25000,
        sla_hours_critical: Number.parseFloat(slaCritical) || 4,
        sla_hours_standard: Number.parseFloat(slaStandard) || 48,
        delegation: {
          from_role: delFromRole,
          delegate_to: delTo.trim(),
          until_date: delUntil,
          active: delActive && Boolean(delTo.trim()),
        },
      });
      await onUpdated();
      onNotify("Approval & SLA policy updated across all active invoices.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save policy", "error");
    } finally {
      setBusyPolicy(false);
    }
  }

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">Policy & Tolerances</h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Configure matching variance tolerances, tax check allowances, OCR thresholds, multi-level approval limits, and SLA response windows. Saving recalculates every invoice in the queue immediately.
        </p>
      </div>

      {/* Matching Tolerances */}
      <form
        onSubmit={handleSaveTolerances}
        className="border border-[#252F3D] bg-[#080F1D] divide-y divide-[#252F3D]"
      >
        <div className="px-5 py-3.5 bg-[#0B1322]">
          <h3 className="text-xs font-semibold text-[#C8A96B]">
            3-Way & 4-Way Matching Tolerances
          </h3>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Amount Variance (%)</p>
            <p className="text-xs text-[#929CAB]">
              Percentage difference allowed between invoice total and PO total.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="0.5"
              min="0"
              max="50"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              className="w-24 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">%</span>
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Absolute Amount Tolerance</p>
            <p className="text-xs text-[#929CAB]">
              Fixed rounding allowance before an amount exception triggers.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#929CAB]">$</span>
            <input
              type="number"
              step="0.5"
              min="0"
              max="10000"
              value={abs}
              onChange={(e) => setAbs(e.target.value)}
              className="w-24 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Tax Arithmetic Tolerance (%)</p>
            <p className="text-xs text-[#929CAB]">
              Tolerance between subtotal + tax + freight and stated invoice total.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="0.5"
              min="0"
              max="15"
              value={taxPct}
              onChange={(e) => setTaxPct(e.target.value)}
              className="w-24 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">%</span>
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Quantity Variance Allowance</p>
            <p className="text-xs text-[#929CAB]">
              Maximum unit overage allowed above goods receipt quantity.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="0.01"
              min="0"
              max="1000"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-24 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">units</span>
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Minimum OCR Confidence</p>
            <p className="text-xs text-[#929CAB]">
              Extractions below this score are flagged for manual PDF verification.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="1"
              min="10"
              max="99"
              value={ocr}
              onChange={(e) => setOcr(e.target.value)}
              className="w-24 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">%</span>
          </label>
        </div>

        <div className="px-5 py-4 bg-[#0B1322] flex items-center justify-between gap-4">
          <p className="text-xs text-[#929CAB]">
            Duplicates and unverified vendor mismatches always remain Critical regardless of tolerance.
          </p>
          <button
            type="submit"
            disabled={busyTol}
            className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {busyTol ? "Saving..." : "Save Tolerances"}
          </button>
        </div>
      </form>

      {/* Approval & SLA Policy */}
      <form
        onSubmit={handleSavePolicy}
        className="border border-[#252F3D] bg-[#080F1D] divide-y divide-[#252F3D]"
      >
        <div className="px-5 py-3.5 bg-[#0B1322]">
          <h3 className="text-xs font-semibold text-[#C8A96B]">
            Approval Routing & SLA Thresholds
          </h3>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Auto-Approve Eligible Limit</p>
            <p className="text-xs text-[#929CAB]">
              Clean matches below this amount are labeled ready for fast-track approval.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#929CAB]">$</span>
            <input
              type="number"
              step="100"
              min="0"
              value={autoLimit}
              onChange={(e) => setAutoLimit(e.target.value)}
              className="w-28 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Department Manager Threshold</p>
            <p className="text-xs text-[#929CAB]">
              Also governs split-invoice threshold evasion detection in the risk engine.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#929CAB]">$</span>
            <input
              type="number"
              step="500"
              min="100"
              value={mgrLimit}
              onChange={(e) => setMgrLimit(e.target.value)}
              className="w-28 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">CFO Approval Threshold</p>
            <p className="text-xs text-[#929CAB]">
              Invoices above this value route to executive CFO sign-off.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#929CAB]">$</span>
            <input
              type="number"
              step="1000"
              min="1000"
              value={cfoLimit}
              onChange={(e) => setCfoLimit(e.target.value)}
              className="w-28 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Critical Exception SLA</p>
            <p className="text-xs text-[#929CAB]">
              Target resolution window (hours) for duplicates and critical risks.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="1"
              min="1"
              max="168"
              value={slaCritical}
              onChange={(e) => setSlaCritical(e.target.value)}
              className="w-20 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">hrs</span>
          </label>
        </div>

        <div className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-[#F4F3EF]">Standard Review SLA</p>
            <p className="text-xs text-[#929CAB]">
              Target resolution window (hours) for non-critical AP reviews.
            </p>
          </div>
          <label className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              step="1"
              min="4"
              max="720"
              value={slaStandard}
              onChange={(e) => setSlaStandard(e.target.value)}
              className="w-20 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-right text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
            />
            <span className="text-xs text-[#929CAB]">hrs</span>
          </label>
        </div>

        <div className="p-5 space-y-3">
          <label className="flex items-center gap-2 text-sm font-medium text-[#F4F3EF] cursor-pointer">
            <input
              type="checkbox"
              checked={delActive}
              onChange={(e) => setDelActive(e.target.checked)}
              className="accent-[#C8A96B]"
            />
            Enable Temporary Approval Delegation
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="block">
              <span className="text-[#929CAB]">From Role</span>
              <select
                value={delFromRole}
                onChange={(e) =>
                  setDelFromRole(
                    e.target.value as "AP Manager" | "Department Manager" | "CFO Approval"
                  )
                }
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
              >
                <option value="AP Manager">AP Manager</option>
                <option value="Department Manager">Department Manager</option>
                <option value="CFO Approval">CFO Approval</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#929CAB]">Delegate To</span>
              <input
                value={delTo}
                onChange={(e) => setDelTo(e.target.value)}
                placeholder="e.g. Controller / VP Finance"
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-[#F4F3EF]"
              />
            </label>
            <label className="block">
              <span className="text-[#929CAB]">Active Until</span>
              <input
                type="date"
                value={delUntil}
                onChange={(e) => setDelUntil(e.target.value)}
                className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 font-mono text-[#F4F3EF]"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-4 bg-[#0B1322] flex items-center justify-between gap-4">
          <p className="text-xs text-[#929CAB]">
            AI never silently executes payments or bypasses approval policy.
          </p>
          <button
            type="submit"
            disabled={busyPolicy}
            className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            {busyPolicy ? "Saving..." : "Save Approval Policy"}
          </button>
        </div>
      </form>
    </div>
  );
}
