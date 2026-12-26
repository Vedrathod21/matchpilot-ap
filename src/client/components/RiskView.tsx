import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Download, ShieldAlert } from "lucide-react";
import { fetchRisks } from "../api";
import {
  formatMoney,
  riskLevelLabel,
  riskLevelTextColor,
  severityLabel,
  severityTextColor,
  workflowLabel,
  workflowTextColor,
} from "../format";
import type { FlaggedRiskRecord, QueueItem } from "../types";

interface RiskViewProps {
  items: QueueItem[];
  onOpenInvoice: (id: string) => void;
}

type RiskFilter = "all" | "confirmed" | "anomaly" | "critical";

export default function RiskView({ items, onOpenInvoice }: RiskViewProps) {
  const [flagged, setFlagged] = useState<FlaggedRiskRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<RiskFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchRisks()
      .then((res) => {
        if (active) {
          setFlagged(res.flagged);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load risk signals.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [items]);

  const counts = useMemo(() => {
    let confirmedSignals = 0;
    let anomalySignals = 0;
    let criticalInvoices = 0;
    for (const row of flagged) {
      if (row.risk.level === "critical") criticalInvoices += 1;
      for (const sig of row.risk.signals) {
        if (sig.finding_type === "confirmed_finding") confirmedSignals += 1;
        else anomalySignals += 1;
      }
    }
    return { confirmedSignals, anomalySignals, criticalInvoices };
  }, [flagged]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const row of flagged) {
      for (const sig of row.risk.signals) {
        if (sig.category) set.add(sig.category);
      }
    }
    return Array.from(set).sort();
  }, [flagged]);

  const filtered = useMemo(() => {
    return flagged.filter((row) => {
      if (categoryFilter !== "all") {
        if (!row.risk.signals.some((s) => s.category === categoryFilter)) return false;
      }
      if (filter === "critical") return row.risk.level === "critical";
      if (filter === "confirmed") {
        return row.risk.signals.some((s) => s.finding_type === "confirmed_finding");
      }
      if (filter === "anomaly") {
        return row.risk.signals.some((s) => s.finding_type === "anomaly_alert");
      }
      return true;
    });
  }, [flagged, filter, categoryFilter]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">
          Fraud & Risk Monitoring
        </h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Deterministic financial risk intelligence screening for duplicate payments, vendor hijacking, split-invoice threshold evasion, and bank remittance mismatches. Anomaly alerts are always distinguished from confirmed rule findings.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#252F3D] bg-[#080F1D]">
        <div className="px-5 py-4 border-b sm:border-b-0 sm:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Critical Risk Invoices</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-rose-400">
            {counts.criticalInvoices}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            Approval blocked without override reason
          </p>
        </div>

        <div className="px-5 py-4 border-b sm:border-b-0 sm:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Confirmed Rule Findings</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-orange-400">
            {counts.confirmedSignals}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            Exact duplicates, flagged vendors, PO mismatches
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs text-[#929CAB]">Anomaly Alerts</p>
          <p className="mt-1 font-mono-tabular text-2xl font-semibold text-amber-300">
            {counts.anomalySignals}
          </p>
          <p className="mt-1 text-xs text-[#929CAB]">
            Indicators requiring human investigation
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 bg-[#080F1D] border border-[#252F3D] p-1 overflow-x-auto max-w-full">
          {(
            [
              { id: "all", label: "All Flagged", count: flagged.length },
              { id: "critical", label: "Critical", count: counts.criticalInvoices },
              { id: "confirmed", label: "Confirmed Findings", count: counts.confirmedSignals },
              { id: "anomaly", label: "Anomaly Alerts", count: counts.anomalySignals },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? "bg-[#141E30] text-[#C8A96B]"
                  : "text-[#929CAB] hover:text-[#F4F3EF]"
              }`}
            >
              {tab.label}{" "}
              <span className="font-mono-tabular text-[11px] opacity-80">
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Filter by risk category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="bg-[#080F1D] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B] cursor-pointer"
          >
            <option value="all">All Risk Categories</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <a
            href="/api/risks/export.csv"
            download="matchpilot-risk-report.csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Risk CSV
          </a>
        </div>
      </div>

      {loading ? (
        <div className="h-64 border border-[#252F3D] bg-[#080F1D]" />
      ) : error ? (
        <div className="border border-rose-500/40 bg-rose-950/20 p-6 text-sm text-rose-200">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-[#252F3D] bg-[#080F1D] p-12 text-center">
          <p className="text-sm text-[#D9E0E8]">
            No invoices match the selected risk filter.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((row) => (
            <article
              key={row.queue_id}
              className="border border-[#252F3D] bg-[#080F1D]"
            >
              {/* Record Header */}
              <div className="px-5 py-4 border-b border-[#252F3D] flex flex-wrap items-center justify-between gap-4 bg-[#0B1322]">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2 text-xs">
                    <span className="font-mono-tabular font-semibold text-[#F4F3EF]">
                      {row.invoice_number}
                    </span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      ·
                    </span>
                    <span className="text-[#D9E0E8]">{row.vendor_name}</span>
                    <span aria-hidden="true" className="text-[#252F3D]">
                      ·
                    </span>
                    <span className={`font-medium ${workflowTextColor(row.workflow_state)}`}>
                      {workflowLabel(row.workflow_state)}
                    </span>
                  </div>
                  <p className="text-xs text-[#929CAB]">
                    {row.risk.finding_summary}
                  </p>
                </div>

                <div className="flex items-center gap-5 shrink-0">
                  <div className="text-right">
                    <p className="text-[11px] text-[#929CAB]">Risk Score</p>
                    <p
                      className={`font-mono-tabular text-lg font-semibold ${riskLevelTextColor(
                        row.risk.level
                      )}`}
                    >
                      {row.risk.score}/100{" "}
                      <span className="text-xs font-normal">
                        ({riskLevelLabel(row.risk.level)})
                      </span>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#929CAB]">Amount</p>
                    <p className="font-mono-tabular text-sm text-[#F4F3EF]">
                      {formatMoney(row.total, row.currency)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenInvoice(row.queue_id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#C8A96B] text-[#C8A96B] hover:bg-[#C8A96B] hover:text-[#030509] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Open in Queue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Individual Risk Signals */}
              <div className="divide-y divide-[#252F3D]">
                {row.risk.signals.map((sig) => (
                  <div key={sig.code} className="px-5 py-4 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <ShieldAlert
                          className={`w-3.5 h-3.5 self-center shrink-0 ${severityTextColor(
                            sig.severity
                          )}`}
                        />
                        <span className={`text-xs font-semibold ${severityTextColor(sig.severity)}`}>
                          {severityLabel(sig.severity)}
                        </span>
                        <span aria-hidden="true" className="text-[#252F3D]">
                          ·
                        </span>
                        <span
                          className={`text-xs font-medium ${
                            sig.finding_type === "confirmed_finding"
                              ? "text-rose-300"
                              : "text-amber-300"
                          }`}
                        >
                          {sig.finding_type === "confirmed_finding"
                            ? "Confirmed Finding"
                            : "Anomaly Alert"}
                        </span>
                        <span aria-hidden="true" className="text-[#252F3D]">
                          ·
                        </span>
                        <h4 className="text-sm font-semibold text-[#F4F3EF]">
                          {sig.title}
                        </h4>
                      </div>
                      <span className="font-mono-tabular text-xs text-[#929CAB]">
                        +{sig.points} pts · {sig.category}
                      </span>
                    </div>

                    <p className="text-xs text-[#D9E0E8] leading-relaxed">
                      {sig.explanation}
                    </p>

                    {sig.evidence.length > 0 && (
                      <p className="text-[11px] font-mono-tabular text-[#929CAB]">
                        Evidence: {sig.evidence.join(" · ")}
                      </p>
                    )}

                    {sig.investigation_steps.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[11px] font-semibold text-[#C8A96B]">
                          Investigation Steps:
                        </p>
                        <ul className="mt-1 space-y-0.5 text-xs text-[#AAB7C8] list-disc pl-5">
                          {sig.investigation_steps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
