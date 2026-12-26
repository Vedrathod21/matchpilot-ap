import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MatchPilotAP,
  createGoodsReceipt,
  createInvoice,
  createLineItem,
  createPurchaseOrder,
  type ActionPlanStep,
  type ProcessingResult,
} from "./src/matchpilot/index.js";

export interface DemoScenario {
  name: string;
  result: ProcessingResult;
  explanation: string;
  action_plan: ActionPlanStep[];
}

export interface DemoSummaryRow {
  scenario: string;
  status: string;
  score: number;
  exceptions: number;
  review_required: boolean;
}

const STATUS_COLORS: Record<string, string> = {
  perfect_match: "#2ecc71",
  partial_match: "#f39c12",
  mismatch: "#e67e22",
  exception: "#e74c3c",
  duplicate_suspect: "#c0392b",
  pending_review: "#3498db",
  missing_document: "#9b59b6",
};

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMoney(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function buildDemoData(copilot: MatchPilotAP): void {
  const po1 = createPurchaseOrder({
    po_number: "PO-2024-1001",
    vendor_name: "Acme Industrial Supplies",
    order_date: "2024-11-01",
    total: 1500.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "Industrial Valve DN50",
        quantity: 10,
        unit_price: 100.0,
        amount: 1000.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Gasket Set",
        quantity: 20,
        unit_price: 25.0,
        amount: 500.0,
      }),
    ],
  });

  const po2 = createPurchaseOrder({
    po_number: "PO-2024-2044",
    vendor_name: "NovaTech Electronics",
    order_date: "2024-10-15",
    total: 4200.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "PCB Assembly Rev-C",
        quantity: 50,
        unit_price: 70.0,
        amount: 3500.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Connector Kit",
        quantity: 100,
        unit_price: 7.0,
        amount: 700.0,
      }),
    ],
  });

  copilot.registerPo(po1);
  copilot.registerPo(po2);

  const gr1 = createGoodsReceipt({
    receipt_number: "GR-7788",
    po_number: "PO-2024-1001",
    receipt_date: "2024-11-15",
    vendor_name: "Acme Industrial Supplies",
    total_received: 1500.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "Industrial Valve DN50",
        quantity: 10,
        unit_price: 100.0,
        amount: 1000.0,
      }),
      createLineItem({
        line_number: 2,
        description: "Gasket Set",
        quantity: 20,
        unit_price: 25.0,
        amount: 500.0,
      }),
    ],
  });

  const gr2 = createGoodsReceipt({
    receipt_number: "GR-9012",
    po_number: "PO-2024-2044",
    receipt_date: "2024-11-05",
    vendor_name: "NovaTech Electronics",
    total_received: 3500.0,
    line_items: [
      createLineItem({
        line_number: 1,
        description: "PCB Assembly Rev-C",
        quantity: 50,
        unit_price: 70.0,
        amount: 3500.0,
      }),
    ],
  });

  copilot.registerReceipt(gr1);
  copilot.registerReceipt(gr2);
}

function wrapScenario(copilot: MatchPilotAP, name: string, result: ProcessingResult): DemoScenario {
  const mr = result.match_result;
  return {
    name,
    result,
    explanation: mr ? copilot.explain(mr) : "",
    action_plan: mr ? copilot.actionPlan(mr) : [],
  };
}

