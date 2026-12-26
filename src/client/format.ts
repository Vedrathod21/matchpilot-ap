import type { ExceptionSeverity, MatchStatus, WorkflowState } from "./types";

export function formatMoney(amount: number, currency = "USD"): string {
  const formatted = amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${currency} ${formatted}`;
}

export function formatCompactUsd(amount: number): string {
  return amount.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatShortTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function matchStatusLabel(status: MatchStatus): string {
  switch (status) {
    case "perfect_match":
      return "Perfect Match";
    case "partial_match":
      return "Partial Match";
    case "mismatch":
      return "Mismatch";
    case "duplicate_suspect":
      return "Duplicate Suspect";
    case "exception":
      return "Exception";
    case "missing_document":
      return "Missing Document";
    case "pending_review":
      return "Pending Review";
    default:
      return status;
  }
}

export function matchStatusTextColor(status: MatchStatus): string {
  switch (status) {
    case "perfect_match":
      return "text-emerald-400";
    case "duplicate_suspect":
    case "exception":
      return "text-rose-400";
    case "mismatch":
    case "partial_match":
    case "missing_document":
      return "text-amber-400";
    default:
      return "text-sky-400";
  }
}

export function severityTextColor(severity: ExceptionSeverity | string): string {
  switch (severity) {
    case "critical":
      return "text-rose-400";
    case "high":
      return "text-orange-400";
    case "medium":
      return "text-amber-300";
    case "low":
      return "text-sky-300";
    default:
      return "text-[#929CAB]";
  }
}

export function severityLabel(severity: ExceptionSeverity | string): string {
  return severity.charAt(0).toUpperCase() + severity.slice(1);
}

export function workflowLabel(state: WorkflowState): string {
  switch (state) {
    case "needs_review":
      return "Needs Review";
    case "approved":
      return "Approved";
    case "on_hold":
      return "On Hold";
    case "rejected":
      return "Rejected";
    case "escalated":
      return "Escalated";
    default:
      return state;
  }
}

export function workflowTextColor(state: WorkflowState): string {
  switch (state) {
    case "approved":
      return "text-emerald-400";
    case "rejected":
      return "text-rose-400";
    case "escalated":
      return "text-orange-400";
    case "on_hold":
      return "text-amber-300";
    default:
      return "text-[#C8A96B]";
  }
}

export function riskLevelTextColor(level: string): string {
  switch (level) {
    case "critical":
      return "text-rose-400";
    case "elevated":
      return "text-orange-400";
    case "moderate":
      return "text-amber-300";
    default:
      return "text-emerald-400";
  }
}

export function riskLevelLabel(level: string): string {
  switch (level) {
    case "critical":
      return "Critical Risk";
    case "elevated":
      return "Elevated Risk";
    case "moderate":
      return "Moderate Risk";
    default:
      return "Low Risk";
  }
}

export function slaTextColor(status: string): string {
  switch (status) {
    case "breached":
      return "text-rose-400";
    case "at_risk":
      return "text-amber-300";
    case "closed":
      return "text-[#929CAB]";
    default:
      return "text-emerald-400";
  }
}

export function slaLabel(status: string, hoursRemaining?: number): string {
  if (status === "closed") return "Closed";
  if (status === "breached") return "SLA Breached";
  if (status === "at_risk") {
    return typeof hoursRemaining === "number"
      ? `At Risk (${hoursRemaining}h left)`
      : "SLA At Risk";
  }
  return typeof hoursRemaining === "number"
    ? `On Track (${hoursRemaining}h left)`
    : "On Track";
}

export function vendorStatusColor(status: string): string {
  switch (status) {
    case "verified":
      return "text-emerald-400";
    case "flagged":
      return "text-rose-400";
    default:
      return "text-amber-300";
  }
}

