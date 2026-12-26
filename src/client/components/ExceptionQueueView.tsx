import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Check,
  Edit3,
  FileText,
  PauseCircle,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  addQueueComment,
  assignQueueOwner,
  deleteQueueItem,
  fetchExceptionAnalytics,
  runQueueAction,
  suggestResolution,
  updateQueueItemFields,
} from "../api";
import {
  formatCompactUsd,
  formatMoney,
  formatShortTimestamp,
  matchStatusLabel,
  matchStatusTextColor,
  riskLevelLabel,
  riskLevelTextColor,
  severityLabel,
  severityTextColor,
  slaLabel,
  slaTextColor,
  workflowLabel,
  workflowTextColor,
} from "../format";
import type {
  Contract,
  ExceptionAnalytics,
  GoodsReceipt,
  PurchaseOrder,
  QueueItem,
  QueueSummary,
  ToleranceConfig,
} from "../types";

type QueueFilter = "all" | "exceptions" | "critical" | "low_ocr" | "ready" | "resolved";
type DetailTab = "overview" | "ocr" | "audit";

const OWNER_OPTIONS = [
  "AP Clerk",
  "AP Manager",
  "Procurement",
  "Receiving Team",
  "Vendor Compliance",
  "CFO Office",
];

interface ExceptionQueueViewProps {
  items: QueueItem[];
  summary: QueueSummary;
  pos: PurchaseOrder[];
  receipts: GoodsReceipt[];
  contracts: Contract[];
  tolerances: ToleranceConfig;
  aiConfigured: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, tone?: "ok" | "error") => void;
  onNavigateIngest: () => void;
}

