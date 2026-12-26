import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Download, RefreshCw, Search } from "lucide-react";
import { fetchAiDecisions, fetchAuditTrail, fetchSystemHealth } from "../api";
import { formatShortTimestamp } from "../format";
import type { AiDecisionLogEntry, AuditTrailEntry, SystemHealthData } from "../types";

interface AuditHealthViewProps {
  onOpenInvoice: (id: string) => void;
}

export default function AuditHealthView({ onOpenInvoice }: AuditHealthViewProps) {
  const [entries, setEntries] = useState<AuditTrailEntry[]>([]);
  const [aiLogs, setAiLogs] = useState<AiDecisionLogEntry[]>([]);
  const [health, setHealth] = useState<SystemHealthData | null>(null);
  const [tab, setTab] = useState<"audit" | "ai">("audit");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const [auditRes, healthRes, aiRes] = await Promise.all([
        fetchAuditTrail(),
        fetchSystemHealth(),
        fetchAiDecisions(),
      ]);
      setEntries(auditRes.entries);
      setHealth(healthRes);
      setAiLogs(aiRes.entries);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit & health data.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.invoice_number, e.vendor_name, e.action, e.actor, e.note]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [entries, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl text-[#F4F3EF]">
            Audit Trail & System Health
          </h2>
          <p className="mt-1 text-sm text-[#929CAB]">
            Chronological governance log across all invoice actions and reviewer comments, plus live runtime health and integration readiness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/audit-trail/export.csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B]"
          >
            <Download className="w-3.5 h-3.5" />
            Audit CSV
          </a>
          <a
            href="/api/invoices/export.csv"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B]"
          >
            <Download className="w-3.5 h-3.5" />
            Invoices CSV
          </a>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-rose-500/40 bg-rose-950/20 px-5 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* System Health & Integrations Grid */}
      {health && (
        <section className="grid grid-cols-2 lg:grid-cols-4 border border-[#252F3D] bg-[#080F1D]">
          <div className="px-5 py-4 border-b lg:border-b-0 border-r border-[#252F3D]">
            <p className="text-xs text-[#929CAB]">Platform Status</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-emerald-400">
              v{health.version} · Healthy
            </p>
            <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
              {health.node_version} · {health.memory_rss_mb} MB RAM
            </p>
          </div>
          <div className="px-5 py-4 border-b lg:border-b-0 lg:border-r border-[#252F3D]">
            <p className="text-xs text-[#929CAB]">AI Integration (Gemini)</p>
            <p
              className={`mt-1 text-lg font-semibold ${
                health.ai_configured ? "text-emerald-400" : "text-amber-300"
              }`}
            >
              {health.ai_configured ? "Connected" : "Key Not Set"}
            </p>
            <p className="mt-1 text-xs text-[#929CAB]">
              {health.ai_configured
                ? "AI OCR & Copilot synthesis active"
                : "Safe deterministic query active"}
            </p>
          </div>
          <div className="px-5 py-4 border-r border-[#252F3D]">
            <p className="text-xs text-[#929CAB]">Local Workspace Store</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-[#F4F3EF]">
              {(health.persistence_bytes / 1024).toFixed(1)} KB
            </p>
            <p className="mt-1 text-xs text-[#929CAB]">
              {health.records.invoices} inv · {health.records.vendors} vendors · {health.records.pos} POs
            </p>
          </div>
          <div className="px-5 py-4">
            <p className="text-xs text-[#929CAB]">Document Archive Storage</p>
            <p className="mt-1 font-mono-tabular text-lg font-semibold text-[#F4F3EF]">
              {health.upload_files} file(s)
            </p>
            <p className="mt-1 text-xs font-mono-tabular text-[#929CAB]">
              {(health.upload_bytes / 1024).toFixed(1)} KB · Uptime {health.uptime_seconds}s
            </p>
          </div>
        </section>
      )}

      {/* Searchable Global Audit Log / AI Decision Log */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab("audit")}
              className={`px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                tab === "audit"
                  ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                  : "border-[#252F3D] bg-[#080F1D] text-[#929CAB] hover:text-[#F4F3EF]"
              }`}
            >
              Global Audit Events ({filtered.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("ai")}
              className={`px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                tab === "ai"
                  ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                  : "border-[#252F3D] bg-[#080F1D] text-[#929CAB] hover:text-[#F4F3EF]"
              }`}
            >
              AI & Query Decision Log ({aiLogs.length})
            </button>
          </div>
          {tab === "audit" && (
            <label className="relative flex items-center w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-[#929CAB] absolute left-3 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice, actor, action..."
                className="w-full bg-[#080F1D] border border-[#252F3D] pl-9 pr-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
              />
            </label>
          )}
        </div>

        {tab === "audit" ? (
          <div className="overflow-x-auto border border-[#252F3D]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Invoice</th>
                  <th className="py-2.5 px-4 font-medium">Action</th>
                  <th className="py-2.5 px-4 font-medium">Actor</th>
                  <th className="py-2.5 px-4 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                {loading && entries.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#929CAB]">
                      Loading audit log...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#929CAB]">
                      No audit entries match the current search.
                    </td>
                  </tr>
                ) : (
                  filtered.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#101827]/60">
                      <td className="py-2.5 px-4 font-mono-tabular text-[#929CAB] whitespace-nowrap">
                        {formatShortTimestamp(ev.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onOpenInvoice(ev.invoice_id)}
                          className="inline-flex items-center gap-1 font-mono text-[#C8A96B] hover:underline cursor-pointer"
                        >
                          {ev.invoice_number}
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                      <td className="py-2.5 px-4 text-[#F4F3EF] whitespace-nowrap font-medium">
                        {ev.action}
                      </td>
                      <td className="py-2.5 px-4 text-[#D9E0E8] whitespace-nowrap">
                        {ev.actor}
                      </td>
                      <td className="py-2.5 px-4 text-[#AAB7C8] max-w-md">{ev.note}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#252F3D]">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#080F1D] border-b border-[#252F3D] text-[#929CAB]">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Kind / Mode</th>
                  <th className="py-2.5 px-4 font-medium">Prompt Ver.</th>
                  <th className="py-2.5 px-4 font-medium">Latency</th>
                  <th className="py-2.5 px-4 font-medium">Subject & Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#252F3D] bg-[#0B1322]">
                {aiLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#929CAB]">
                      No Copilot or AI decisions recorded yet. Run a query in Finance Copilot to populate this log.
                    </td>
                  </tr>
                ) : (
                  aiLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#101827]/60">
                      <td className="py-2.5 px-4 font-mono-tabular text-[#929CAB] whitespace-nowrap">
                        {formatShortTimestamp(log.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="text-[#F4F3EF] font-medium">{log.kind}</span>
                        <span className="block font-mono text-[10px] text-[#C8A96B]">{log.mode}</span>
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#D9E0E8] whitespace-nowrap">
                        {log.prompt_version}
                      </td>
                      <td className="py-2.5 px-4 font-mono-tabular text-[#929CAB] whitespace-nowrap">
                        {log.duration_ms} ms
                      </td>
                      <td className="py-2.5 px-4 text-[#AAB7C8] max-w-md">
                        <span className="text-[#F4F3EF] font-medium">{log.subject}</span>
                        <span className="block text-[11px] text-[#929CAB] mt-0.5">
                          {log.summary}
                          {log.requires_human_verification ? " · Human review required" : ""}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
