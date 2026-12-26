export type AiDecisionKind =
  | "copilot_query"
  | "resolution_draft"
  | "ocr_extraction";

export type AiExecutionMode =
  | "deterministic_query"
  | "gemini_ai"
  | "deterministic_ocr";

export interface AiDecisionLogEntry {
  id: string;
  timestamp: string;
  kind: AiDecisionKind;
  mode: AiExecutionMode;
  prompt_version: string;
  duration_ms: number;
  subject: string;
  cited_count: number;
  requires_human_verification: boolean;
  summary: string;
}

export const PROMPT_VERSIONS: Record<AiDecisionKind, string> = {
  copilot_query: "copilot-safe-nlq-v2.3",
  resolution_draft: "resolution-draft-v2.1",
  ocr_extraction: "ocr-extract-v2.1",
};

const MAX_DECISION_LOG = 150;

export function appendAiDecision(
  log: AiDecisionLogEntry[],
  entry: AiDecisionLogEntry
): AiDecisionLogEntry[] {
  const sanitized: AiDecisionLogEntry = {
    ...entry,
    subject: entry.subject.slice(0, 120),
    summary: entry.summary.slice(0, 260),
    duration_ms: Math.max(0, Math.round(entry.duration_ms)),
    cited_count: Math.max(0, Math.floor(entry.cited_count)),
  };
  return [sanitized, ...log].slice(0, MAX_DECISION_LOG);
}