export function runDemoScenarios(copilot: MatchPilotAP): DemoScenario[] {
  const perfect = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-9001",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-11-20",
      total: 1500.0,
      subtotal: 1500.0,
      po_number: "PO-2024-1001",
      ocr_confidence: 0.96,
      line_items: [
        createLineItem({
          line_number: 1,
          description: "Industrial Valve DN50",
          quantity: 10,
          unit_price: 100.0,
          amount: 1000.0,
        }),
        createLineItem({
          line_number: 2,
          description: "Gasket Set",
          quantity: 20,
          unit_price: 25.0,
          amount: 500.0,
        }),
      ],
    })
  );

  const amountException = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-9002",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-11-21",
      total: 1725.0,
      subtotal: 1725.0,
      po_number: "PO-2024-1001",
      ocr_confidence: 0.92,
      line_items: [
        createLineItem({
          line_number: 1,
          description: "Industrial Valve DN50",
          quantity: 10,
          unit_price: 122.5,
          amount: 1225.0,
        }),
        createLineItem({
          line_number: 2,
          description: "Gasket Set",
          quantity: 20,
          unit_price: 25.0,
          amount: 500.0,
        }),
      ],
    })
  );

  const vendorMismatch = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-9911",
      vendor_name: "Shadow Supplier Corp",
      invoice_date: "2024-11-25",
      total: 1500.0,
      po_number: "PO-2024-1001",
      ocr_confidence: 0.91,
    })
  );

  const partialReceipt = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-4410",
      vendor_name: "NovaTech Electronics",
      invoice_date: "2024-11-18",
      total: 4200.0,
      po_number: "PO-2024-2044",
      ocr_confidence: 0.88,
      line_items: [
        createLineItem({
          line_number: 1,
          description: "PCB Assembly Rev-C",
          quantity: 50,
          unit_price: 70.0,
          amount: 3500.0,
        }),
        createLineItem({
          line_number: 2,
          description: "Connector Kit",
          quantity: 100,
          unit_price: 7.0,
          amount: 700.0,
        }),
      ],
    })
  );

  const duplicate = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-9001",
      vendor_name: "Acme Industrial Supplies",
      invoice_date: "2024-11-20",
      total: 1500.0,
      po_number: "PO-2024-1001",
      ocr_confidence: 0.94,
    })
  );

  const noPoLowOcr = copilot.processInvoiceObject(
    createInvoice({
      invoice_number: "INV-LOWCONF",
      vendor_name: "UNKNOWN VENDOR",
      invoice_date: "2024-12-01",
      total: 0.0,
      po_number: null,
      ocr_confidence: 0.38,
      metadata: {
        extraction_notes: ["Heavy scan noise", "Total field illegible"],
      },
    })
  );

  return [
    wrapScenario(copilot, "Perfect 3-Way Match", perfect),
    wrapScenario(copilot, "Amount / Price Variance", amountException),
    wrapScenario(copilot, "Vendor Mismatch (Fraud Signal)", vendorMismatch),
    wrapScenario(copilot, "Partial Receipt + Full Invoice", partialReceipt),
    wrapScenario(copilot, "Duplicate Invoice Suspect", duplicate),
    wrapScenario(copilot, "Low OCR + No PO", noPoLowOcr),
  ];
}

export function buildDemoSummary(scenarios: DemoScenario[]): DemoSummaryRow[] {
  const summary: DemoSummaryRow[] = [];
  for (const sc of scenarios) {
    const mr = sc.result.match_result;
    if (!mr) continue;
    summary.push({
      scenario: sc.name,
      status: mr.status,
      score: mr.overall_score,
      exceptions: mr.exceptions.length,
      review_required: mr.requires_human_review,
    });
  }
  return summary;
}

