import { useEffect, useMemo, useState } from "react";
import { Check, RefreshCw, ShieldAlert } from "lucide-react";
import { fetchIntegrations, testIntegration, updateIntegration } from "../api";
import { formatShortTimestamp } from "../format";
import type { IntegrationAdapterDTO } from "../types";

interface IntegrationsViewProps {
  onNotify: (text: string, tone?: "ok" | "error") => void;
}

const CATEGORY_LABELS: Record<IntegrationAdapterDTO["category"] | "all", string> = {
  all: "All Adapters",
  erp: "ERP & Accounting",
  storage: "Cloud Storage",
  email: "Email Intake",
  esign: "E-Signature",
  payments: "Payment Rails",
  tax: "Tax & E-Invoice",
};

export default function IntegrationsView({ onNotify }: IntegrationsViewProps) {
  const [adapters, setAdapters] = useState<IntegrationAdapterDTO[]>([]);
  const [category, setCategory] = useState<IntegrationAdapterDTO["category"] | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [endpointUrl, setEndpointUrl] = useState("");
  const [companyCode, setCompanyCode] = useState("");
  const [syncDirection, setSyncDirection] = useState<"inbound" | "outbound" | "bidirectional">("bidirectional");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetchIntegrations();
      setAdapters(res.integrations);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load integration adapters.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    if (category === "all") return adapters;
    return adapters.filter((a) => a.category === category);
  }, [adapters, category]);

  const selected = useMemo(
    () => adapters.find((a) => a.id === selectedId) ?? null,
    [adapters, selectedId]
  );

  function openAdapter(adapter: IntegrationAdapterDTO) {
    setSelectedId(adapter.id);
    setEndpointUrl(adapter.endpoint_url);
    setCompanyCode(adapter.company_code);
    setSyncDirection(adapter.sync_direction);
  }

  async function handleSave() {
    if (!selected || saving) return;
    setSaving(true);
    try {
      const res = await updateIntegration(selected.id, {
        endpoint_url: endpointUrl,
        company_code: companyCode,
        sync_direction: syncDirection,
      });
      setAdapters((prev) => prev.map((a) => (a.id === selected.id ? res.integration : a)));
      onNotify(`Saved non-secret settings for ${selected.name}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Failed to save adapter settings.", "error");
    } finally {
      setSaving(false);
    }
  }

  async function handleTest(adapter: IntegrationAdapterDTO) {
    setTestingId(adapter.id);
    try {
      const res = await testIntegration(adapter.id);
      setAdapters((prev) => prev.map((a) => (a.id === adapter.id ? res.integration : a)));
      onNotify(res.integration.last_message, res.verified ? "ok" : "error");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Dry-run check failed.", "error");
    } finally {
      setTestingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-3xl text-[#F4F3EF]">
            Integration Center
          </h2>
          <p className="mt-1 text-sm text-[#929CAB]">
            Adapter specifications for ERP, storage, email intake, e-signature, payment rails, and tax verification. No external connections are active without server credentials.
          </p>
        </div>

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

      {/* Honest status banner */}
      <div className="flex items-start gap-3 border border-[#C8A96B]/40 bg-[#C8A96B]/10 px-4 py-3 text-xs text-[#F4F3EF]">
        <ShieldAlert className="w-4 h-4 text-[#C8A96B] shrink-0 mt-0.5" />
        <p>
          Credentials and API keys are never stored in browser forms or local JSON files — they must be supplied through server environment variables. Payment release remains strictly staging-only.
        </p>
      </div>

      {error && (
        <div className="border border-rose-500/40 bg-rose-950/20 px-5 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Category tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#252F3D] pb-3">
        {(Object.keys(CATEGORY_LABELS) as Array<IntegrationAdapterDTO["category"] | "all">).map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 text-xs font-medium border cursor-pointer ${
              category === cat
                ? "border-[#C8A96B] bg-[#C8A96B]/15 text-[#C8A96B]"
                : "border-[#252F3D] bg-[#080F1D] text-[#929CAB] hover:text-[#F4F3EF]"
            }`}
          >
            {CATEGORY_LABELS[cat]}
          </button>
        ))}
      </div>

      {/* Adapter grid + config drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className={`${selected ? "lg:col-span-2" : "lg:col-span-3"} grid grid-cols-1 md:grid-cols-2 gap-4`}>
          {filtered.map((adapter) => {
            const isSelected = adapter.id === selectedId;
            return (
              <div
                key={adapter.id}
                className={`border bg-[#080F1D] p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isSelected ? "border-[#C8A96B]" : "border-[#252F3D] hover:border-[#3A4A5E]"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#F4F3EF]">{adapter.name}</p>
                      <p className="text-[11px] font-mono text-[#929CAB] uppercase tracking-wider mt-0.5">
                        {CATEGORY_LABELS[adapter.category]} · {adapter.sync_direction}
                      </p>
                    </div>
                    <span
                      className={`text-[11px] font-mono whitespace-nowrap px-2 py-0.5 border ${
                        adapter.status === "configured_unverified"
                          ? "border-amber-400/50 text-amber-300 bg-amber-950/20"
                          : "border-[#252F3D] text-[#929CAB] bg-[#0B1322]"
                      }`}
                    >
                      {adapter.status === "configured_unverified" ? "Configured (Unverified)" : "Not Configured"}
                    </span>
                  </div>

                  <p className="text-xs text-[#AAB7C8] leading-relaxed">{adapter.description}</p>

                  <div className="text-[11px] text-[#929CAB] space-y-1 pt-1">
                    <p>
                      <span className="text-[#D9E0E8]">Capabilities:</span>{" "}
                      {adapter.capabilities.join(" · ")}
                    </p>
                    <p className="font-mono text-[10px]">
                      Env missing: {adapter.env_missing.length > 0 ? adapter.env_missing.join(", ") : "None"}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#252F3D]">
                  <button
                    type="button"
                    onClick={() => openAdapter(adapter)}
                    className="px-3 py-1.5 text-xs font-medium border border-[#252F3D] bg-[#0B1322] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] cursor-pointer"
                  >
                    Configure
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTest(adapter)}
                    disabled={testingId === adapter.id}
                    className="px-3 py-1.5 text-xs font-medium border border-[#252F3D] bg-[#0B1322] text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer disabled:opacity-50"
                  >
                    {testingId === adapter.id ? "Checking..." : "Dry-Run Check"}
                  </button>
                  {adapter.last_checked_at && (
                    <span className="ml-auto text-[10px] font-mono-tabular text-[#929CAB]">
                      Checked {formatShortTimestamp(adapter.last_checked_at)}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {selected && (
          <aside className="border border-[#C8A96B]/60 bg-[#080F1D] p-5 space-y-4 self-start">
            <div className="flex items-start justify-between gap-2 border-b border-[#252F3D] pb-3">
              <div>
                <p className="text-xs font-mono text-[#C8A96B]">Adapter Configuration</p>
                <h3 className="text-base font-semibold text-[#F4F3EF] mt-0.5">{selected.name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="text-xs text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs text-[#929CAB]">HTTPS Endpoint URL (non-secret)</span>
                <input
                  type="url"
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  className="w-full bg-[#0B1322] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#647082] focus:outline-none focus:border-[#C8A96B]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#929CAB]">Company / Tenant Code</span>
                <input
                  type="text"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value)}
                  placeholder="US01"
                  className="w-full bg-[#0B1322] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] placeholder:text-[#647082] focus:outline-none focus:border-[#C8A96B]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs text-[#929CAB]">Sync Direction</span>
                <select
                  value={syncDirection}
                  onChange={(e) => setSyncDirection(e.target.value as "inbound" | "outbound" | "bidirectional")}
                  className="w-full bg-[#0B1322] border border-[#252F3D] px-3 py-2 text-xs text-[#F4F3EF] focus:outline-none focus:border-[#C8A96B]"
                >
                  <option value="inbound">Inbound</option>
                  <option value="outbound">Outbound</option>
                  <option value="bidirectional">Bidirectional</option>
                </select>
              </label>
            </div>

            <div className="border-t border-[#252F3D] pt-3 space-y-2 text-[11px] text-[#929CAB]">
              <p className="font-medium text-[#D9E0E8]">Required Server Environment Variables</p>
              <ul className="space-y-1 font-mono">
                {selected.required_env_vars.map((envVar) => {
                  const present = selected.env_present.includes(envVar);
                  return (
                    <li key={envVar} className={present ? "text-emerald-400" : "text-amber-300"}>
                      {present ? "✓" : "○"} {envVar}
                    </li>
                  );
                })}
              </ul>
              <p className="pt-1 text-[#AAB7C8] leading-relaxed">{selected.last_message}</p>
            </div>

            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#C8A96B] text-[#030509] hover:bg-[#D5BA82] cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? "Saving..." : "Save Configuration"}
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
