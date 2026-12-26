"""
Exception Intelligence Layer — prioritization, grouping, and action recommendations.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Optional

from .models import (
    MatchException,
    ThreeWayMatchResult,
    ExceptionSeverity,
    ExceptionCategory,
)


SEVERITY_ORDER = {
    ExceptionSeverity.CRITICAL: 0,
    ExceptionSeverity.HIGH: 1,
    ExceptionSeverity.MEDIUM: 2,
    ExceptionSeverity.LOW: 3,
    ExceptionSeverity.INFO: 4,
}


class ExceptionEngine:
    """
    Post-match exception intelligence:
    - Prioritize
    - Group related exceptions
    - Generate actionable next-step playbooks
    """

    def prioritize(self, result: ThreeWayMatchResult) -> list[MatchException]:
        return sorted(
            result.exceptions,
            key=lambda e: (SEVERITY_ORDER.get(e.severity, 99), e.category.value),
        )

    def group_by_category(self, exceptions: list[MatchException]) -> dict[str, list[MatchException]]:
        groups: dict[str, list[MatchException]] = defaultdict(list)
        for e in exceptions:
            groups[e.category.value].append(e)
        return dict(groups)

    def build_action_plan(self, result: ThreeWayMatchResult) -> list[dict]:
        """
        Returns ordered list of recommended actions for the AP clerk / approver.
        """
        plan: list[dict] = []
        ordered = self.prioritize(result)

        for exc in ordered:
            plan.append(
                {
                    "priority": SEVERITY_ORDER.get(exc.severity, 99),
                    "severity": exc.severity.value,
                    "title": exc.title,
                    "action": exc.recommended_action,
                    "auto_resolvable": exc.auto_resolvable,
                    "evidence": exc.evidence,
                    "category": exc.category.value,
                }
            )

        if not plan:
            plan.append(
                {
                    "priority": 0,
                    "severity": "info",
                    "title": "Ready for approval",
                    "action": "No material exceptions. Proceed to payment approval workflow.",
                    "auto_resolvable": True,
                    "evidence": [],
                    "category": "clean_match",
                }
            )
        return plan

    def explain_for_human(self, result: ThreeWayMatchResult) -> str:
        """
        Single narrative explanation suitable for UI or email to AP team.
        """
        lines = [
            "═══ MATCHPILOT AP — Exception Briefing ═══",
            "",
            result.explanation_summary,
            "",
            f"Overall Match Score: {result.overall_score}/100",
            f"Status: {result.status.value.replace('_', ' ').upper()}",
            f"Human Review Required: {'YES' if result.requires_human_review else 'NO'}",
            "",
        ]

        if result.exceptions:
            lines.append("EXCEPTIONS (ordered by severity):")
            lines.append("-" * 40)
            for i, e in enumerate(self.prioritize(result), 1):
                lines.append(f"{i}. [{e.severity.value.upper()}] {e.title}")
                lines.append(f"   Why: {e.explanation}")
                if e.evidence:
                    lines.append(f"   Evidence: {' | '.join(e.evidence)}")
                lines.append(f"   Next: {e.recommended_action}")
                lines.append("")
        else:
            lines.append("No exceptions raised. Document is clear for standard processing.")

        lines.append("Audit trail:")
        for a in result.audit_trail:
            lines.append(f"  • {a}")

        return "\n".join(lines)