import type { QueueItem } from "./models.js";
import type { VendorScorecard } from "./vendorEngine.js";

export interface SafeCopilotResult {
  answer: string;
  citedIds: string[];
  intent:
    | "invoice_lookup"
    | "pending_approval"
    | "duplicates"
    | "vendor_exceptions"
    | "price_variance"
    | "overdue"
    | "payment_holds"
    | "month_compare"
    | "ops_summary";
}

function fmtUsd(amount: number, currency = "USD"): string {
  return `${currency} ${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function inferDueDate(item: QueueItem): string {
  if (item.invoice.due_date) return item.invoice.due_date;
  const invMs = Date.parse(item.invoice.invoice_date);
  if (!Number.isFinite(invMs)) return item.invoice.invoice_date;
  const terms = (item.invoice.payment_terms ?? "Net 30").match(/\d+/);
  const days = terms ? Number.parseInt(terms[0], 10) : 30;
  const due = new Date(invMs + days * 24 * 60 * 60 * 1000);
  return due.toISOString().slice(0, 10);
}

/**
 * Deterministic, read-only natural-language query engine over authorized AP data.
 * Never executes arbitrary queries, never invents financial figures, and always cites records.
 */
export function runSafeCopilotQuery(params: {
  question: string;
  queue: QueueItem[];
  vendors: VendorScorecard[];
  todayIso?: string;
}): SafeCopilotResult {
  const { question, queue, vendors } = params;
  const today = params.todayIso ?? new Date().toISOString().slice(0, 10);
  const q = question.trim().toLowerCase();

  // 1. Direct invoice number lookup ("Why did INV-2024-881 fail matching?")
  const mentioned = queue.find((item) =>
    q.includes(item.invoice.invoice_number.toLowerCase())
  );
  if (mentioned) {
    const excs = mentioned.match_result.exceptions;
    const lines = [
      `Invoice ${mentioned.invoice.invoice_number} (${mentioned.invoice.vendor_name}) — ${fmtUsd(
        mentioned.invoice.total,
        mentioned.invoice.currency
      )}`,
      `Status: ${mentioned.match_result.status.replace(/_/g, " ")} · Score: ${mentioned.match_result.overall_score.toFixed(1)}/100 · Workflow: ${mentioned.workflow_state.replace(/_/g, " ")}`,
      `PO: ${mentioned.invoice.po_number ?? "Missing"} · Receipt: ${mentioned.match_result.receipt_number ?? "Missing"} · Risk: ${mentioned.risk_assessment?.score ?? 0}/100`,
    ];
    if (excs.length === 0) {
      lines.push("No matching exceptions raised; invoice is clear for standard approval.");
    } else {
      lines.push("", "Exceptions raised:");
      for (const e of excs) {
        lines.push(`- [${e.severity.toUpperCase()}] ${e.title}: ${e.explanation}`);
      }
    }
    return { answer: lines.join("\n"), citedIds: [mentioned.id], intent: "invoice_lookup" };
  }

  // 2. Duplicate invoice suspects
  if (/duplicate|double/.test(q)) {
    const dups = queue.filter(
      (i) =>
        i.match_result.status === "duplicate_suspect" ||
        i.match_result.exceptions.some((e) => e.category === "duplicate_invoice") ||
        i.risk_assessment?.signals.some(
          (s) => s.code === "DUP_EXACT" || s.code === "NEAR_DUPLICATE"
        )
    );
    if (dups.length === 0) {
      return {
        answer: "No exact or near-duplicate invoice suspects are currently flagged in the queue.",
        citedIds: [],
        intent: "duplicates",
      };
    }
    const lines = [`Found ${dups.length} duplicate or near-duplicate suspect invoice(s):`];
    for (const d of dups) {
      const reason =
        d.risk_assessment?.signals.find(
          (s) => s.code === "DUP_EXACT" || s.code === "NEAR_DUPLICATE"
        )?.title ?? "Duplicate rule match";
      lines.push(
        `- ${d.invoice.invoice_number} (${d.invoice.vendor_name}, ${fmtUsd(d.invoice.total, d.invoice.currency)}): ${reason} — workflow: ${d.workflow_state.replace(/_/g, " ")}`
      );
    }
    return { answer: lines.join("\n"), citedIds: dups.map((d) => d.id), intent: "duplicates" };
  }

  // 3. Payment holds
  if (/hold|blocked|payment release/.test(q)) {
    const held = queue.filter(
      (i) => i.workflow_state === "on_hold" || i.payment_release_status === "held"
    );
    if (held.length === 0) {
      return {
        answer: "No invoices are currently placed on payment hold.",
        citedIds: [],
        intent: "payment_holds",
      };
    }
    const lines = [`${held.length} invoice(s) currently on payment hold:`];
    for (const h of held) {
      const topExc = h.match_result.exceptions[0]?.title ?? "Manual compliance hold";
      const lastEvent = h.resolution_history[0]?.note ?? "";
      lines.push(
        `- ${h.invoice.invoice_number} (${h.invoice.vendor_name}, ${fmtUsd(h.invoice.total, h.invoice.currency)}): ${topExc}${lastEvent ? ` — "${lastEvent}"` : ""}`
      );
    }
    return { answer: lines.join("\n"), citedIds: held.map((h) => h.id), intent: "payment_holds" };
  }

  // 4. Overdue invoices
  if (/overdue|past due|late/.test(q)) {
    const overdue = queue.filter(
      (i) => i.workflow_state !== "approved" && i.workflow_state !== "rejected" && inferDueDate(i) < today
    );
    if (overdue.length === 0) {
      return {
        answer: `No unpaid invoices are past their due date as of ${today}.`,
        citedIds: [],
        intent: "overdue",
      };
    }
    const totalVal = overdue.reduce((s, i) => s + i.invoice.total, 0);
    const lines = [
      `${overdue.length} overdue unpaid invoice(s) totaling ${fmtUsd(totalVal)} (as of ${today}):`,
    ];
    for (const o of overdue.slice(0, 8)) {
      lines.push(
        `- ${o.invoice.invoice_number} (${o.invoice.vendor_name}): ${fmtUsd(o.invoice.total, o.invoice.currency)}, due ${inferDueDate(o)}, status ${o.workflow_state.replace(/_/g, " ")}`
      );
    }
    return { answer: lines.join("\n"), citedIds: overdue.map((o) => o.id), intent: "overdue" };
  }

  // 5. Vendors with highest exception rate
  if (/vendor/.test(q) && /exception|rate|worst|highest|risk/.test(q)) {
    const ranked = [...vendors]
      .filter((v) => v.invoice_count > 0)
      .sort((a, b) => b.exception_rate - a.exception_rate || b.exception_count - a.exception_count);
    if (ranked.length === 0) {
      return {
        answer: "No vendor invoice activity is recorded yet to rank exception rates.",
        citedIds: [],
        intent: "vendor_exceptions",
      };
    }
    const lines = ["Vendors ranked by exception rate:"];
    for (const v of ranked.slice(0, 6)) {
      lines.push(
        `- ${v.name}: ${v.exception_rate.toFixed(1)}% (${v.exception_count}/${v.invoice_count} invoices, avg match ${v.avg_match_score.toFixed(1)}/100, status: ${v.verification_status})`
      );
    }
    return { answer: lines.join("\n"), citedIds: [], intent: "vendor_exceptions" };
  }

  // 6. Unusual price / amount variations
  if (/price|variance|unusual|spike|mismatch|amount/.test(q)) {
    const varied = queue.filter(
      (i) =>
        i.match_result.exceptions.some(
          (e) =>
            e.category === "amount_mismatch" ||
            e.category === "price_mismatch" ||
            e.category === "tax_mismatch"
        ) || i.risk_assessment?.signals.some((s) => s.code === "AMOUNT_SPIKE")
    );
    if (varied.length === 0) {
      return {
        answer: "No price, amount, or tax variance exceptions are currently open.",
        citedIds: [],
        intent: "price_variance",
      };
    }
    const lines = [`Found ${varied.length} invoice(s) with price, amount, or spend variances:`];
    for (const v of varied) {
      const exc = v.match_result.exceptions.find(
        (e) => e.category === "amount_mismatch" || e.category === "price_mismatch" || e.category === "tax_mismatch"
      );
      lines.push(
        `- ${v.invoice.invoice_number} (${v.invoice.vendor_name}, ${fmtUsd(v.invoice.total, v.invoice.currency)}): ${exc?.title ?? "Spend spike anomaly"}`
      );
    }
    return { answer: lines.join("\n"), citedIds: varied.map((v) => v.id), intent: "price_variance" };
  }

  // 7. Pending approval
  if (/pending|approval|approve|tier|awaiting/.test(q)) {
    const pending = queue.filter(
      (i) => i.workflow_state === "needs_review" || i.workflow_state === "escalated"
    );
    if (pending.length === 0) {
      return {
        answer: "There are no invoices currently awaiting review or approval.",
        citedIds: [],
        intent: "pending_approval",
      };
    }
    const lines = [`${pending.length} invoice(s) pending review/approval:`];
    for (const p of pending) {
      const tier = p.sla?.approval_tier ?? "AP Clerk";
      const ready = p.match_result.status === "perfect_match" ? "clean match" : `${p.match_result.exceptions.length} issue(s)`;
      lines.push(
        `- ${p.invoice.invoice_number} (${p.invoice.vendor_name}, ${fmtUsd(p.invoice.total, p.invoice.currency)}) — tier: ${tier}, ${ready}, risk ${p.risk_assessment?.score ?? 0}/100`
      );
    }
    return { answer: lines.join("\n"), citedIds: pending.map((p) => p.id), intent: "pending_approval" };
  }

  // 8. Compare current vs previous month
  if (/compare|previous month|last month|month over month|mom/.test(q)) {
    const buckets = new Map<string, { value: number; count: number; exceptions: number }>();
    for (const item of queue) {
      const m = (item.invoice.invoice_date || "").slice(0, 7);
      if (!m) continue;
      const cur = buckets.get(m) ?? { value: 0, count: 0, exceptions: 0 };
      cur.value += item.invoice.total;
      cur.count += 1;
      if (item.match_result.exceptions.length > 0) cur.exceptions += 1;
      buckets.set(m, cur);
    }
    const months = Array.from(buckets.keys()).sort();
    if (months.length < 2) {
      return {
        answer: `Only ${months.length} month(s) of invoice history available (${months.join(", ") || "none"}); at least 2 months are needed for comparison.`,
        citedIds: [],
        intent: "month_compare",
      };
    }
    const prevM = months[months.length - 2];
    const currM = months[months.length - 1];
    const prev = buckets.get(prevM)!;
    const curr = buckets.get(currM)!;
    const delta = curr.value - prev.value;
    const pct = prev.value > 0 ? ((delta / prev.value) * 100).toFixed(1) : "n/a";
    return {
      answer: [
        `Month-over-month AP comparison (${prevM} vs ${currM}):`,
        `- ${prevM}: ${prev.count} invoice(s), ${fmtUsd(prev.value)}, ${prev.exceptions} with exceptions`,
        `- ${currM}: ${curr.count} invoice(s), ${fmtUsd(curr.value)}, ${curr.exceptions} with exceptions`,
        `- Spend delta: ${delta >= 0 ? "+" : ""}${fmtUsd(delta)} (${pct}%)`,
      ].join("\n"),
      citedIds: [],
      intent: "month_compare",
    };
  }

  // 9. Default: Finance operations summary
  const totalValue = queue.reduce((s, i) => s + i.invoice.total, 0);
  const open = queue.filter((i) => i.workflow_state === "needs_review" || i.workflow_state === "escalated");
  const excItems = open.filter((i) => i.match_result.exceptions.length > 0);
  const valueAtRisk = excItems.reduce((s, i) => s + i.invoice.total, 0);
  const clean = queue.filter((i) => i.match_result.status === "perfect_match").length;
  const highRisk = queue.filter((i) => (i.risk_assessment?.score ?? 0) >= 50);

  return {
    answer: [
      "AP Operations Summary (deterministic read-only snapshot):",
      `- Total invoices: ${queue.length} (${fmtUsd(totalValue)})`,
      `- Clean 3-way/4-way matches: ${clean} (${queue.length > 0 ? ((clean / queue.length) * 100).toFixed(1) : "0.0"}%)`,
      `- Open exception invoices: ${excItems.length} (${fmtUsd(valueAtRisk)} at risk)`,
      `- High-risk alerts (score ≥ 50): ${highRisk.length}`,
      `- Active vendors tracked: ${vendors.length}`,
      "",
      "Tip: Ask about overdue invoices, duplicate suspects, payment holds, price variances, vendor exception rates, month comparison, or a specific invoice number.",
    ].join("\n"),
    citedIds: highRisk.map((h) => h.id),
    intent: "ops_summary",
  };
}
