import { useCallback, useEffect, useMemo, useState } from "react";
import { Bell, Menu, RotateCcw, X } from "lucide-react";
import { fetchWorkspace, resetDemoWorkspace } from "./api";
import AccessControlView from "./components/AccessControlView";
import ApprovalsView from "./components/ApprovalsView";
import AuditHealthView from "./components/AuditHealthView";
import BrandView from "./components/BrandView";
import CloudDynastyEmblem from "./components/CloudDynastyEmblem";
import CopilotView from "./components/CopilotView";
import ExceptionQueueView from "./components/ExceptionQueueView";
import ExecutiveDashboardView from "./components/ExecutiveDashboardView";
import IngestView from "./components/IngestView";
import IntegrationsView from "./components/IntegrationsView";
import RecordsView from "./components/RecordsView";
import RiskView from "./components/RiskView";
import TolerancesView from "./components/TolerancesView";
import VendorsView from "./components/VendorsView";
import type { QueueItem, WorkspaceSnapshot } from "./types";

type NavSection =
  | "executive"
  | "queue"
  | "approvals"
  | "ingest"
  | "risks"
  | "vendors"
  | "records"
  | "copilot"
  | "audit"
  | "integrations"
  | "access"
  | "tolerances"
  | "brand";

const NAV_ITEMS: Array<{ key: NavSection; label: string }> = [
  { key: "executive", label: "Executive Dashboard" },
  { key: "queue", label: "Exception Queue" },
  { key: "approvals", label: "Approvals & Payments" },
  { key: "ingest", label: "Ingest Document" },
  { key: "risks", label: "Fraud & Risk" },
  { key: "vendors", label: "Vendors" },
  { key: "records", label: "3-Way & Contracts" },
  { key: "copilot", label: "Finance Copilot" },
  { key: "audit", label: "Audit & Health" },
  { key: "integrations", label: "Integration Center" },
  { key: "access", label: "Roles & Access" },
  { key: "tolerances", label: "Policy & Tolerances" },
  { key: "brand", label: "Brand Architecture" },
];

const NAV_LABELS: Record<NavSection, string> = Object.fromEntries(
  NAV_ITEMS.map((item) => [item.key, item.label])
) as Record<NavSection, string>;

