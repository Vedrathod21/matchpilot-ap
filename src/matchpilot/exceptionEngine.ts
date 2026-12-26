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
}
