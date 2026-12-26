import { useState } from "react";
import { AlertCircle, ArrowRight, Send } from "lucide-react";
import { askCopilot } from "../api";
import { formatShortTimestamp } from "../format";
import type { CopilotCitation } from "../types";

interface CopilotViewProps {
  aiConfigured: boolean;
  onOpenInvoice: (id: string) => void;
}

interface Message {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  citations?: CopilotCitation[];
  mode?: "gemini_ai" | "deterministic_query";
  timestamp: string;
}

const STARTER_PROMPTS = [
  "Generate a finance operations summary.",
  "Show invoices pending approval.",
  "Find duplicate invoice suspects.",
  "Which vendors have the highest exception rate?",
  "Find overdue invoices.",
  "Show invoices with unusual price variations.",
  "Explain the reason behind any payment hold.",
  "Compare current and previous month invoice processing.",
];

export default function CopilotView({
  aiConfigured,
  onOpenInvoice,
}: CopilotViewProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    const now = new Date().toISOString();
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: "user", text: trimmed, timestamp: now },
    ]);
    setQuestion("");
    setBusy(true);

    try {
      const res = await askCopilot(trimmed);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: res.answer,
          citations: res.cited_invoices,
          mode: res.mode,
          timestamp: res.timestamp,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "error",
          text:
            err instanceof Error
              ? err.message
              : "Copilot could not answer right now.",
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-3xl text-[#F4F3EF]">
          AI Finance Copilot
        </h2>
        <p className="mt-1 text-sm text-[#929CAB]">
          Ask grounded questions over your live AP queue, vendor scorecards, matching exceptions, and risk signals. Answers are read-only, cite actual invoice records, and never approve or execute payments.
        </p>
      </div>

      {!aiConfigured && (
        <div className="border border-[#C8A96B]/40 bg-[#080F1D] px-5 py-4 flex items-start gap-3 text-xs text-[#D9E0E8]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#C8A96B]" />
          <div className="space-y-1">
            <p className="font-semibold text-[#C8A96B]">Deterministic Safe Query Mode Active</p>
            <p className="text-[#AAB7C8]">
              Queries run directly against live authorized AP records using a validated, read-only query layer (zero invented values). Add <span className="font-mono text-[#F4F3EF]">GEMINI_API_KEY</span> to server secrets to enable conversational Gemini synthesis.
            </p>
          </div>
        </div>
      )}

      {/* Starter Prompts */}
      <div className="flex flex-wrap gap-2">
        {STARTER_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={busy}
            onClick={() => void submitQuestion(prompt)}
            className="px-3 py-1.5 text-xs border border-[#252F3D] bg-[#080F1D] text-[#D9E0E8] hover:border-[#C8A96B] hover:text-[#C8A96B] transition-colors cursor-pointer disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Conversation Feed */}
      <div className="border border-[#252F3D] bg-[#080F1D] min-h-[340px] max-h-[520px] overflow-y-auto divide-y divide-[#252F3D]">
        {messages.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <p className="text-sm text-[#D9E0E8]">
              Select a starter prompt above or ask a question about your AP data.
            </p>
            <p className="text-xs text-[#929CAB]">
              All queries run against a sanitized, read-only JSON snapshot (masked bank accounts only, no unrestricted database queries).
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`px-5 py-4 space-y-2 ${
                msg.role === "user"
                  ? "bg-[#0B1322]"
                  : msg.role === "error"
                    ? "bg-rose-950/20"
                    : "bg-[#080F1D]"
              }`}
            >
              <div className="flex items-baseline justify-between gap-3 text-[11px]">
                <span
                  className={
                    msg.role === "user"
                      ? "font-semibold text-[#C8A96B]"
                      : msg.role === "error"
                        ? "font-semibold text-rose-400"
                        : "font-semibold text-[#D9E0E8]"
                  }
                >
                  {msg.role === "user"
                    ? "Finance Team"
                    : msg.role === "error"
                      ? "Configuration / Service Notice"
                      : msg.mode === "gemini_ai"
                        ? "MATCHPILOT Copilot · Gemini AI"
                        : "MATCHPILOT Copilot · Safe Query Layer"}
                </span>
                <span className="font-mono-tabular text-[#929CAB]">
                  {formatShortTimestamp(msg.timestamp)}
                </span>
              </div>

              <div className="text-sm text-[#F4F3EF] whitespace-pre-wrap leading-relaxed">
                {msg.text}
              </div>

              {msg.citations && msg.citations.length > 0 && (
                <div className="pt-2 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-[#929CAB]">Cited records:</span>
                  {msg.citations.map((cite) => (
                    <button
                      key={cite.id}
                      type="button"
                      onClick={() => onOpenInvoice(cite.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono border border-[#252F3D] text-[#C8A96B] hover:border-[#C8A96B] transition-colors cursor-pointer"
                    >
                      {cite.invoice_number}
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {busy && (
          <div className="px-5 py-4 text-xs text-[#929CAB]">
            Analyzing authorized AP snapshot...
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex items-center gap-3"
      >
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about exceptions, duplicates, vendors, or monthly spend..."
          className="flex-1 bg-[#080F1D] border border-[#252F3D] px-4 py-3 text-sm text-[#F4F3EF] placeholder:text-[#929CAB] focus:outline-none focus:border-[#C8A96B]"
        />
        <button
          type="submit"
          disabled={busy || !question.trim()}
          className="inline-flex items-center gap-2 px-5 py-3 text-xs font-semibold bg-[#C8A96B] text-[#030509] hover:bg-[#D4B87E] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          Ask
        </button>
      </form>
    </div>
  );
}
