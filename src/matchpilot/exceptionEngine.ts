import {
  ExceptionSeverity,
  type ActionPlanStep,
  type MatchException,
  type ThreeWayMatchResult,
} from "./models.js";

export const SEVERITY_ORDER: Record<ExceptionSeverity, number> = {
  [ExceptionSeverity.CRITICAL]: 0,
  [ExceptionSeverity.HIGH]: 1,
  [ExceptionSeverity.MEDIUM]: 2,
  [ExceptionSeverity.LOW]: 3,
  [ExceptionSeverity.INFO]: 4,
};

/**
 * Exception Intelligence Layer — prioritization, grouping, and action recommendations.
 */
export class ExceptionEngine {
  public prioritize(result: ThreeWayMatchResult): MatchException[] {
    return [...result.exceptions].sort((a, b) => {
      const orderDiff = (SEVERITY_ORDER[a.severity] ?? 99) - (SEVERITY_ORDER[b.severity] ?? 99);
      if (orderDiff !== 0) return orderDiff;
      return a.category.localeCompare(b.category);
    });
  }

  public groupByCategory(exceptions: MatchException[]): Record<string, MatchException[]> {
    const groups: Record<string, MatchException[]> = {};
    for (const exc of exceptions) {
      const key = exc.category;
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(exc);
    }
    return groups;
  }

  public buildActionPlan(result: ThreeWayMatchResult): ActionPlanStep[] {
    const plan: ActionPlanStep[] = [];
    const ordered = this.prioritize(result);

    for (const exc of ordered) {
      plan.push({
        priority: SEVERITY_ORDER[exc.severity] ?? 99,
        severity: exc.severity,
        title: exc.title,
        action: exc.recommended_action,
        auto_resolvable: exc.auto_resolvable,
        evidence: exc.evidence,
        category: exc.category,
      });
    }

    if (plan.length === 0) {
      plan.push({
        priority: 0,
        severity: "info",
        title: "Ready for approval",
        action: "No material exceptions. Proceed to payment approval workflow.",
        auto_resolvable: true,
        evidence: [],
        category: "clean_match",
      });
    }

    return plan;
  }

  public explainForHuman(result: ThreeWayMatchResult): string {
    const lines: string[] = [
      "═══ MATCHPILOT AP — Exception Briefing ═══",
      "",
      result.explanation_summary,
      "",
      `Overall Match Score: ${result.overall_score.toFixed(1)}/100`,
      `Status: ${result.status.replace(/_/g, " ").toUpperCase()}`,
      `Human Review Required: ${result.requires_human_review ? "YES" : "NO"}`,
      "",
    ];

    if (result.exceptions.length > 0) {
      lines.push("EXCEPTIONS (ordered by severity):");
      lines.push("-".repeat(40));
      const ordered = this.prioritize(result);
      ordered.forEach((exc, idx) => {
        lines.push(`${idx + 1}. [${exc.severity.toUpperCase()}] ${exc.title}`);
        lines.push(`   Why: ${exc.explanation}`);
        if (exc.evidence.length > 0) {
          lines.push(`   Evidence: ${exc.evidence.join(" | ")}`);
        }
        lines.push(`   Next: ${exc.recommended_action}`);
        lines.push("");
      });
    } else {
      lines.push("No exceptions raised. Document is clear for standard processing.");
    }

    lines.push("Audit trail:");
    for (const entry of result.audit_trail) {
      lines.push(`  • ${entry}`);
    }

    return lines.join("\n");
  }

  public diagnoseRootCause(exc: MatchException): string {
    if (exc.root_cause) return exc.root_cause;
    switch (exc.category) {
      case "duplicate_invoice":
        return "duplicate_submission";
      case "vendor_mismatch":
        return exc.severity === ExceptionSeverity.CRITICAL ? "identity_risk" : "vendor_formatting";
      case "ocr_low_confidence":
        return "scan_ocr_error";
      case "missing_po":
        return "po_missing_or_maverick";
      case "missing_receipt":
      case "quantity_mismatch":
        return "unreceived_goods";
      case "amount_mismatch":
      case "price_mismatch":
        return "vendor_price_variance";
      case "tax_mismatch":
      case "currency_mismatch":
        return "tax_or_fx_variance";
      case "date_anomaly":
        return "contract_or_date_breach";
      default:
        return "policy_check";
    }
  }

  public analyzeExceptions(
    items: Array<{
      id: string;
      invoice: { invoice_number: string; vendor_name: string; total: number; currency: string };
      workflow_state: string;
      assigned_owner: string;
      sla?: { status: string } | null;
      match_result: ThreeWayMatchResult;
    }>
  ) {
    const open = items.filter((i) => i.match_result.exceptions.length > 0);
    const byCategory = new Map<string, number>();
    const byRootCause = new Map<string, number>();
    const byOwner = new Map<string, { owner: string; count: number; critical: number }>();
    const byVendor = new Map<
      string,
      { vendor: string; invoice_count: number; exception_count: number; invoices: string[] }
    >();

    let slaBreached = 0;
    let slaAtRisk = 0;

    for (const item of open) {
      if (item.sla?.status === "breached") slaBreached += 1;
      if (item.sla?.status === "at_risk") slaAtRisk += 1;

      const ownerEntry = byOwner.get(item.assigned_owner) ?? {
        owner: item.assigned_owner,
        count: 0,
        critical: 0,
      };
      ownerEntry.count += 1;
      if (item.match_result.exceptions.some((e) => e.severity === ExceptionSeverity.CRITICAL)) {
        ownerEntry.critical += 1;
      }
      byOwner.set(item.assigned_owner, ownerEntry);

      const vEntry = byVendor.get(item.invoice.vendor_name) ?? {
        vendor: item.invoice.vendor_name,
        invoice_count: 0,
        exception_count: 0,
        invoices: [],
      };
      vEntry.invoice_count += 1;
      vEntry.exception_count += item.match_result.exceptions.length;
      vEntry.invoices.push(item.invoice.invoice_number);
      byVendor.set(item.invoice.vendor_name, vEntry);

      for (const exc of item.match_result.exceptions) {
        byCategory.set(exc.category, (byCategory.get(exc.category) ?? 0) + 1);
        const rc = this.diagnoseRootCause(exc);
        byRootCause.set(rc, (byRootCause.get(rc) ?? 0) + 1);
      }
    }

    const recurringVendors = Array.from(byVendor.values())
      .filter((v) => v.invoice_count >= 2 || v.exception_count >= 2)
      .sort((a, b) => b.exception_count - a.exception_count);

    return {
      open_exception_invoices: open.length,
      total_exceptions: open.reduce((s, i) => s + i.match_result.exceptions.length, 0),
      sla_breached: slaBreached,
      sla_at_risk: slaAtRisk,
      by_category: Array.from(byCategory.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      by_root_cause: Array.from(byRootCause.entries())
        .map(([root_cause, count]) => ({ root_cause, count }))
        .sort((a, b) => b.count - a.count),
      by_owner: Array.from(byOwner.values()).sort((a, b) => b.count - a.count),
      recurring_vendors: recurringVendors,
    };
  }
}
