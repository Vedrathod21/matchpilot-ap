import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Download } from "lucide-react";
import { fetchAnalytics } from "../api";
import {
  formatCompactUsd,
  formatMoney,
  riskLevelLabel,
  riskLevelTextColor,
} from "../format";
import type { AnalyticsData, QueueItem } from "../types";

interface ExecutiveDashboardViewProps {
  items: QueueItem[];
  onOpenInvoice: (id: string) => void;
  onNavigate: (section: "queue" | "risks" | "vendors" | "ingest") => void;
}

export default function ExecutiveDashboardView({
  items,
  onOpenInvoice,
  onNavigate,
}: ExecutiveDashboardViewProps) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<"all" | "30d" | "90d" | "ytd">("all");

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchAnalytics()
      .then((res) => {
        if (active) {
          setData(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load analytics.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [items]);

  const departments = useMemo(() => {
    const s = new Set<string>();
    for (const i of items) s.add(i.invoice.department || "Operations");
    return Array.from(s).sort();
  }, [items]);

  const filteredItems = useMemo(() => {
    const now = Date.now();
    const yearStart = `${new Date().getUTCFullYear()}-01-01`;
    return items.filter((item) => {
      if (deptFilter !== "all" && (item.invoice.department || "Operations") !== deptFilter) {
        return false;
      }
      if (dateRange !== "all" && item.invoice.invoice_date) {
        if (dateRange === "ytd" && item.invoice.invoice_date < yearStart) return false;
        const ms = Date.parse(item.invoice.invoice_date);
        if (Number.isFinite(ms)) {
          const days = (now - ms) / (1000 * 60 * 60 * 24);
          if (dateRange === "30d" && days > 30) return false;
          if (dateRange === "90d" && days > 90) return false;
        }
      }
      return true;
    });
  }, [items, deptFilter, dateRange]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-28 bg-[#080F1D] border border-[#252F3D]" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-64 bg-[#080F1D] border border-[#252F3D]" />
          <div className="h-64 bg-[#080F1D] border border-[#252F3D]" />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="border border-rose-500/40 bg-rose-950/20 p-6 text-sm text-rose-200">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const maxVendorSpend = Math.max(
    1,
    ...data.spend_by_vendor.map((v) => v.spend)
  );
  const maxDeptSpend = Math.max(
    1,
    ...data.spend_by_department.map((d) => d.spend)
  );
  const maxExcCount = Math.max(
    1,
    ...data.exceptions_by_category.map((e) => e.count)
  );
  const maxMonthValue = Math.max(
    1,
    ...data.monthly_trend.map((m) => m.value)
  );

  const riskHotspots = items
    .filter((i) => (i.risk_assessment?.score ?? 0) >= 25)
    .sort((a, b) => (b.risk_assessment?.score ?? 0) - (a.risk_assessment?.score ?? 0))
    .slice(0, 5);

  const isFiltered = deptFilter !== "all" || dateRange !== "all";
  const viewValue = isFiltered
    ? filteredItems.reduce((s, i) => s + i.invoice.total, 0)
    : data.total_value;
  const viewCount = isFiltered ? filteredItems.length : data.total_invoices;
  const viewMatched = isFiltered
    ? filteredItems.filter((i) => i.match_result.status === "perfect_match").length
    : data.matched_count;
  const viewMatchRate = viewCount > 0 ? (viewMatched / viewCount) * 100 : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl text-[#F4F3EF]">
            Executive Dashboard
          </h2>
          <p className="mt-1 text-sm text-[#929CAB]">
            Live accounts payable performance, exception exposure, overdue obligations, vendor spend, and fraud risk posture.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="bg-[#080F1D] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B] cursor-pointer"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            aria-label="Filter by date range"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as "all" | "30d" | "90d" | "ytd")}
            className="bg-[#080F1D] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B] cursor-pointer"
          >
            <option value="all">All Dates</option>
            <option value="30d">Last 30 Days</option>
            <option value="90d">Last 90 Days</option>
            <option value="ytd">Year to Date</option>
          </select>

          <a
            href="/api/analytics/export.csv"
            download="matchpilot_ap_report.csv"
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV Report
          </a>
        </div>
      </div>

      {/* Obligations & Success Rate Strip (G) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#252F3D] bg-[#0B1322]">
        <div className="px-5 py-3 border-b sm:border-b-0 sm:border-r border-[#252F3D] flex items-baseline justify-between gap-2">
          <span className="text-xs text-[#929CAB]">Processing Success Rate</span>
          <span className="font-mono-tabular text-sm font-semibold text-emerald-400">
            {(data.processing_success_rate_pct ?? data.match_rate_pct).toFixed(1)}%
          </span>
        </div>
        <div className="px-5 py-3 border-b sm:border-b-0 sm:border-r border-[#252F3D] flex items-baseline justify-between gap-2">
          <span className="text-xs text-[#929CAB]">Overdue Unpaid Invoices</span>
          <span className={`font-mono-tabular text-sm font-semibold ${(data.overdue_count ?? 0) > 0 ? "text-rose-400" : "text-[#F4F3EF]"}`}>
            {data.overdue_count ?? 0} ({formatCompactUsd(data.overdue_value ?? 0)})
          </span>
        </div>
        <div className="px-5 py-3 flex items-baseline justify-between gap-2">
          <span className="text-xs text-[#929CAB]">Upcoming 30-Day Obligations</span>
          <span className="font-mono-tabular text-sm font-semibold text-[#C8A96B]">
            {formatCompactUsd(data.upcoming_obligations_30d ?? 0)}
          </span>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 border border-[#252F3D] bg-[#080F1D]">
        <div className="px-5 py-4 border-b lg:border-b-0 border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">
            Processed Value{isFiltered ? " (Filtered)" : ""}
          </p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#F4F3EF]">
            {formatCompactUsd(viewValue)}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            {viewCount} invoices
          </p>
        </div>

        <div className="px-5 py-4 border-b lg:border-b-0 lg:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Match Rate</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-emerald-400">
            {viewMatchRate.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            {viewMatched} clean matches
          </p>
        </div>

        <div className="px-5 py-4 border-b lg:border-b-0 border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Value at Risk</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-[#C8A96B]">
            {formatCompactUsd(data.summary.value_at_risk)}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            {data.summary.open_exceptions} open exceptions
          </p>
        </div>

        <div className="px-5 py-4 border-b lg:border-b-0 lg:border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">Avg OCR Accuracy</p>
          <p
            className={`mt-1 font-mono-tabular text-xl font-semibold ${
              data.ocr_accuracy_pct >= 80
                ? "text-emerald-400"
                : data.ocr_accuracy_pct >= 65
                  ? "text-amber-300"
                  : "text-rose-400"
            }`}
          >
            {data.ocr_accuracy_pct.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            {data.summary.low_ocr_count} flagged low
          </p>
        </div>

        <div className="px-5 py-4 border-r border-[#252F3D]">
          <p className="text-xs text-[#929CAB]">High-Risk Invoices</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-rose-400">
            {data.high_risk_invoices}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            Score ≥ 50 / 100
          </p>
        </div>

        <div className="px-5 py-4">
          <p className="text-xs text-[#929CAB]">Duplicate Alerts</p>
          <p className="mt-1 font-mono-tabular text-xl font-semibold text-orange-400">
            {data.duplicate_alerts}
          </p>
          <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
            Outstanding: {formatCompactUsd(data.outstanding_liability)}
          </p>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Spend by Vendor */}
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#C8A96B]">
              Expenditure by Vendor
            </h3>
            <button
              type="button"
              onClick={() => onNavigate("vendors")}
              className="text-xs text-[#929CAB] hover:text-[#C8A96B] transition-colors cursor-pointer"
            >
              View Directory
            </button>
          </div>
          {data.spend_by_vendor.length === 0 ? (
            <p className="text-xs text-[#929CAB]">No vendor spend recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {data.spend_by_vendor.map((row) => {
                const widthPct = Math.max(4, (row.spend / maxVendorSpend) * 100);
                return (
                  <div key={row.vendor} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-[#F4F3EF] truncate">{row.vendor}</span>
                      <span className="font-mono-tabular text-[#D9E0E8] shrink-0">
                        {formatCompactUsd(row.spend)}{" "}
                        <span className="text-[#929CAB]">
                          · {row.invoices} inv
                          {row.exceptions > 0 ? ` · ${row.exceptions} exc` : ""}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#030509] w-full">
                      <div
                        className="h-full bg-[#C8A96B]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Spend by Department */}
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
          <h3 className="text-xs font-semibold text-[#C8A96B]">
            Expenditure by Department
          </h3>
          {data.spend_by_department.length === 0 ? (
            <p className="text-xs text-[#929CAB]">No department data available.</p>
          ) : (
            <div className="space-y-3">
              {data.spend_by_department.map((row) => {
                const widthPct = Math.max(4, (row.spend / maxDeptSpend) * 100);
                return (
                  <div key={row.department} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-[#F4F3EF]">{row.department}</span>
                      <span className="font-mono-tabular text-[#D9E0E8]">
                        {formatCompactUsd(row.spend)}{" "}
                        <span className="text-[#929CAB]">· {row.invoices} inv</span>
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#030509] w-full">
                      <div
                        className="h-full bg-[#315D91]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Exception Breakdown */}
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#C8A96B]">
              Exception Breakdown
            </h3>
            <button
              type="button"
              onClick={() => onNavigate("queue")}
              className="text-xs text-[#929CAB] hover:text-[#C8A96B] transition-colors cursor-pointer"
            >
              Open Queue
            </button>
          </div>
          {data.exceptions_by_category.length === 0 ? (
            <p className="text-xs text-emerald-400">
              No active exceptions across processed invoices.
            </p>
          ) : (
            <div className="space-y-3">
              {data.exceptions_by_category.map((row) => {
                const widthPct = Math.max(8, (row.count / maxExcCount) * 100);
                return (
                  <div key={row.category} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="text-[#D9E0E8] capitalize">
                        {row.category.replace(/_/g, " ")}
                      </span>
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {row.count}
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#030509] w-full">
                      <div
                        className="h-full bg-[#6550A0]"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Monthly Volume Trend */}
        <section className="border border-[#252F3D] bg-[#080F1D] p-5 space-y-4">
          <h3 className="text-xs font-semibold text-[#C8A96B]">
            Monthly AP Volume
          </h3>
          {data.monthly_trend.length === 0 ? (
            <p className="text-xs text-[#929CAB]">No monthly invoice history yet.</p>
          ) : (
            <div className="space-y-3">
              {data.monthly_trend.map((row) => {
                const widthPct = Math.max(4, (row.value / maxMonthValue) * 100);
                return (
                  <div key={row.month} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-3 text-xs">
                      <span className="font-mono-tabular text-[#F4F3EF]">
                        {row.month}
                      </span>
                      <span className="font-mono-tabular text-[#D9E0E8]">
                        {formatCompactUsd(row.value)}{" "}
                        <span className="text-[#929CAB]">
                          · {row.invoices} inv
                          {row.exceptions > 0 ? ` · ${row.exceptions} exc` : ""}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#030509] w-full">
                      <div
                        className="h-full bg-emerald-500/80"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Risk Hotspots Quick-Jump */}
      <section className="border border-[#252F3D] bg-[#080F1D]">
        <div className="px-5 py-3.5 border-b border-[#252F3D] flex items-center justify-between gap-4">
          <h3 className="text-xs font-semibold text-[#C8A96B]">
            Priority Risk & Exception Hotspots
          </h3>
          <button
            type="button"
            onClick={() => onNavigate("risks")}
            className="text-xs text-[#929CAB] hover:text-[#C8A96B] transition-colors cursor-pointer"
          >
            View All Risk Signals
          </button>
        </div>

        {riskHotspots.length === 0 ? (
          <div className="px-5 py-8 text-xs text-[#929CAB]">
            No elevated or critical risk signals currently active.
          </div>
        ) : (
          <div className="divide-y divide-[#252F3D]">
            {riskHotspots.map((item) => {
              const risk = item.risk_assessment;
              return (
                <div
                  key={item.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#101827]/60 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-2 text-xs">
                      <span className="font-mono-tabular font-semibold text-[#F4F3EF]">
                        {item.invoice.invoice_number}
                      </span>
                      <span aria-hidden="true" className="text-[#252F3D]">
                        ·
                      </span>
                      <span className="text-[#D9E0E8]">
                        {item.invoice.vendor_name}
                      </span>
                      <span aria-hidden="true" className="text-[#252F3D]">
                        ·
                      </span>
                      <span
                        className={`font-medium ${riskLevelTextColor(
                          risk?.level ?? "low"
                        )}`}
                      >
                        {riskLevelLabel(risk?.level ?? "low")} ({risk?.score ?? 0}/100)
                      </span>
                    </div>
                    <p className="text-xs text-[#929CAB] truncate">
                      {risk?.finding_summary ?? item.match_result.explanation_summary}
                    </p>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <span className="font-mono-tabular text-xs text-[#F4F3EF]">
                      {formatMoney(item.invoice.total, item.invoice.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(item.id)}
                      className="inline-flex items-center gap-1 text-xs text-[#C8A96B] hover:underline cursor-pointer"
                    >
                      Inspect
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
