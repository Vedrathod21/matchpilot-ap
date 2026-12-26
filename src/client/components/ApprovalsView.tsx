import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, PauseCircle, ShieldAlert } from "lucide-react";
import { bulkApproveQueue, setPaymentRelease } from "../api";
import {
  formatCompactUsd,
  formatMoney,
  matchStatusLabel,
  matchStatusTextColor,
  riskLevelLabel,
  riskLevelTextColor,
} from "../format";
import type { ApprovalPolicy, QueueItem } from "../types";

interface ApprovalsViewProps {
  items: QueueItem[];
  approvalPolicy: ApprovalPolicy;
  onOpenInvoice: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "ok" | "error") => void;
}

type ApprovalTab = "pending" | "payments";

export default function ApprovalsView({
  items,
  approvalPolicy,
  onOpenInvoice,
  onRefresh,
  onNotify,
}: ApprovalsViewProps) {
  const [tab, setTab] = useState<ApprovalTab>("pending");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkNote, setBulkNote] = useState("");
  const [busy, setBusy] = useState(false);

  const pendingItems = useMemo(
    () =>
      items.filter(
        (i) => i.workflow_state === "needs_review" || i.workflow_state === "escalated"
      ),
    [items]
  );

  const filteredPending = useMemo(() => {
    if (tierFilter === "all") return pendingItems;
    return pendingItems.filter((i) => (i.sla?.approval_tier ?? "AP Clerk") === tierFilter);
  }, [pendingItems, tierFilter]);

  const approvedItems = useMemo(
    () =>
      items.filter(
        (i) => i.workflow_state === "approved" || i.payment_release_status === "held"
      ),
    [items]
  );

  const eligibleBulkIds = useMemo(
    () =>
      filteredPending
        .filter(
          (i) =>
            !i.match_result.exceptions.some((e) => e.severity === "critical") &&
            i.risk_assessment?.level !== "critical"
        )
        .map((i) => i.id),
    [filteredPending]
  );

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleBulkApprove() {
    if (selectedIds.length === 0 || busy) return;
    setBusy(true);
    try {
      const res = await bulkApproveQueue(selectedIds, bulkNote.trim() || undefined);
      setSelectedIds([]);
      setBulkNote("");
      await onRefresh();
      const skipMsg =
        res.skipped.length > 0 ? ` (${res.skipped.length} blocked/skipped)` : "";
      onNotify(`Approved ${res.approved_ids.length} invoice(s)${skipMsg}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Bulk approval failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handlePaymentAction(id: string, action: "authorize" | "hold") {
    if (busy) return;
    setBusy(true);
    try {
      await setPaymentRelease(id, action);
      await onRefresh();
      onNotify(
        action === "authorize"
          ? "Staged for payment release batch (no external transfer executed)."
          : "Payment release placed on hold."
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Payment update failed", "error");
    } finally {
      setBusy(false);
    }
  }

  const readyValue = approvedItems
    .filter((i) => i.payment_release_status !== "held")
    .reduce((s, i) => s + i.invoice.total, 0);
  const stagedCount = approvedItems.filter(
    (i) => i.payment_release_status === "authorized_staging"
  ).length;
  const heldCount = approvedItems.filter(
    (i) => i.payment_release_status === "held" || i.workflow_state === "on_hold"
  ).length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">
          Approvals & Payment Preparation
        </h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Multi-level approval routing, bulk non-critical approvals, active delegation visibility, and payment release staging. No funds are ever transferred without explicit external payment rails.
        </p>
      </div>

      {/* Active Delegation Banner */}
      {approvalPolicy.delegation?.active && (
        <div className="border border-[#C8A96B]/40 bg-[#101827] px-5 py-3 text-xs text-[#D9E0E8]">
          Active approval delegation:{" "}
          <span className="font-semibold text-[#C8A96B]">
            {approvalPolicy.delegation.from_role}
          </span>{" "}
          delegated to{" "}
          <span className="font-semibold text-[#F4F3EF]">
            {approvalPolicy.delegation.delegate_to}
          </span>
          {approvalPolicy.delegation.until_date
            ? ` through ${approvalPolicy.delegation.until_date}.`
            : "."}
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#252F3D] bg-[#080F1D]">
        <div className="px-5 py-4 border-b sm:border-b-0 sm:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Pending Approval</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-[#C8A96B]">
            {pendingItems.length}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            {eligibleBulkIds.length} eligible for bulk non-critical approval
          </p>
        </div>
        <div className="px-5 py-4 border-b sm:border-b-0 sm:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Approved Payment Pool</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-emerald-400">
            {formatCompactUsd(readyValue)}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">{stagedCount} staged for batch release</p>
        </div>
        <div className="px-5 py-4">
          <p className="text-xs text-[#929CAB]">Payment Holds</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-amber-300">
            {heldCount}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">Blocked pending compliance sign-off</p>
        </div>
      </div>

      {/* Tabs & Tier Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex border border-[#252F3D] bg-[#080F1D] p-1">
          <button
            type="button"
            onClick={() => setTab("pending")}
            className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              tab === "pending" ? "bg-[#141E30] text-[#C8A96B]" : "text-[#929CAB] hover:text-[#F4F3EF]"
            }`}
          >
            Approval Center ({pendingItems.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("payments")}
            className={`px-3.5 py-1.5 text-xs font-medium cursor-pointer ${
              tab === "payments" ? "bg-[#141E30] text-[#C8A96B]" : "text-[#929CAB] hover:text-[#F4F3EF]"
            }`}
          >
            Payment Preparation ({approvedItems.length})
          </button>
        </div>

        {tab === "pending" && (
          <select
            aria-label="Filter by approval tier"
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value)}
            className="bg-[#080F1D] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] cursor-pointer"
          >
            <option value="all">All Approval Tiers</option>
            <option value="Auto-Approve">Auto-Approve</option>
            <option value="AP Clerk">AP Clerk</option>
            <option value="Department Manager">Department Manager</option>
            <option value="CFO Approval">CFO Approval</option>
          </select>
        )}
      </div>

      {tab === "pending" ? (
        <div className="space-y-4">
          {selectedIds.length > 0 && (
            <div className="border border-[#C8A96B]/40 bg-[#080F1D] px-5 py-3.5 flex flex-wrap items-center gap-3">
              <span className="text-xs text-[#F4F3EF] font-medium">
                {selectedIds.length} selected
              </span>
              <input
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="Optional approval batch note..."
                className="flex-1 min-w-[200px] bg-[#030509] border border-[#252F3D] px-3 py-1.5 text-xs text-[#F4F3EF]"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBulkApprove()}
                className="px-4 py-1.5 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] cursor-pointer disabled:opacity-50"
              >
                Approve Selected (Non-Critical)
              </button>
            </div>
          )}

          <div className="overflow-x-auto border border-[#252F3D]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all eligible invoices"
                      checked={
                        eligibleBulkIds.length > 0 &&
                        eligibleBulkIds.every((id) => selectedIds.includes(id))
                      }
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? eligibleBulkIds : [])
                      }
                      className="accent-[#C8A96B]"
                    />
                  </th>
                  <th className="py-3 px-4 font-medium">Invoice · Vendor</th>
                  <th className="py-3 px-4 font-medium">Tier</th>
                  <th className="py-3 px-4 font-medium">Match / Risk</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-right">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                {filteredPending.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#929CAB]">
                      No invoices awaiting approval in this tier.
                    </td>
                  </tr>
                ) : (
                  filteredPending.map((item) => {
                    const isCritical =
                      item.match_result.exceptions.some((e) => e.severity === "critical") ||
                      item.risk_assessment?.level === "critical";
                    return (
                      <tr key={item.id} className="hover:bg-[#101827]/60">
                        <td className="py-3 px-4">
                          <input
                            type="checkbox"
                            disabled={isCritical}
                            checked={selectedIds.includes(item.id)}
                            onChange={() => toggleSelect(item.id)}
                            title={
                              isCritical
                                ? "Critical invoices cannot be bulk-approved"
                                : "Select for bulk approval"
                            }
                            className="accent-[#C8A96B] disabled:opacity-30"
                          />
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-mono font-semibold text-[#F4F3EF]">
                            {item.invoice.invoice_number}
                          </p>
                          <p className="text-[11px] text-[#AAB7C8]">{item.invoice.vendor_name}</p>
                        </td>
                        <td className="py-3 px-4 text-[#D9E0E8]">
                          {item.sla?.approval_tier ?? "AP Clerk"}
                        </td>
                        <td className="py-3 px-4">
                          <span className={matchStatusTextColor(item.match_result.status)}>
                            {matchStatusLabel(item.match_result.status)}
                          </span>
                          {item.risk_assessment && (
                            <span
                              className={`ml-2 font-mono-tabular ${riskLevelTextColor(
                                item.risk_assessment.level
                              )}`}
                            >
                              · {riskLevelLabel(item.risk_assessment.level)} ({item.risk_assessment.score})
                            </span>
                          )}
                          {isCritical && (
                            <span className="inline-flex items-center gap-1 ml-2 text-rose-400">
                              <ShieldAlert className="w-3 h-3" /> Blocked
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#F4F3EF]">
                          {formatMoney(item.invoice.total, item.invoice.currency)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onOpenInvoice(item.id)}
                            className="inline-flex items-center gap-1 text-[#C8A96B] hover:underline cursor-pointer"
                          >
                            Inspect <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="border border-[#252F3D] bg-[#0B1322] px-4 py-2.5 text-xs text-[#929CAB]">
            Staging only: Authorizing release here prepares an approved payment batch record inside MATCHPILOT AP. It does not initiate a live bank wire or ACH transfer.
          </div>

          <div className="overflow-x-auto border border-[#252F3D]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                  <th className="py-3 px-4 font-medium">Invoice · Vendor</th>
                  <th className="py-3 px-4 font-medium">Release Status</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                {approvedItems.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-[#929CAB]">
                      No approved invoices ready for payment preparation yet.
                    </td>
                  </tr>
                ) : (
                  approvedItems.map((item) => {
                    const status = item.payment_release_status ?? "ready_for_release";
                    return (
                      <tr key={item.id} className="hover:bg-[#101827]/60">
                        <td className="py-3 px-4">
                          <p className="font-mono font-semibold text-[#F4F3EF]">
                            {item.invoice.invoice_number}
                          </p>
                          <p className="text-[11px] text-[#AAB7C8]">{item.invoice.vendor_name}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={
                              status === "authorized_staging"
                                ? "text-emerald-400 font-medium"
                                : status === "held"
                                  ? "text-amber-300 font-medium"
                                  : "text-[#C8A96B] font-medium"
                            }
                          >
                            {status === "authorized_staging"
                              ? "Authorized (Staging)"
                              : status === "held"
                                ? "Payment Held"
                                : "Ready to Stage"}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono-tabular text-[#F4F3EF]">
                          {formatMoney(item.invoice.total, item.invoice.currency)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                          {status !== "authorized_staging" && item.workflow_state === "approved" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePaymentAction(item.id, "authorize")}
                              className="inline-flex items-center gap-1 text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Authorize Stage
                            </button>
                          )}
                          {status !== "held" && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handlePaymentAction(item.id, "hold")}
                              className="inline-flex items-center gap-1 text-amber-300 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              <PauseCircle className="w-3.5 h-3.5" />
                              Hold
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