export function renderHtmlDashboard(scenarios: DemoScenario[]): string {
  const cards: string[] = [];
  for (const sc of scenarios) {
    const pr = sc.result;
    const mr = pr.match_result;
    if (!mr) continue;

    const statusColor = STATUS_COLORS[mr.status] ?? "#AAB7C8";
    const excHtml = mr.exceptions
      .map(
        (e) => `
            <div class="exc">
              <span class="sev sev-${escapeHtml(e.severity)}">${escapeHtml(e.severity.toUpperCase())}</span>
              <strong>${escapeHtml(e.title)}</strong>
              <p>${escapeHtml(e.explanation)}</p>
              <p class="action">→ ${escapeHtml(e.recommended_action)}</p>
            </div>
            `
      )
      .join("");

    cards.push(`
        <article class="card">
          <header>
            <h2>${escapeHtml(sc.name)}</h2>
            <span class="badge" style="background:${escapeHtml(statusColor)}">${escapeHtml(mr.status.replace(/_/g, " ").toUpperCase())}</span>
          </header>
          <div class="meta">
            <div><label>Invoice</label><span>${escapeHtml(pr.invoice.invoice_number)}</span></div>
            <div><label>Vendor</label><span>${escapeHtml(pr.invoice.vendor_name)}</span></div>
            <div><label>Amount</label><span>${escapeHtml(pr.invoice.currency)} ${escapeHtml(formatMoney(pr.invoice.total))}</span></div>
            <div><label>Score</label><span class="score">${mr.overall_score.toFixed(1)}/100</span></div>
            <div><label>OCR Conf.</label><span>${Math.round(pr.invoice.ocr_confidence * 100)}%</span></div>
            <div><label>Review</label><span>${mr.requires_human_review ? "REQUIRED" : "Clear"}</span></div>
          </div>
          <p class="summary">${escapeHtml(mr.explanation_summary)}</p>
          <div class="exceptions">${excHtml || "<p class='clean'>No exceptions — ready for approval.</p>"}</div>
        </article>
        `);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>MATCHPILOT AP · Cloud Dynasty</title>
<meta name="description" content="Exception-First Accounts Payable Copilot for Paper/PDF Invoices + 3-Way Matching"/>
<meta property="og:title" content="MATCHPILOT AP"/>
<meta property="og:description" content="Exception-First Accounts Payable Copilot for Paper/PDF Invoices + 3-Way Matching"/>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Manrope:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet"/>
<style>
:root {
  --cd-black: #030509;
  --cd-midnight: #080F1D;
  --cd-surface: #101827;
  --cd-ivory: #F4F3EF;
  --cd-muted: #929CAB;
  --cd-silver: #D9E0E8;
  --cd-platinum: #AAB7C8;
  --cd-gold: #C8A96B;
  --cd-blue: #315D91;
  --cd-violet: #6550A0;
  --cd-border: #252F3D;
  --cd-radius: 14px;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: var(--cd-black);
  color: var(--cd-ivory);
  font-family: "Manrope", system-ui, sans-serif;
  line-height: 1.55;
  min-height: 100vh;
}
.hero {
  background: linear-gradient(165deg, var(--cd-midnight) 0%, #0a1225 50%, var(--cd-black) 100%);
  border-bottom: 1px solid var(--cd-border);
  padding: 64px 24px 48px;
  text-align: center;
}
.hero .brand {
  font-family: "IBM Plex Mono", monospace;
  font-size: 11px;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: var(--cd-gold);
  margin-bottom: 16px;
}
.hero h1 {
  font-family: "Cormorant Garamond", serif;
  font-size: clamp(2.4rem, 5vw, 3.6rem);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--cd-ivory);
}
.hero .tag {
  margin-top: 12px;
  color: var(--cd-platinum);
  font-size: 1.05rem;
}
.hero .manifesto {
  margin-top: 28px;
  font-size: 0.85rem;
  color: var(--cd-muted);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.container {
  max-width: 1100px;
  margin: 0 auto;
  padding: 48px 24px 80px;
}
.intro {
  margin-bottom: 40px;
  padding: 24px;
  background: var(--cd-surface);
  border: 1px solid var(--cd-border);
  border-radius: var(--cd-radius);
}
.intro h2 {
  font-family: "Cormorant Garamond", serif;
  font-size: 1.6rem;
  color: var(--cd-gold);
  margin-bottom: 8px;
}
.intro p { color: var(--cd-silver); }
.grid {
  display: grid;
  gap: 28px;
}
.card {
  background: var(--cd-surface);
  border: 1px solid var(--cd-border);
  border-radius: var(--cd-radius);
  overflow: hidden;
  box-shadow: 0 20px 60px #00000055;
}
.card header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid var(--cd-border);
  background: linear-gradient(90deg, #0d1526, var(--cd-surface));
}
.card header h2 {
  font-family: "Cormorant Garamond", serif;
  font-size: 1.35rem;
  font-weight: 600;
}
.badge {
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  padding: 6px 12px;
  border-radius: 999px;
  color: #fff;
  font-weight: 500;
}
.meta {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  padding: 20px 24px;
  border-bottom: 1px solid var(--cd-border);
}
.meta label {
  display: block;
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--cd-muted);
  margin-bottom: 4px;
}
.meta span { color: var(--cd-silver); font-size: 0.95rem; }
.score { color: var(--cd-gold) !important; font-weight: 600; }
.summary {
  padding: 16px 24px;
  color: var(--cd-platinum);
  font-size: 0.95rem;
  border-bottom: 1px solid var(--cd-border);
}
.exceptions { padding: 16px 24px 24px; }
.exc {
  padding: 14px 0;
  border-bottom: 1px solid var(--cd-border);
}
.exc:last-child { border-bottom: none; }
.sev {
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  padding: 3px 8px;
  border-radius: 4px;
  margin-right: 8px;
}
.sev-critical { background: #c0392b; color: #fff; }
.sev-high { background: #e74c3c; color: #fff; }
.sev-medium { background: #f39c12; color: #111; }
.sev-low { background: #3498db; color: #fff; }
.sev-info { background: #2c3e50; color: #fff; }
.exc p { margin-top: 6px; color: var(--cd-muted); font-size: 0.9rem; }
.exc .action { color: var(--cd-gold); font-size: 0.88rem; }
.clean { color: #2ecc71; }
footer {
  text-align: center;
  padding: 40px 24px;
  border-top: 1px solid var(--cd-border);
  color: var(--cd-muted);
  font-size: 0.8rem;
}
footer .wordmark {
  font-family: "Cormorant Garamond", serif;
  font-size: 1.4rem;
  color: var(--cd-platinum);
  letter-spacing: 0.15em;
  margin-bottom: 8px;
}
</style>
</head>
<body>
  <section class="hero">
    <div class="brand">Cloud Dynasty · Accounts Payable</div>
    <h1>MATCHPILOT AP</h1>
    <p class="tag">Exception-First Copilot for Paper / PDF Invoices + 3-Way Matching</p>
    <p class="manifesto">Beyond Boundaries. Beyond Time. · Built on Vision · Defined by Infinity</p>
  </section>

  <div class="container">
    <div class="intro">
      <h2>Why Exception-First?</h2>
      <p>
        Traditional “AI AP” tools extract data and push failures into opaque exception queues.
        MATCHPILOT AP treats exceptions as first-class citizens: every mismatch is scored,
        explained with evidence, and paired with a concrete next action so AP teams stop
        investigating blind and start resolving with confidence.
      </p>
    </div>

    <div class="grid">
      ${cards.join("")}
    </div>
  </div>

  <footer>
    <div class="wordmark">CLOUD DYNASTY</div>
    <div>MATCHPILOT AP v1.0 · Demo Dashboard · Generated by Infinity Dynasty execution</div>
  </footer>
</body>
</html>
`;
}

function main(): void {
  console.log("=".repeat(64));
  console.log("  MATCHPILOT AP  ·  Cloud Dynasty");
  console.log("  Exception-First AP Copilot Demo");
  console.log("=".repeat(64));

  const copilot = new MatchPilotAP();
  buildDemoData(copilot);
  const scenarios = runDemoScenarios(copilot);

  for (const sc of scenarios) {
    console.log("\n" + "─".repeat(64));
    console.log(`SCENARIO: ${sc.name}`);
    console.log("─".repeat(64));
    if (sc.result.match_result) {
      console.log(sc.explanation);
      console.log("\nACTION PLAN:");
      for (const step of sc.action_plan) {
        console.log(`  [${step.severity.toUpperCase()}] ${step.title}`);
        console.log(`       → ${step.action}`);
      }
    } else {
      console.log("Processing failed:", sc.result.error);
    }
  }

  const baseDir = dirname(fileURLToPath(import.meta.url));
  const staticDir = join(baseDir, "static");
  mkdirSync(staticDir, { recursive: true });

  const htmlPath = join(staticDir, "matchpilot_demo_dashboard.html");
  writeFileSync(htmlPath, renderHtmlDashboard(scenarios), "utf-8");
  console.log(`HTML dashboard written → ${htmlPath}`);

  const summary = buildDemoSummary(scenarios);
  const summaryPath = join(staticDir, "demo_summary.json");
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2), "utf-8");
  console.log(`\nJSON summary → ${summaryPath}`);
  console.log("\nDemo complete. All scenarios executed.");
  console.log(copilot.getStatusSummary());
}

const isEntrypoint =
  process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isEntrypoint) {
  main();
}