export default function App() {
  const [section, setSection] = useState<NavSection>("executive");
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [resetting, setResetting] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement;
      const scrollable = Math.max(0, doc.scrollHeight - window.innerHeight);
      const pct = scrollable > 0 ? Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100)) : 0;
      setScrollProgress(pct);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [section, loading]);

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setNotice({ text, tone });
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const refresh = useCallback(async () => {
    try {
      const data = await fetchWorkspace();
      setWorkspace(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load workspace.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleResetDemo() {
    if (resetting) return;
    setResetting(true);
    try {
      const data = await resetDemoWorkspace();
      setWorkspace(data);
      setSelectedId(data.items[0]?.id ?? null);
      notify("Demo queue, vendors, contracts, POs, receipts, and policies reset.");
    } catch (err) {
      notify(err instanceof Error ? err.message : "Reset failed", "error");
    } finally {
      setResetting(false);
    }
  }

  async function handleIngested(item: QueueItem, message: string) {
    await refresh();
    setSelectedId(item.id);
    notify(message);
  }

  const openInvoiceInQueue = useCallback((id: string) => {
    setSelectedId(id);
    setSection("queue");
    setMobileNavOpen(false);
    setNotifOpen(false);
  }, []);

  const liveNotifications = useMemo(() => {
    if (!workspace) return [];
    const alerts: Array<{ id: string; invoiceId: string; label: string; detail: string; tone: "critical" | "warning" }> = [];
    for (const item of workspace.items) {
      if (item.workflow_state === "approved" || item.workflow_state === "rejected") continue;
      if (item.risk_assessment?.level === "critical") {
        alerts.push({
          id: `risk-${item.id}`,
          invoiceId: item.id,
          label: `${item.invoice.invoice_number} · Critical Risk (${item.risk_assessment.score})`,
          detail: item.risk_assessment.finding_summary,
          tone: "critical",
        });
      } else if (item.sla?.status === "breached") {
        alerts.push({
          id: `sla-${item.id}`,
          invoiceId: item.id,
          label: `${item.invoice.invoice_number} · SLA Breached`,
          detail: `Assigned to ${item.assigned_owner}`,
          tone: "critical",
        });
      } else if (item.workflow_state === "escalated") {
        alerts.push({
          id: `esc-${item.id}`,
          invoiceId: item.id,
          label: `${item.invoice.invoice_number} · Escalated`,
          detail: item.invoice.vendor_name,
          tone: "warning",
        });
      } else if (item.sla?.status === "at_risk") {
        alerts.push({
          id: `risk-sla-${item.id}`,
          invoiceId: item.id,
          label: `${item.invoice.invoice_number} · SLA At Risk`,
          detail: `${item.sla.hours_remaining}h remaining`,
          tone: "warning",
        });
      }
    }
    return alerts;
  }, [workspace]);

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#080F1D]">
      <div className="h-16 px-5 flex items-center justify-between border-b border-[#252F3D]">
        <button
          type="button"
          onClick={() => {
            setSection("executive");
            setMobileNavOpen(false);
          }}
          className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer group"
        >
          <CloudDynastyEmblem size={26} animated />
          <span className="leading-none">
            <span className="block font-display text-lg font-semibold tracking-wider text-[#F4F3EF] group-hover:text-[#D9E0E8] transition-colors">
              MATCHPILOT AP
            </span>
            <span className="block mt-0.5 text-[9px] font-mono tracking-[0.18em] text-[#C8A96B]">
              CLOUD DYNASTY
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1 text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map(({ key, label }) => {
          const active = section === key;
          let count: number | null = null;
          if (workspace) {
            if (key === "queue") count = workspace.summary.open_exceptions;
            else if (key === "approvals") {
              count = workspace.items.filter(
                (i) => i.workflow_state === "needs_review" || i.workflow_state === "escalated"
              ).length;
            } else if (key === "risks") count = workspace.summary.high_risk_count;
            else if (key === "vendors") count = workspace.vendors.length;
            else if (key === "records") {
              count =
                workspace.pos.length +
                workspace.receipts.length +
                workspace.contracts.length;
            }
          }

          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setSection(key);
                setMobileNavOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm transition-colors whitespace-nowrap cursor-pointer border-b ${
                active
                  ? "bg-[#101827]/80 text-[#C8A96B] font-medium border-[#C8A96B]/60"
                  : "text-[#AAB7C8] hover:text-[#F4F3EF] hover:bg-[#101827]/45 border-transparent hover:border-[#AAB7C8]/25"
              }`}
            >
              <span>{label}</span>
              {count !== null && (
                <span
                  className={`font-mono-tabular text-xs ${
                    key === "risks" && count > 0
                      ? "text-rose-400"
                      : "text-[#929CAB]"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-[#252F3D]">
        <button
          type="button"
          onClick={handleResetDemo}
          disabled={resetting}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs text-[#AAB7C8] border border-[#252F3D] hover:bg-[#101827] hover:text-[#F4F3EF] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {resetting ? "Resetting..." : "Reset Demo Data"}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex cd-atmosphere text-[#F4F3EF]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 border-r border-[#252F3D] sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-[264px] max-w-[85vw] h-full border-r border-[#252F3D] z-10">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Transparent Midnight Glass Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-[#252F3D] cd-glass-header sticky top-0 z-30 flex items-center justify-between gap-4 relative">
          {/* Celestial scroll progress indicator */}
          <div
            aria-hidden="true"
            className="absolute bottom-[-1px] left-0 h-[1.5px] pointer-events-none transition-[width] duration-150"
            style={{
              width: `${scrollProgress}%`,
              background: "linear-gradient(90deg, #C8A96B 0%, #315D91 58%, #6550A0 100%)",
            }}
          />
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden p-1.5 text-[#D9E0E8] hover:text-[#F4F3EF] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <button
                type="button"
                onClick={() => setSection("brand")}
                className="text-[#AAB7C8] hover:text-[#C8A96B] transition-colors hidden sm:inline cursor-pointer"
              >
                Cloud Dynasty
              </button>
              <span aria-hidden="true" className="text-[#252F3D] hidden sm:inline">
                /
              </span>
              <span className="text-[#F4F3EF] font-medium whitespace-nowrap">
                {NAV_LABELS[section]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              aria-label="Toggle notifications"
              className="relative p-2 border border-[#252F3D] bg-[#030509] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {liveNotifications.length > 0 && (
                <span className="absolute -top-1 -right-1 px-1 min-w-[16px] h-4 text-[10px] font-mono-tabular font-semibold bg-rose-600 text-white flex items-center justify-center">
                  {liveNotifications.length}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 top-12 w-80 max-w-[90vw] border border-[#252F3D] bg-[#080F1D] shadow-2xl z-40">
                <div className="px-4 py-2.5 border-b border-[#252F3D] flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#C8A96B]">
                    Live Alerts ({liveNotifications.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {liveNotifications.length === 0 ? (
                  <p className="p-4 text-xs text-[#929CAB]">
                    No active SLA breaches, escalations, or critical risk alerts.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#252F3D]">
                    {liveNotifications.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => openInvoiceInQueue(a.invoiceId)}
                        className="w-full text-left px-4 py-3 hover:bg-[#101827] cursor-pointer"
                      >
                        <p
                          className={`text-xs font-medium ${
                            a.tone === "critical" ? "text-rose-400" : "text-amber-300"
                          }`}
                        >
                          {a.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#929CAB] truncate">
                          {a.detail}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setSection("ingest")}
              className="px-4 py-2 text-xs font-semibold cd-btn-metallic whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ingest Document
            </button>
          </div>
        </header>

        {/* Inline Toast Banner */}
        {notice && (
          <div
            role="status"
            className={`px-6 py-2.5 text-xs flex items-center justify-between gap-4 border-b ${
              notice.tone === "error"
                ? "bg-rose-950/50 border-rose-500/40 text-rose-200"
                : "bg-[#101827] border-[#C8A96B]/40 text-[#F4F3EF]"
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="text-[#929CAB] hover:text-[#F4F3EF] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 bg-[#080F1D] border border-[#252F3D]" />
              <div className="h-[520px] bg-[#080F1D] border border-[#252F3D]" />
            </div>
          ) : loadError ? (
            <div className="border border-rose-500/40 bg-rose-950/20 p-6 text-sm text-rose-200">
              {loadError}
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => void refresh()}
                  className="px-4 py-2 text-xs font-medium bg-[#101827] text-[#F4F3EF] border border-[#252F3D] cursor-pointer"
                >
                  Retry
                </button>
              </div>
            </div>
          ) : workspace ? (
            <>
              {section === "executive" && (
                <ExecutiveDashboardView
                  items={workspace.items}
                  onOpenInvoice={openInvoiceInQueue}
                  onNavigate={(target) => setSection(target)}
                />
              )}
              {section === "queue" && (
                <ExceptionQueueView
                  items={workspace.items}
                  summary={workspace.summary}
                  pos={workspace.pos}
                  receipts={workspace.receipts}
                  contracts={workspace.contracts}
                  tolerances={workspace.tolerances}
                  aiConfigured={workspace.ai_configured}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  onRefresh={refresh}
                  onNotify={notify}
                  onNavigateIngest={() => setSection("ingest")}
                />
              )}
              {section === "approvals" && (
                <ApprovalsView
                  items={workspace.items}
                  approvalPolicy={workspace.approval_policy}
                  onOpenInvoice={openInvoiceInQueue}
                  onRefresh={refresh}
                  onNotify={notify}
                />
              )}
              {section === "ingest" && (
                <IngestView
                  pos={workspace.pos}
                  contracts={workspace.contracts}
                  aiConfigured={workspace.ai_configured}
                  onIngested={handleIngested}
                  onOpenItem={openInvoiceInQueue}
                  onNotify={notify}
                />
              )}
              {section === "risks" && (
                <RiskView
                  items={workspace.items}
                  onOpenInvoice={openInvoiceInQueue}
                />
              )}
              {section === "vendors" && (
                <VendorsView
                  vendors={workspace.vendors}
                  duplicates={workspace.duplicate_vendors}
                  items={workspace.items}
                  onOpenInvoice={openInvoiceInQueue}
                  onRefresh={refresh}
                  onNotify={notify}
                />
              )}
              {section === "records" && (
                <RecordsView
                  pos={workspace.pos}
                  receipts={workspace.receipts}
                  contracts={workspace.contracts}
                  onRefresh={refresh}
                  onNotify={notify}
                />
              )}
              {section === "copilot" && (
                <CopilotView
                  aiConfigured={workspace.ai_configured}
                  onOpenInvoice={openInvoiceInQueue}
                />
              )}
              {section === "audit" && (
                <AuditHealthView onOpenInvoice={openInvoiceInQueue} />
              )}
              {section === "integrations" && (
                <IntegrationsView onNotify={notify} />
              )}
              {section === "access" && <AccessControlView />}
              {section === "brand" && (
                <BrandView
                  onNavigateDashboard={() => setSection("executive")}
                  onNotify={notify}
                />
              )}
              {section === "tolerances" && (
                <TolerancesView
                  tolerances={workspace.tolerances}
                  approvalPolicy={workspace.approval_policy}
                  onUpdated={refresh}
                  onNotify={notify}
                />
              )}
            </>
          ) : null}
        </main>

        {/* Monumental Quiet Dynasty Footer */}
        <footer className="mt-10 border-t border-[#252F3D] px-4 sm:px-6 py-8 bg-[#030509]/70">
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setSection("brand")}
              className="inline-flex items-center gap-3 cursor-pointer group"
            >
              <CloudDynastyEmblem size={24} />
              <span className="font-display text-lg tracking-[0.16em] text-[#D9E0E8] group-hover:text-[#F4F3EF] transition-colors">
                CLOUD DYNASTY
              </span>
            </button>
            <p className="text-[11px] font-mono text-[#929CAB] text-center sm:text-right">
              Beyond Boundaries, Beyond Time · Built on Vision, United by Purpose, Defined by Infinity
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