export default function ExceptionQueueView({
  items,
  summary,
  pos,
  receipts,
  contracts,
  tolerances,
  aiConfigured,
  selectedId,
  onSelect,
  onRefresh,
  onNotify,
  onNavigateIngest,
}: ExceptionQueueViewProps) {
  const [filter, setFilter] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");
  const [actionNote, setActionNote] = useState("");
  const [commentText, setCommentText] = useState("");
  const [showOverrideConfirm, setShowOverrideConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  // v2.1 A/C states: preview toggle, AI draft, and exception analytics
  const [previewMode, setPreviewMode] = useState<"raw" | "file">("raw");
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [analytics, setAnalytics] = useState<ExceptionAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [aiDraft, setAiDraft] = useState<{ text: string; generatedAt: string } | null>(null);
  const [aiDraftError, setAiDraftError] = useState<string | null>(null);
  const [aiDraftLoading, setAiDraftLoading] = useState(false);

  // Inline OCR/field correction form state
  const [editMode, setEditMode] = useState(false);
  const [editInvoiceNumber, setEditInvoiceNumber] = useState("");
  const [editVendor, setEditVendor] = useState("");
  const [editPoNumber, setEditPoNumber] = useState("");
  const [editContractNumber, setEditContractNumber] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editCurrency, setEditCurrency] = useState("USD");
  const [editTotal, setEditTotal] = useState("");
  const [editMarkVerified, setEditMarkVerified] = useState(true);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (q) {
        const hay = [
          item.invoice.invoice_number,
          item.invoice.vendor_name,
          item.invoice.po_number ?? "",
          item.source_label,
          item.assigned_owner,
          item.invoice.raw_text ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      const isOpen = item.workflow_state === "needs_review";
      switch (filter) {
        case "exceptions":
          return isOpen && item.match_result.exceptions.length > 0;
        case "critical":
          return (
            isOpen &&
            item.match_result.exceptions.some((e) => e.severity === "critical")
          );
        case "low_ocr":
          return (
            isOpen &&
            (item.invoice.ocr_confidence < tolerances.ocr_confidence_threshold ||
              Boolean(item.ocr_quality?.is_garbled))
          );
        case "ready":
          return isOpen && item.match_result.status === "perfect_match";
        case "resolved":
          return !isOpen;
        default:
          return true;
      }
    });
  }, [items, search, filter, tolerances.ocr_confidence_threshold]);

  const selectedItem = useMemo(() => {
    if (selectedId) {
      const found = items.find((i) => i.id === selectedId);
      if (found) return found;
    }
    return filteredItems[0] ?? items[0] ?? null;
  }, [items, filteredItems, selectedId]);

  useEffect(() => {
    if (!selectedItem) return;
    setEditInvoiceNumber(selectedItem.invoice.invoice_number);
    setEditVendor(selectedItem.invoice.vendor_name);
    setEditPoNumber(selectedItem.invoice.po_number ?? "");
    setEditContractNumber(
      selectedItem.invoice.contract_number ??
        selectedItem.match_result.contract_number ??
        ""
    );
    setEditDate(selectedItem.invoice.invoice_date);
    setEditCurrency(selectedItem.invoice.currency);
    setEditTotal(String(selectedItem.invoice.total));
    setEditMarkVerified(true);
    setEditMode(false);
    setShowOverrideConfirm(false);
    setActionNote("");
    setCommentText("");
    setPreviewMode("raw");
    setAiDraft(null);
    setAiDraftError(null);
  }, [selectedItem?.id]);

  useEffect(() => {
    if (!showAnalytics) return;
    let active = true;
    setAnalyticsLoading(true);
    fetchExceptionAnalytics()
      .then((data) => {
        if (active) {
          setAnalytics(data);
          setAnalyticsError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setAnalyticsError(
            err instanceof Error ? err.message : "Failed to load exception analytics."
          );
        }
      })
      .finally(() => {
        if (active) setAnalyticsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [showAnalytics, items]);

  const linkedPo = useMemo(() => {
    if (!selectedItem?.invoice.po_number) return null;
    const target = selectedItem.invoice.po_number.toUpperCase();
    return pos.find((p) => p.po_number.toUpperCase() === target) ?? null;
  }, [selectedItem, pos]);

  const linkedReceipts = useMemo(() => {
    if (!linkedPo) return [];
    const target = linkedPo.po_number.toUpperCase();
    return receipts.filter((r) => r.po_number.toUpperCase() === target);
  }, [linkedPo, receipts]);

  const linkedReceipt = linkedReceipts[0] ?? null;

  const linkedContract = useMemo(() => {
    const cNum =
      selectedItem?.match_result.contract_number ??
      selectedItem?.invoice.contract_number ??
      linkedPo?.contract_number;
    if (!cNum) return null;
    return (
      contracts.find(
        (c) => c.contract_number.toUpperCase() === cNum.toUpperCase()
      ) ?? null
    );
  }, [selectedItem, linkedPo, contracts]);

  const hasCritical = useMemo(
    () =>
      Boolean(
        selectedItem?.match_result.exceptions.some((e) => e.severity === "critical") ||
          selectedItem?.risk_assessment?.level === "critical"
      ),
    [selectedItem]
  );

  const prioritizedExceptions = useMemo(() => {
    if (!selectedItem) return [];
    const order: Record<string, number> = {
      critical: 0,
      high: 1,
      medium: 2,
      low: 3,
      info: 4,
    };
    return [...selectedItem.match_result.exceptions].sort(
      (a, b) => (order[a.severity] ?? 99) - (order[b.severity] ?? 99)
    );
  }, [selectedItem]);

  async function handleAction(
    action: "approve" | "hold" | "reject" | "escalate" | "reopen",
    override = false
  ) {
    if (!selectedItem || busy) return;
    if (action === "approve" && hasCritical && !override) {
      setShowOverrideConfirm(true);
      return;
    }
    setBusy(true);
    try {
      await runQueueAction(selectedItem.id, {
        action,
        note: actionNote.trim() || undefined,
        override,
      });
      await onRefresh();
      setActionNote("");
      setShowOverrideConfirm(false);
      onNotify(
        action === "approve"
          ? `Approved ${selectedItem.invoice.invoice_number}.`
          : action === "hold"
            ? `Placed ${selectedItem.invoice.invoice_number} on hold.`
            : action === "reject"
              ? `Rejected ${selectedItem.invoice.invoice_number}.`
              : action === "escalate"
                ? `Escalated ${selectedItem.invoice.invoice_number} for review.`
                : `Reopened ${selectedItem.invoice.invoice_number}.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Action failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCorrections(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem || busy) return;
    const parsedTotal = Number.parseFloat(editTotal);
    if (!Number.isFinite(parsedTotal) || parsedTotal < 0) {
      onNotify("Enter a valid non-negative total amount.", "error");
      return;
    }
    setBusy(true);
    try {
      await updateQueueItemFields(selectedItem.id, {
        invoice_number: editInvoiceNumber.trim(),
        vendor_name: editVendor.trim(),
        po_number: editPoNumber.trim() ? editPoNumber.trim() : null,
        contract_number: editContractNumber.trim() ? editContractNumber.trim() : null,
        invoice_date: editDate,
        currency: editCurrency,
        total: parsedTotal,
        mark_verified: editMarkVerified,
      });
      await onRefresh();
      setEditMode(false);
      setDetailTab("overview");
      onNotify(`Re-matched ${editInvoiceNumber.trim()} against PO, receipt, and contract.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Update failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItem || !commentText.trim() || busy) return;
    setBusy(true);
    try {
      await addQueueComment(selectedItem.id, { body: commentText.trim() });
      setCommentText("");
      await onRefresh();
      onNotify("Review comment added.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to add comment", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!selectedItem || busy) return;
    setBusy(true);
    try {
      const num = selectedItem.invoice.invoice_number;
      await deleteQueueItem(selectedItem.id);
      onSelect(null);
      await onRefresh();
      onNotify(`Removed ${num} from queue.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Delete failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignOwner(nextOwner: string) {
    if (!selectedItem || busy || !nextOwner || nextOwner === selectedItem.assigned_owner) return;
    setBusy(true);
    try {
      await assignQueueOwner(selectedItem.id, nextOwner);
      await onRefresh();
      onNotify(`Assigned ${selectedItem.invoice.invoice_number} to ${nextOwner}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Assignment failed", "error");
    } finally {
      setBusy(false);
    }
  }

  async function handleSuggestResolution() {
    if (!selectedItem || aiDraftLoading) return;
    setAiDraftLoading(true);
    setAiDraftError(null);
    setAiDraft(null);
    try {
      const res = await suggestResolution(selectedItem.id);
      setAiDraft({ text: res.suggestion, generatedAt: res.generated_at });
    } catch (err) {
      setAiDraftError(
        err instanceof Error ? err.message : "Could not generate AI resolution draft."
      );
    } finally {
      setAiDraftLoading(false);
    }
  }

  const invLineTotal =
    selectedItem?.invoice.line_items.reduce((s, li) => s + li.amount, 0) ?? 0;
  const poLineTotal =
    linkedPo?.line_items.reduce((s, li) => s + li.amount, 0) ?? 0;
  const recLineTotal = linkedReceipts.reduce(
    (outer, r) =>
      outer +
      (r.line_items.reduce((s, li) => s + li.amount, 0) || r.total_received || 0),
    0
  );

  const invQty =
    selectedItem?.invoice.line_items.reduce((s, li) => s + li.quantity, 0) ?? 0;
  const poQty = linkedPo?.line_items.reduce((s, li) => s + li.quantity, 0) ?? 0;
  const recQty = linkedReceipts.reduce(
    (outer, r) => outer + r.line_items.reduce((s, li) => s + li.quantity, 0),
    0
  );

  const ownerChoices = useMemo(() => {
    const set = new Set(OWNER_OPTIONS);
    if (selectedItem?.assigned_owner) set.add(selectedItem.assigned_owner);
    return Array.from(set);
  }, [selectedItem?.assigned_owner]);

  const storedFile =
    selectedItem && typeof selectedItem.invoice.metadata.stored_file === "string"
      ? selectedItem.invoice.metadata.stored_file
      : null;
  const storedMime =
    selectedItem && typeof selectedItem.invoice.metadata.stored_mime === "string"
      ? selectedItem.invoice.metadata.stored_mime
      : "";
  const hasPreview = Boolean(storedFile);
  const cumulativePoInvoiced =
    selectedItem &&
    typeof selectedItem.match_result.matched_fields.cumulative_po_invoiced === "number"
      ? selectedItem.match_result.matched_fields.cumulative_po_invoiced
      : null;
  const receiptNumbersDisplay = useMemo(() => {
    if (!selectedItem) return "Missing";
    const nums = selectedItem.match_result.receipt_numbers;
    if (nums && nums.length > 1) {
      return `${nums.join(", ")} (${nums.length} deliveries)`;
    }
    return selectedItem.match_result.receipt_number ?? "Missing";
  }, [selectedItem]);

  const filterOptions: Array<{ id: QueueFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: items.length },
    { id: "exceptions", label: "Exceptions", count: summary.open_exceptions },
    { id: "critical", label: "Critical", count: summary.critical_count },
    { id: "low_ocr", label: "Low OCR", count: summary.low_ocr_count },
    { id: "ready", label: "Ready", count: summary.ready_count },
    {
      id: "resolved",
      label: "Resolved",
      count:
        summary.approved_count +
        summary.on_hold_count +
        summary.rejected_count +
        summary.escalated_count,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* 4-column unboxed summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#252F3D] bg-[#080F1D]">
        <button
          type="button"
          onClick={() => setFilter("exceptions")}
          className="text-left px-5 py-4 border-b lg:border-b-0 border-r border-[#252F3D] hover:bg-[#101827] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C8A96B]"
        >
          <p className="text-xs text-[#929CAB]">Open Exceptions</p>
          <p className="mt-1 text-2xl font-semibold text-[#F4F3EF] tabular-nums">
            {summary.open_exceptions}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#C8A96B]">
            {formatCompactUsd(summary.value_at_risk)} at risk
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter("critical")}
          className="text-left px-5 py-4 border-b lg:border-b-0 lg:border-r border-[#252F3D] hover:bg-[#101827] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C8A96B]"
        >
          <p className="text-xs text-[#929CAB]">Critical & Duplicate</p>
          <p className="mt-1 text-2xl font-semibold text-rose-400 tabular-nums">
            {summary.critical_count}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">Blocked pending check</p>
        </button>

        <button
          type="button"
          onClick={() => setFilter("low_ocr")}
          className="text-left px-5 py-4 border-r border-[#252F3D] hover:bg-[#101827] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C8A96B]"
        >
          <p className="text-xs text-[#929CAB]">OCR Review Needed</p>
          <p className="mt-1 text-2xl font-semibold text-amber-300 tabular-nums">
            {summary.low_ocr_count}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            Below {Math.round(tolerances.ocr_confidence_threshold * 100)}% threshold
          </p>
        </button>

        <button
          type="button"
          onClick={() => setFilter("ready")}
          className="text-left px-5 py-4 hover:bg-[#101827] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C8A96B]"
        >
          <p className="text-xs text-[#929CAB]">Ready to Approve</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-400 tabular-nums">
            {summary.ready_count}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            {formatCompactUsd(summary.approved_value)} approved
          </p>
        </button>
      </div>

      {/* Toolbar: search + filter buttons */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#080F1D] border border-[#252F3D] p-1 overflow-x-auto">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === opt.id
                  ? "bg-[#141E30] text-[#C8A96B]"
                  : "text-[#929CAB] hover:text-[#F4F3EF]"
              }`}
            >
              {opt.label}{" "}
              <span className="font-mono-tabular text-[11px] opacity-80">
                {opt.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowAnalytics((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
              showAnalytics
                ? "border-[#C8A96B] bg-[#141E30] text-[#C8A96B]"
                : "border-[#252F3D] bg-[#080F1D] text-[#AAB7C8] hover:text-[#F4F3EF]"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Analytics
          </button>

          <label className="relative flex items-center md:w-72 shrink-0">
            <Search className="w-3.5 h-3.5 text-[#929CAB] absolute left-3 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice, vendor, PO, text..."
              className="w-full bg-[#080F1D] border border-[#252F3D] pl-9 pr-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
            />
          </label>
        </div>
      </div>

      {/* Collapsible Exception Analytics Panel */}
      {showAnalytics && (
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#C8A96B]">
                Exception Intelligence & Recurring Issues
              </h3>
              <p className="text-[11px] text-[#929CAB]">
                Root-cause breakdown, SLA pressure, owner load, and repeat exception vendors.
              </p>
            </div>
            {analytics && (
              <div className="flex items-center gap-4 text-xs font-mono-tabular">
                <span className="text-[#D9E0E8]">
                  {analytics.total_exceptions} total flags ({analytics.open_exception_invoices} invoices)
                </span>
                <span className={analytics.sla_breached > 0 ? "text-rose-400" : "text-[#929CAB]"}>
                  {analytics.sla_breached} SLA breached
                </span>
                <span className={analytics.sla_at_risk > 0 ? "text-amber-300" : "text-[#929CAB]"}>
                  {analytics.sla_at_risk} at risk
                </span>
              </div>
            )}
          </div>

          {analyticsLoading ? (
            <div className="h-20 bg-[#0B1322] border border-[#252F3D]" />
          ) : analyticsError ? (
            <p className="text-xs text-rose-300">{analyticsError}</p>
          ) : analytics ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="border border-[#252F3D] bg-[#0B1322] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#C8A96B]">Top Root Causes</p>
                {analytics.by_root_cause.length === 0 ? (
                  <p className="text-[#929CAB]">No open exceptions.</p>
                ) : (
                  <ul className="space-y-1">
                    {analytics.by_root_cause.slice(0, 5).map((r) => (
                      <li key={r.root_cause} className="flex items-center justify-between gap-2">
                        <span className="text-[#D9E0E8] truncate">
                          {r.root_cause.replace(/_/g, " ")}
                        </span>
                        <span className="font-mono-tabular text-[#F4F3EF]">{r.count}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border border-[#252F3D] bg-[#0B1322] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#C8A96B]">Owner Workload</p>
                {analytics.by_owner.length === 0 ? (
                  <p className="text-[#929CAB]">No active assignments.</p>
                ) : (
                  <ul className="space-y-1">
                    {analytics.by_owner.slice(0, 5).map((o) => (
                      <li key={o.owner} className="flex items-center justify-between gap-2">
                        <span className="text-[#D9E0E8] truncate">{o.owner}</span>
                        <span className="font-mono-tabular text-[#F4F3EF]">
                          {o.count}
                          {o.critical > 0 && (
                            <span className="text-rose-400"> ({o.critical} crit)</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="border border-[#252F3D] bg-[#0B1322] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#C8A96B]">Recurring Vendors</p>
                {analytics.recurring_vendors.length === 0 ? (
                  <p className="text-[#929CAB]">No repeat exception vendors detected.</p>
                ) : (
                  <ul className="space-y-1">
                    {analytics.recurring_vendors.slice(0, 5).map((v) => (
                      <li key={v.vendor} className="flex items-center justify-between gap-2">
                        <span className="text-[#D9E0E8] truncate">{v.vendor}</span>
                        <span className="font-mono-tabular text-amber-300 shrink-0">
                          {v.exception_count} issues / {v.invoice_count} inv
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Main 2-column Master-Detail Workbench */}
      {items.length === 0 ? (
        <div className="border border-[#252F3D] bg-[#080F1D] px-6 py-16 text-center">
          <h2 className="font-display text-2xl text-[#F4F3EF]">No invoices in the queue</h2>
          <p className="mt-2 text-sm text-[#929CAB]">
            Upload a PDF invoice, paste raw email text, or enter an invoice manually to run a 3-way match.
          </p>
          <button
            type="button"
            onClick={onNavigateIngest}
            className="mt-5 px-5 py-2.5 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Ingest First Invoice
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#252F3D] bg-[#080F1D] min-h-[600px]">
          {/* Left Queue Column */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#252F3D] flex flex-col">
            <div className="px-4 py-3 border-b border-[#252F3D] flex items-center justify-between text-xs text-[#929CAB]">
              <span>Invoices</span>
              <span className="font-mono-tabular">{filteredItems.length} shown</span>
            </div>

            {filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#929CAB]">
                No invoices match the current filter.
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setFilter("all");
                      setSearch("");
                    }}
                    className="text-[#C8A96B] hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#252F3D] overflow-y-auto max-h-[680px]">
                {filteredItems.map((item) => {
                  const isSelected = selectedItem?.id === item.id;
                  const excCount = item.match_result.exceptions.length;
                  const isLowOcr =
                    item.invoice.ocr_confidence < tolerances.ocr_confidence_threshold ||
                    Boolean(item.ocr_quality?.is_garbled);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelect(item.id);
                        setDetailTab("overview");
                      }}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#C8A96B] ${
                        isSelected
                          ? "bg-[#101827] ring-1 ring-inset ring-[#C8A96B]/40"
                          : "hover:bg-[#101827]/60"
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono-tabular text-xs font-medium text-[#F4F3EF] truncate">
                          {item.invoice.invoice_number}
                        </span>
                        <span className="font-mono-tabular text-xs text-[#D9E0E8] shrink-0">
                          {formatMoney(item.invoice.total, item.invoice.currency)}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#D9E0E8] truncate">
                        {item.invoice.vendor_name}
                      </p>
                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#929CAB] truncate">
                        <span
                          className={`font-medium ${matchStatusTextColor(
                            item.match_result.status
                          )}`}
                        >
                          {matchStatusLabel(item.match_result.status)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular text-[#C8A96B]">
                          {item.match_result.overall_score.toFixed(0)}/100
                        </span>
                        {item.risk_assessment && item.risk_assessment.score >= 30 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={`font-mono-tabular ${riskLevelTextColor(item.risk_assessment.level)}`}>
                              Risk {item.risk_assessment.score}
                            </span>
                          </>
                        )}
                        {excCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {excCount} {excCount === 1 ? "issue" : "issues"}
                            </span>
                          </>
                        )}
                        {isLowOcr && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-300">Low OCR</span>
                          </>
                        )}
                      </div>
                      {item.workflow_state !== "needs_review" && (
                        <p
                          className={`mt-1 text-[11px] font-medium ${workflowTextColor(
                            item.workflow_state
                          )}`}
                        >
                          {workflowLabel(item.workflow_state)}
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Detail Pane */}
          <div className="lg:col-span-8 flex flex-col bg-[#0A111F]">
            {!selectedItem ? (
              <div className="flex-1 flex items-center justify-center p-10 text-sm text-[#929CAB]">
                Select an invoice from the queue to inspect its 3-way match and exceptions.
              </div>
            ) : (
              <>
                {/* Invoice Header */}
                <div className="px-6 py-5 border-b border-[#252F3D]">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#929CAB]">
                        <span
                          className={`font-medium ${matchStatusTextColor(
                            selectedItem.match_result.status
                          )}`}
                        >
                          {matchStatusLabel(selectedItem.match_result.status)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-medium ${workflowTextColor(
                            selectedItem.workflow_state
                          )}`}
                        >
                          {workflowLabel(selectedItem.workflow_state)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <label className="inline-flex items-center gap-1.5">
                          <span>Owner:</span>
                          <select
                            aria-label="Assigned owner"
                            value={selectedItem.assigned_owner}
                            disabled={busy}
                            onChange={(e) => void handleAssignOwner(e.target.value)}
                            className="bg-[#030509] border border-[#252F3D] px-2 py-0.5 text-[11px] text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B] disabled:opacity-50 cursor-pointer"
                          >
                            {ownerChoices.map((owner) => (
                              <option key={owner} value={owner}>
                                {owner}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                      <h2 className="mt-1.5 font-display text-3xl text-[#F4F3EF] leading-tight">
                        {selectedItem.invoice.invoice_number}{" "}
                        <span className="text-[#929CAB] font-sans text-lg font-normal">
                          — {selectedItem.invoice.vendor_name}
                        </span>
                      </h2>
                    </div>

                    <div className="flex items-start gap-4 shrink-0">
                      <div className="text-right">
                        <p className="text-xs text-[#929CAB]">Match Score</p>
                        <p className="font-mono-tabular text-2xl font-semibold text-[#C8A96B]">
                          {selectedItem.match_result.overall_score.toFixed(1)}
                          <span className="text-sm text-[#929CAB] font-normal">/100</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={busy}
                        title="Remove invoice from queue"
                        aria-label="Remove invoice from queue"
                        className="p-2 text-[#929CAB] hover:text-rose-400 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Unboxed key metadata line */}
                  <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#AAB7C8]">
                    <span>
                      Amount:{" "}
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {formatMoney(
                          selectedItem.invoice.total,
                          selectedItem.invoice.currency
                        )}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      |
                    </span>
                    <span>
                      PO:{" "}
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {selectedItem.invoice.po_number ?? "None"}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      |
                    </span>
                    <span>
                      Receipt:{" "}
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {receiptNumbersDisplay}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      |
                    </span>
                    <span>
                      Date:{" "}
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {selectedItem.invoice.invoice_date}
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      |
                    </span>
                    <span>
                      OCR:{" "}
                      <span
                        className={`font-mono-tabular ${
                          selectedItem.invoice.ocr_confidence <
                            tolerances.ocr_confidence_threshold ||
                          selectedItem.ocr_quality?.is_garbled
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}
                      >
                        {Math.round(selectedItem.invoice.ocr_confidence * 100)}%
                      </span>
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      |
                    </span>
                    <span>
                      Mode:{" "}
                      <span className="font-mono text-[#F4F3EF]">
                        {selectedItem.match_result.match_mode === "4-way" ? "4-Way" : "3-Way"}
                      </span>
                    </span>
                    {selectedItem.risk_assessment && (
                      <>
                        <span aria-hidden="true" className="text-[#252F3D]">
                          |
                        </span>
                        <span>
                          Risk:{" "}
                          <span
                            className={`font-mono-tabular font-medium ${riskLevelTextColor(
                              selectedItem.risk_assessment.level
                            )}`}
                          >
                            {selectedItem.risk_assessment.score}/100 (
                            {riskLevelLabel(selectedItem.risk_assessment.level)})
                          </span>
                        </span>
                      </>
                    )}
                    {selectedItem.sla && (
                      <>
                        <span aria-hidden="true" className="text-[#252F3D]">
                          |
                        </span>
                        <span>
                          Tier:{" "}
                          <span className="text-[#F4F3EF]">
                            {selectedItem.sla.approval_tier}
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-[#252F3D]">
                          |
                        </span>
                        <span className={slaTextColor(selectedItem.sla.status)}>
                          {slaLabel(selectedItem.sla.status, selectedItem.sla.hours_remaining)}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Sub-view tabs */}
                  <div className="mt-5 flex items-center gap-6 border-b border-[#252F3D] -mb-5 overflow-x-auto">
                    <button
                      type="button"
                      onClick={() => setDetailTab("overview")}
                      className={`pb-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        detailTab === "overview"
                          ? "border-[#C8A96B] text-[#F4F3EF]"
                          : "border-transparent text-[#929CAB] hover:text-[#D9E0E8]"
                      }`}
                    >
                      3-Way Match & Exceptions ({prioritizedExceptions.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab("ocr")}
                      className={`pb-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        detailTab === "ocr"
                          ? "border-[#C8A96B] text-[#F4F3EF]"
                          : "border-transparent text-[#929CAB] hover:text-[#D9E0E8]"
                      }`}
                    >
                      OCR & Field Verification
                      {(selectedItem.ocr_quality?.is_garbled ||
                        selectedItem.invoice.ocr_confidence <
                          tolerances.ocr_confidence_threshold) && (
                        <span className="ml-1.5 text-amber-300">· Review</span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab("audit")}
                      className={`pb-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                        detailTab === "audit"
                          ? "border-[#C8A96B] text-[#F4F3EF]"
                          : "border-transparent text-[#929CAB] hover:text-[#D9E0E8]"
                      }`}
                    >
                      Audit Trail (
                      {selectedItem.resolution_history.length +
                        selectedItem.match_result.audit_trail.length}
                      )
                    </button>
                  </div>
                </div>

                {/* Tab Content */}
                <div className="flex-1 px-6 py-5 space-y-6 overflow-y-auto">
                  {detailTab === "overview" && (
                    <>
                      {/* Executive Briefing */}
                      <div className="space-y-3">
                        <p className="text-sm text-[#D9E0E8] leading-relaxed">
                          {selectedItem.match_result.explanation_summary}
                        </p>

                        {!linkedPo && selectedItem.match_result.suggested_po_number && (
                          <div className="border border-[#C8A96B]/40 bg-[#101827] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                            <p className="text-xs text-[#D9E0E8]">
                              Candidate PO identified:{" "}
                              <span className="font-mono font-semibold text-[#C8A96B]">
                                {selectedItem.match_result.suggested_po_number}
                              </span>{" "}
                              (matches vendor and amount — verify before linking).
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setEditPoNumber(
                                  selectedItem.match_result.suggested_po_number ?? ""
                                );
                                setDetailTab("ocr");
                                setEditMode(true);
                              }}
                              className="px-3 py-1.5 text-xs font-semibold border border-[#C8A96B] text-[#C8A96B] hover:bg-[#C8A96B] hover:text-[#030509] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Prefill & Review PO
                            </button>
                          </div>
                        )}

                        {cumulativePoInvoiced !== null && linkedPo && (
                          <p className="text-xs font-mono-tabular text-[#AAB7C8]">
                            Partial invoicing cumulative total on {linkedPo.po_number}:{" "}
                            <span className={cumulativePoInvoiced > linkedPo.total ? "text-rose-400" : "text-[#F4F3EF]"}>
                              {formatMoney(cumulativePoInvoiced, selectedItem.invoice.currency)}
                            </span>{" "}
                            / {formatMoney(linkedPo.total, linkedPo.currency)}
                          </p>
                        )}
                      </div>

                      {/* Side-by-side 3-Way Match Table */}
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-semibold text-[#C8A96B]">
                            3-Way Document Comparison
                          </h3>
                          <button
                            type="button"
                            onClick={() => {
                              setDetailTab("ocr");
                              setEditMode(true);
                            }}
                            className="inline-flex items-center gap-1.5 text-xs text-[#AAB7C8] hover:text-[#C8A96B] transition-colors cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Correct extracted fields
                          </button>
                        </div>

                        <div className="overflow-x-auto border border-[#252F3D]">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                                <th className="py-2.5 px-3 font-medium">Field</th>
                                <th className="py-2.5 px-3 font-medium">Invoice</th>
                                <th className="py-2.5 px-3 font-medium">Purchase Order</th>
                                <th className="py-2.5 px-3 font-medium">Goods Receipt</th>
                                <th className="py-2.5 px-3 font-medium text-right">Check</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                              <tr>
                                <td className="py-2.5 px-3 text-[#929CAB]">Vendor</td>
                                <td className="py-2.5 px-3 text-[#F4F3EF]">
                                  {selectedItem.invoice.vendor_name}
                                </td>
                                <td className="py-2.5 px-3 text-[#D9E0E8]">
                                  {linkedPo?.vendor_name ?? "Not found"}
                                </td>
                                <td className="py-2.5 px-3 text-[#D9E0E8]">
                                  {linkedReceipts.length > 1
                                    ? `${linkedReceipt?.vendor_name ?? ""} (${linkedReceipts.length} receipts)`
                                    : linkedReceipt?.vendor_name ?? "Not recorded"}
                                </td>
                                <td className="py-2.5 px-3 text-right font-medium">
                                  {!linkedPo ? (
                                    <span className="text-amber-300">No PO</span>
                                  ) : selectedItem.match_result.differences.vendor ? (
                                    <span className="text-rose-400">Mismatch</span>
                                  ) : (
                                    <span className="text-emerald-400">Match</span>
                                  )}
                                </td>
                              </tr>
                              <tr>
                                <td className="py-2.5 px-3 text-[#929CAB]">Total Amount</td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#F4F3EF]">
                                  {formatMoney(
                                    selectedItem.invoice.total,
                                    selectedItem.invoice.currency
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                  {linkedPo
                                    ? formatMoney(linkedPo.total, linkedPo.currency)
                                    : "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                  {linkedReceipt
                                    ? formatMoney(
                                        linkedReceipt.total_received,
                                        linkedPo?.currency ?? selectedItem.invoice.currency
                                      )
                                    : "—"}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-tabular font-medium">
                                  {!linkedPo ? (
                                    <span className="text-amber-300">Unmatched</span>
                                  ) : selectedItem.match_result.differences.amount ? (
                                    <span className="text-orange-400">
                                      {selectedItem.invoice.total - linkedPo.total >= 0
                                        ? "+"
                                        : ""}
                                      {(
                                        selectedItem.invoice.total - linkedPo.total
                                      ).toFixed(2)}
                                    </span>
                                  ) : (
                                    <span className="text-emerald-400">Match</span>
                                  )}
                                </td>
                              </tr>
                              <tr>
                                <td className="py-2.5 px-3 text-[#929CAB]">Total Quantity</td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#F4F3EF]">
                                  {invQty > 0 ? invQty.toFixed(1) : "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                  {poQty > 0 ? poQty.toFixed(1) : "—"}
                                </td>
                                <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                  {recQty > 0 ? recQty.toFixed(1) : "—"}
                                </td>
                                <td className="py-2.5 px-3 text-right font-medium">
                                  {!linkedReceipt ? (
                                    <span className="text-amber-300">No GR</span>
                                  ) : selectedItem.match_result.differences.quantity ? (
                                    <span className="text-orange-400">
                                      Over by {(invQty - recQty).toFixed(1)}
                                    </span>
                                  ) : (
                                    <span className="text-emerald-400">Match</span>
                                  )}
                                </td>
                              </tr>
                              {(invLineTotal > 0 || poLineTotal > 0 || recLineTotal > 0) && (
                                <tr>
                                  <td className="py-2.5 px-3 text-[#929CAB]">Line Total</td>
                                  <td className="py-2.5 px-3 font-mono-tabular text-[#F4F3EF]">
                                    {invLineTotal > 0
                                      ? formatMoney(invLineTotal, selectedItem.invoice.currency)
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                    {poLineTotal > 0
                                      ? formatMoney(poLineTotal, linkedPo?.currency ?? "USD")
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                    {recLineTotal > 0
                                      ? formatMoney(recLineTotal, linkedPo?.currency ?? "USD")
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-medium">
                                    {invLineTotal > 0 && poLineTotal > 0 ? (
                                      Math.abs(invLineTotal - poLineTotal) >
                                      Math.max(
                                        tolerances.amount_tolerance_abs,
                                        poLineTotal * tolerances.amount_tolerance_pct
                                      ) ? (
                                        <span className="text-amber-300">Variance</span>
                                      ) : (
                                        <span className="text-emerald-400">Match</span>
                                      )
                                    ) : (
                                      <span className="text-[#929CAB]">Partial</span>
                                    )}
                                  </td>
                                </tr>
                              )}
                              {linkedContract && (
                                <tr>
                                  <td className="py-2.5 px-3 text-[#929CAB]">Contract (4-Way)</td>
                                  <td className="py-2.5 px-3 font-mono text-[#F4F3EF]">
                                    {linkedContract.contract_number}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-tabular text-[#D9E0E8]">
                                    Cap: {formatMoney(linkedContract.max_value, linkedContract.currency)}
                                  </td>
                                  <td className="py-2.5 px-3 font-mono-tabular text-[#929CAB]">
                                    {linkedContract.start_date} – {linkedContract.end_date}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-medium">
                                    {selectedItem.invoice.total > linkedContract.max_value ? (
                                      <span className="text-rose-400">Over Cap</span>
                                    ) : linkedContract.status === "expired" ||
                                      selectedItem.invoice.invoice_date > linkedContract.end_date ? (
                                      <span className="text-amber-300">Expired</span>
                                    ) : (
                                      <span className="text-emerald-400">Valid</span>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Prioritized Exceptions Playbook */}
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                          <h3 className="text-xs font-semibold text-[#C8A96B]">
                            Exceptions & Recommended Actions
                          </h3>
                          {prioritizedExceptions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => void handleSuggestResolution()}
                              disabled={aiDraftLoading}
                              title={
                                aiConfigured
                                  ? "Generate a read-only resolution draft (never auto-approves)"
                                  : "Requires GEMINI_API_KEY configured on the server"
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium border border-[#252F3D] bg-[#080F1D] text-[#C8A96B] hover:border-[#C8A96B] transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Sparkles className="w-3 h-3" />
                              {aiDraftLoading ? "Drafting..." : "AI Resolution Draft"}
                            </button>
                          )}
                        </div>

                        {aiDraftError && (
                          <div className="mb-3 border border-amber-500/30 bg-amber-950/20 px-4 py-2.5 text-xs text-amber-200">
                            {aiDraftError}
                          </div>
                        )}

                        {aiDraft && (
                          <div className="mb-3 border border-[#C8A96B]/40 bg-[#080F1D] px-4 py-3 space-y-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[#C8A96B]">
                                Read-Only AI Resolution Draft (Human approval required)
                              </span>
                              <span className="font-mono-tabular text-[#929CAB]">
                                {formatShortTimestamp(aiDraft.generatedAt)}
                              </span>
                            </div>
                            <p className="text-xs text-[#D9E0E8] whitespace-pre-wrap leading-relaxed">
                              {aiDraft.text}
                            </p>
                          </div>
                        )}

                        {prioritizedExceptions.length === 0 ? (
                          <div className="border border-[#252F3D] bg-[#080F1D] px-4 py-4 text-sm text-emerald-400">
                            No material exceptions raised. Invoice passes all 3-way match checks and is ready for approval.
                          </div>
                        ) : (
                          <div className="border border-[#252F3D] divide-y divide-[#252F3D] bg-[#080F1D]">
                            {prioritizedExceptions.map((exc) => (
                              <div key={exc.id} className="px-4 py-4 space-y-2">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <div className="flex flex-wrap items-baseline gap-2">
                                    <span
                                      className={`text-xs font-semibold ${severityTextColor(
                                        exc.severity
                                      )}`}
                                    >
                                      {severityLabel(exc.severity)}
                                    </span>
                                    <span aria-hidden="true" className="text-[#252F3D]">
                                      ·
                                    </span>
                                    <h4 className="text-sm font-semibold text-[#F4F3EF]">
                                      {exc.title}
                                    </h4>
                                  </div>
                                  <span className="text-[11px] font-mono-tabular text-[#929CAB]">
                                    {exc.category.replace(/_/g, " ")}
                                    {exc.root_cause
                                      ? ` · root: ${exc.root_cause.replace(/_/g, " ")}`
                                      : ""}
                                  </span>
                                </div>

                                <p className="text-xs text-[#D9E0E8] leading-relaxed">
                                  {exc.explanation}
                                </p>

                                {exc.evidence.length > 0 && (
                                  <p className="text-[11px] font-mono-tabular text-[#929CAB]">
                                    Evidence: {exc.evidence.join(" · ")}
                                  </p>
                                )}

                                <p className="text-xs text-[#C8A96B]">
                                  Next action: {exc.recommended_action}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Line Item Breakdown (when available) */}
                      {selectedItem.invoice.line_items.length > 0 && (
                        <div>
                          <h3 className="text-xs font-semibold text-[#929CAB] mb-2">
                            Invoice Line Items
                          </h3>
                          <div className="overflow-x-auto border border-[#252F3D]">
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                                  <th className="py-2 px-3 font-medium">#</th>
                                  <th className="py-2 px-3 font-medium">Description</th>
                                  <th className="py-2 px-3 font-medium text-right">Qty</th>
                                  <th className="py-2 px-3 font-medium text-right">Unit Price</th>
                                  <th className="py-2 px-3 font-medium text-right">Amount</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                                {selectedItem.invoice.line_items.map((li) => (
                                  <tr key={`${li.line_number}-${li.description}`}>
                                    <td className="py-2 px-3 font-mono-tabular text-[#929CAB]">
                                      {li.line_number}
                                    </td>
                                    <td className="py-2 px-3 text-[#F4F3EF]">
                                      {li.description}
                                    </td>
                                    <td className="py-2 px-3 font-mono-tabular text-right text-[#D9E0E8]">
                                      {li.quantity}
                                    </td>
                                    <td className="py-2 px-3 font-mono-tabular text-right text-[#D9E0E8]">
                                      {li.unit_price.toFixed(2)}
                                    </td>
                                    <td className="py-2 px-3 font-mono-tabular text-right text-[#F4F3EF]">
                                      {li.amount.toFixed(2)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {detailTab === "ocr" && (
                    <div className="space-y-6">
                      {/* Garbled OCR warnings */}
                      {(selectedItem.ocr_quality?.is_garbled ||
                        (selectedItem.ocr_quality?.issues.length ?? 0) > 0) && (
                        <div className="border border-amber-500/30 bg-amber-950/20 px-4 py-3.5 space-y-1.5">
                          <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                            <ShieldAlert className="w-4 h-4" />
                            <span>
                              {selectedItem.ocr_quality?.is_garbled
                                ? "Garbled or Low-Quality OCR Detected"
                                : "Extraction Warnings"}
                            </span>
                          </div>
                          <ul className="space-y-1 text-xs text-[#D9E0E8] list-disc pl-5">
                            {selectedItem.ocr_quality?.issues.map((issue, idx) => (
                              <li key={idx}>{issue}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Document Metadata Strip */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border border-[#252F3D] bg-[#080F1D] px-4 py-2.5 text-xs text-[#AAB7C8]">
                        <span>
                          Type:{" "}
                          <span className="font-mono text-[#F4F3EF]">
                            {(
                              selectedItem.ocr_quality?.document_type ??
                              (typeof selectedItem.invoice.metadata.document_type === "string"
                                ? selectedItem.invoice.metadata.document_type
                                : "invoice")
                            ).replace(/_/g, " ")}
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-[#252F3D]">|</span>
                        <span>
                          Language:{" "}
                          <span className="font-mono text-[#F4F3EF]">
                            {(
                              selectedItem.ocr_quality?.detected_language ??
                              selectedItem.invoice.language ??
                              "en"
                            ).toUpperCase()}
                          </span>
                        </span>
                        {typeof selectedItem.ocr_quality?.page_count === "number" && (
                          <>
                            <span aria-hidden="true" className="text-[#252F3D]">|</span>
                            <span>
                              Pages:{" "}
                              <span className="font-mono-tabular text-[#F4F3EF]">
                                {selectedItem.ocr_quality.page_count}
                              </span>
                            </span>
                          </>
                        )}
                        {selectedItem.invoice.payment_terms && (
                          <>
                            <span aria-hidden="true" className="text-[#252F3D]">|</span>
                            <span>
                              Terms:{" "}
                              <span className="font-mono text-[#F4F3EF]">
                                {selectedItem.invoice.payment_terms}
                              </span>
                            </span>
                          </>
                        )}
                        {(selectedItem.invoice.freight ?? 0) > 0 && (
                          <>
                            <span aria-hidden="true" className="text-[#252F3D]">|</span>
                            <span>
                              Freight:{" "}
                              <span className="font-mono-tabular text-[#F4F3EF]">
                                {formatMoney(
                                  selectedItem.invoice.freight ?? 0,
                                  selectedItem.invoice.currency
                                )}
                              </span>
                            </span>
                          </>
                        )}
                        {selectedItem.invoice.bank_account_hint && (
                          <>
                            <span aria-hidden="true" className="text-[#252F3D]">|</span>
                            <span>
                              Bank Hint:{" "}
                              <span className="font-mono-tabular text-[#F4F3EF]">
                                {selectedItem.invoice.bank_account_hint}
                              </span>
                            </span>
                          </>
                        )}
                      </div>

                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                        {/* Raw extracted text or original document preview */}
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <div className="flex items-center gap-2">
                              <h3 className="text-xs font-semibold text-[#C8A96B]">
                                {previewMode === "file" && hasPreview
                                  ? "Original Document"
                                  : "Raw Extracted Text"}
                              </h3>
                              {hasPreview && (
                                <div className="inline-flex border border-[#252F3D] bg-[#080F1D]">
                                  <button
                                    type="button"
                                    onClick={() => setPreviewMode("raw")}
                                    className={`px-2 py-0.5 text-[11px] cursor-pointer ${
                                      previewMode === "raw"
                                        ? "bg-[#141E30] text-[#C8A96B]"
                                        : "text-[#929CAB] hover:text-[#F4F3EF]"
                                    }`}
                                  >
                                    Raw Text
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewMode("file")}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] cursor-pointer ${
                                      previewMode === "file"
                                        ? "bg-[#141E30] text-[#C8A96B]"
                                        : "text-[#929CAB] hover:text-[#F4F3EF]"
                                    }`}
                                  >
                                    <FileText className="w-3 h-3" />
                                    Original File
                                  </button>
                                </div>
                              )}
                            </div>
                            <span className="text-[11px] font-mono-tabular text-[#929CAB] truncate">
                              {selectedItem.invoice.source_file ?? "structured record"}
                            </span>
                          </div>

                          {previewMode === "file" && hasPreview ? (
                            <div className="border border-[#252F3D] bg-[#030509] min-h-[300px] overflow-hidden">
                              {storedMime.startsWith("image/") ? (
                                <img
                                  src={`/api/documents/${encodeURIComponent(selectedItem.id)}/preview`}
                                  alt={selectedItem.invoice.source_file ?? "Uploaded invoice"}
                                  className="w-full max-h-[420px] object-contain"
                                />
                              ) : (
                                <iframe
                                  src={`/api/documents/${encodeURIComponent(selectedItem.id)}/preview`}
                                  title="Original document preview"
                                  className="w-full h-[380px] bg-[#0B1322]"
                                />
                              )}
                            </div>
                          ) : (
                            <pre className="border border-[#252F3D] bg-[#030509] p-4 text-xs font-mono text-[#D9E0E8] whitespace-pre-wrap break-words min-h-[220px] max-h-[340px] overflow-y-auto leading-relaxed">
                              {selectedItem.invoice.raw_text ||
                                "No raw OCR text attached to this record. Fields were provided directly as structured invoice data."}
                            </pre>
                          )}
                        </div>

                        {/* Field diagnostics or Inline correction form */}
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <h3 className="text-xs font-semibold text-[#C8A96B]">
                              {editMode ? "Verify & Correct Fields" : "Field Confidence"}
                            </h3>
                            {!editMode ? (
                              <button
                                type="button"
                                onClick={() => setEditMode(true)}
                                className="text-xs text-[#C8A96B] hover:underline cursor-pointer"
                              >
                                Edit & Re-Match
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setEditMode(false)}
                                className="text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>

                          {editMode ? (
                            <form
                              onSubmit={handleSaveCorrections}
                              className="border border-[#252F3D] bg-[#080F1D] p-4 space-y-3"
                            >
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    Invoice Number
                                  </span>
                                  <input
                                    type="text"
                                    value={editInvoiceNumber}
                                    onChange={(e) => setEditInvoiceNumber(e.target.value)}
                                    required
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                </label>
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    PO Number
                                  </span>
                                  <input
                                    type="text"
                                    value={editPoNumber}
                                    onChange={(e) => setEditPoNumber(e.target.value)}
                                    list="known-pos-list"
                                    placeholder="e.g. PO-2024-1001"
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                  <datalist id="known-pos-list">
                                    {pos.map((p) => (
                                      <option key={p.po_number} value={p.po_number}>
                                        {p.vendor_name}
                                      </option>
                                    ))}
                                  </datalist>
                                </label>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    Vendor Name
                                  </span>
                                  <input
                                    type="text"
                                    value={editVendor}
                                    onChange={(e) => setEditVendor(e.target.value)}
                                    required
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                </label>
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    Contract # (4-Way)
                                  </span>
                                  <input
                                    type="text"
                                    value={editContractNumber}
                                    onChange={(e) => setEditContractNumber(e.target.value)}
                                    list="known-contracts-list"
                                    placeholder="Optional (e.g. MSA-2024-ACME)"
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                  <datalist id="known-contracts-list">
                                    {contracts.map((c) => (
                                      <option key={c.contract_number} value={c.contract_number}>
                                        {c.vendor_name}
                                      </option>
                                    ))}
                                  </datalist>
                                </label>
                              </div>

                              <div className="grid grid-cols-3 gap-3">
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    Currency
                                  </span>
                                  <select
                                    value={editCurrency}
                                    onChange={(e) => setEditCurrency(e.target.value)}
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-2.5 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  >
                                    <option value="USD">USD</option>
                                    <option value="EUR">EUR</option>
                                    <option value="GBP">GBP</option>
                                    <option value="INR">INR</option>
                                  </select>
                                </label>
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">
                                    Total Amount
                                  </span>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={editTotal}
                                    onChange={(e) => setEditTotal(e.target.value)}
                                    required
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs font-mono-tabular text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                </label>
                                <label className="block">
                                  <span className="text-[11px] text-[#929CAB]">Date</span>
                                  <input
                                    type="date"
                                    value={editDate}
                                    onChange={(e) => setEditDate(e.target.value)}
                                    required
                                    className="mt-1 w-full bg-[#030509] border border-[#252F3D] px-2.5 py-2 text-xs font-mono text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                                  />
                                </label>
                              </div>

                              <label className="flex items-center gap-2 pt-1 text-xs text-[#D9E0E8] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editMarkVerified}
                                  onChange={(e) => setEditMarkVerified(e.target.checked)}
                                  className="accent-[#C8A96B]"
                                />
                                Mark source document verified (set OCR confidence to 100%)
                              </label>

                              <div className="pt-2 flex items-center gap-2">
                                <button
                                  type="submit"
                                  disabled={busy}
                                  className="px-4 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors cursor-pointer disabled:opacity-50"
                                >
                                  Save & Re-run 3-Way Match
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="border border-[#252F3D] divide-y divide-[#252F3D] bg-[#080F1D]">
                              {(selectedItem.ocr_quality?.fields ?? [
                                {
                                  field: "invoice_number",
                                  label: "Invoice Number",
                                  value: selectedItem.invoice.invoice_number,
                                  confidence: selectedItem.invoice.ocr_confidence,
                                },
                                {
                                  field: "vendor_name",
                                  label: "Vendor Name",
                                  value: selectedItem.invoice.vendor_name,
                                  confidence: selectedItem.invoice.ocr_confidence,
                                },
                                {
                                  field: "po_number",
                                  label: "PO Reference",
                                  value: selectedItem.invoice.po_number ?? "Missing",
                                  confidence: selectedItem.invoice.po_number
                                    ? selectedItem.invoice.ocr_confidence
                                    : 0.35,
                                },
                                {
                                  field: "total",
                                  label: "Total Amount",
                                  value: formatMoney(
                                    selectedItem.invoice.total,
                                    selectedItem.invoice.currency
                                  ),
                                  confidence: selectedItem.invoice.ocr_confidence,
                                },
                              ]).map((field) => (
                                <div key={field.field} className="px-4 py-3">
                                  <div className="flex items-baseline justify-between gap-2">
                                    <span className="text-xs text-[#929CAB]">
                                      {field.label}
                                    </span>
                                    <span
                                      className={`text-[11px] font-mono-tabular ${
                                        field.confidence < 0.6
                                          ? "text-rose-400"
                                          : field.confidence < 0.8
                                            ? "text-amber-300"
                                            : "text-emerald-400"
                                      }`}
                                    >
                                      {Math.round(field.confidence * 100)}%
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-sm font-mono text-[#F4F3EF]">
                                    {field.value}
                                  </p>
                                  {field.issue && (
                                    <p className="mt-0.5 text-[11px] text-amber-300">
                                      {field.issue}
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {detailTab === "audit" && (
                    <div className="space-y-6">
                      <div>
                        <h3 className="text-xs font-semibold text-[#C8A96B] mb-2">
                          Human & Workflow History
                        </h3>
                        <div className="border border-[#252F3D] divide-y divide-[#252F3D] bg-[#080F1D]">
                          {selectedItem.resolution_history.map((ev) => (
                            <div key={ev.id} className="px-4 py-3">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold text-[#F4F3EF]">
                                  {ev.action}{" "}
                                  <span className="text-[#929CAB] font-normal">
                                    · {ev.actor}
                                  </span>
                                </span>
                                <span className="text-[11px] font-mono-tabular text-[#929CAB]">
                                  {formatShortTimestamp(ev.timestamp)}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-[#D9E0E8]">{ev.note}</p>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Threaded Review Comments */}
                      <div>
                        <h3 className="text-xs font-semibold text-[#C8A96B] mb-2">
                          Reviewer Comments ({selectedItem.comments?.length ?? 0})
                        </h3>
                        <form onSubmit={handleAddComment} className="flex items-center gap-2 mb-3">
                          <input
                            type="text"
                            value={commentText}
                            onChange={(e) => setCommentText(e.target.value)}
                            placeholder="Add an investigation note or vendor follow-up comment..."
                            className="flex-1 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
                          />
                          <button
                            type="submit"
                            disabled={busy || !commentText.trim()}
                            className="px-3.5 py-2 text-xs font-semibold border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            Post Comment
                          </button>
                        </form>
                        {(selectedItem.comments?.length ?? 0) === 0 ? (
                          <p className="text-xs text-[#929CAB]">
                            No comments posted on this invoice yet.
                          </p>
                        ) : (
                          <div className="border border-[#252F3D] divide-y divide-[#252F3D] bg-[#080F1D]">
                            {selectedItem.comments?.map((c) => (
                              <div key={c.id} className="px-4 py-3">
                                <div className="flex items-baseline justify-between gap-2 text-[11px]">
                                  <span className="font-semibold text-[#F4F3EF]">{c.author}</span>
                                  <span className="font-mono-tabular text-[#929CAB]">
                                    {formatShortTimestamp(c.timestamp)}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-[#D9E0E8]">{c.body}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div>
                        <h3 className="text-xs font-semibold text-[#929CAB] mb-2">
                          Match Evaluation Log
                        </h3>
                        <div className="border border-[#252F3D] bg-[#030509] p-4 space-y-1.5 text-xs font-mono text-[#AAB7C8]">
                          {selectedItem.match_result.audit_trail.map((line, i) => (
                            <p key={i}>
                              {String(i + 1).padStart(2, "0")}. {line}
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Action Bar */}
                <div className="px-6 py-4 border-t border-[#252F3D] bg-[#080F1D] space-y-3">
                  {showOverrideConfirm && (
                    <div className="border border-rose-500/40 bg-rose-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <p className="text-xs text-rose-200">
                        This invoice has a critical exception (duplicate risk or vendor mismatch).
                        Add an audit note below to override and approve.
                      </p>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleAction("approve", true)}
                          disabled={busy || actionNote.trim().length < 5}
                          className="px-3 py-1.5 text-xs font-semibold bg-rose-600 text-white hover:bg-rose-500 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                          Confirm Override
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowOverrideConfirm(false)}
                          className="px-3 py-1.5 text-xs text-[#D9E0E8] hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="text"
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="Add optional audit note (required for critical override)..."
                      className="flex-1 bg-[#030509] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
                    />

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {selectedItem.workflow_state === "needs_review" ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleAction("approve")}
                            disabled={busy}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction("hold")}
                            disabled={busy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] text-[#D9E0E8] hover:bg-[#141E30] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                            Hold
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction("escalate")}
                            disabled={busy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] text-amber-300 hover:bg-[#141E30] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Escalate
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAction("reject")}
                            disabled={busy}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] text-rose-400 hover:bg-[#141E30] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleAction("reopen")}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#252F3D] text-[#D9E0E8] hover:bg-[#141E30] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Reopen Review
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
