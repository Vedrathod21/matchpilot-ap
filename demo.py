#!/usr/bin/env python3
"""
MATCHPILOT AP — Live Demo Script
Cloud Dynasty branded exception-first AP copilot demonstration.

Runs multiple realistic scenarios, prints human-readable briefings,
and writes an HTML dashboard with Cloud Dynasty design tokens.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from matchpilot.models import (
    Invoice,
    PurchaseOrder,
    GoodsReceipt,
    LineItem,
)
from matchpilot.copilot import MatchPilotAP


def build_demo_data(copilot: MatchPilotAP) -> None:
    # Master data
    po1 = PurchaseOrder(
        po_number="PO-2024-1001",
        vendor_name="Acme Industrial Supplies",
        order_date=date(2024, 11, 1),
        total=1500.00,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )
    po2 = PurchaseOrder(
        po_number="PO-2024-2044",
        vendor_name="NovaTech Electronics",
        order_date=date(2024, 10, 15),
        total=4200.00,
        line_items=[
            LineItem(line_number=1, description="PCB Assembly Rev-C", quantity=50, unit_price=70.0, amount=3500.0),
            LineItem(line_number=2, description="Connector Kit", quantity=100, unit_price=7.0, amount=700.0),
        ],
    )
    copilot.register_po(po1)
    copilot.register_po(po2)

    gr1 = GoodsReceipt(
        receipt_number="GR-7788",
        po_number="PO-2024-1001",
        receipt_date=date(2024, 11, 15),
        vendor_name="Acme Industrial Supplies",
        total_received=1500.0,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )
    gr2 = GoodsReceipt(
        receipt_number="GR-9012",
        po_number="PO-2024-2044",
        receipt_date=date(2024, 11, 5),
        vendor_name="NovaTech Electronics",
        total_received=3500.0,  # partial receipt
        line_items=[
            LineItem(line_number=1, description="PCB Assembly Rev-C", quantity=50, unit_price=70.0, amount=3500.0),
        ],
    )
    copilot.register_receipt(gr1)
    copilot.register_receipt(gr2)


def scenario_perfect(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-9001",
        vendor_name="Acme Industrial Supplies",
        invoice_date=date(2024, 11, 20),
        total=1500.00,
        subtotal=1500.00,
        po_number="PO-2024-1001",
        ocr_confidence=0.96,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=100.0, amount=1000.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Perfect 3-Way Match", "result": pr}


def scenario_amount_exception(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-9002",
        vendor_name="Acme Industrial Supplies",
        invoice_date=date(2024, 11, 21),
        total=1725.00,  # price variance
        subtotal=1725.00,
        po_number="PO-2024-1001",
        ocr_confidence=0.92,
        line_items=[
            LineItem(line_number=1, description="Industrial Valve DN50", quantity=10, unit_price=122.5, amount=1225.0),
            LineItem(line_number=2, description="Gasket Set", quantity=20, unit_price=25.0, amount=500.0),
        ],
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Amount / Price Variance", "result": pr}


def scenario_duplicate(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-9001",  # same as first
        vendor_name="Acme Industrial Supplies",
        invoice_date=date(2024, 11, 20),
        total=1500.00,
        po_number="PO-2024-1001",
        ocr_confidence=0.94,
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Duplicate Invoice Suspect", "result": pr}


def scenario_missing_receipt_and_partial(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-4410",
        vendor_name="NovaTech Electronics",
        invoice_date=date(2024, 11, 18),
        total=4200.00,
        po_number="PO-2024-2044",
        ocr_confidence=0.88,
        line_items=[
            LineItem(line_number=1, description="PCB Assembly Rev-C", quantity=50, unit_price=70.0, amount=3500.0),
            LineItem(line_number=2, description="Connector Kit", quantity=100, unit_price=7.0, amount=700.0),
        ],
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Partial Receipt + Full Invoice", "result": pr}


def scenario_no_po_low_ocr(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-LOWCONF",
        vendor_name="UNKNOWN VENDOR",
        invoice_date=date(2024, 12, 1),
        total=0.0,
        po_number=None,
        ocr_confidence=0.38,
        metadata={"extraction_notes": ["Heavy scan noise", "Total field illegible"]},
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Low OCR + No PO", "result": pr}


def scenario_vendor_mismatch(copilot: MatchPilotAP) -> dict:
    inv = Invoice(
        invoice_number="INV-9911",
        vendor_name="Shadow Supplier Corp",
        invoice_date=date(2024, 11, 25),
        total=1500.00,
        po_number="PO-2024-1001",
        ocr_confidence=0.91,
    )
    pr = copilot.process_invoice_object(inv)
    return {"name": "Vendor Mismatch (Fraud Signal)", "result": pr}


def render_html_dashboard(scenarios: list[dict], out_path: Path) -> None:
    """Cloud Dynasty branded HTML report."""
    cards = []
    for sc in scenarios:
        pr = sc["result"]
        mr = pr.match_result
        if not mr:
            continue
        status_color = {
            "perfect_match": "#2ecc71",
            "partial_match": "#f39c12",
            "mismatch": "#e67e22",
            "exception": "#e74c3c",
            "duplicate_suspect": "#c0392b",
            "pending_review": "#3498db",
            "missing_document": "#9b59b6",
        }.get(mr.status.value, "#AAB7C8")

        exc_html = ""
        for e in mr.exceptions:
            exc_html += f"""
            <div class="exc">
              <span class="sev sev-{e.severity.value}">{e.severity.value.upper()}</span>
              <strong>{e.title}</strong>
              <p>{e.explanation}</p>
              <p class="action">→ {e.recommended_action}</p>
            </div>
            """

        cards.append(f"""
        <article class="card">
          <header>
            <h2>{sc['name']}</h2>
            <span class="badge" style="background:{status_color}">{mr.status.value.replace('_',' ').upper()}</span>
          </header>
          <div class="meta">
            <div><label>Invoice</label><span>{pr.invoice.invoice_number}</span></div>
            <div><label>Vendor</label><span>{pr.invoice.vendor_name}</span></div>
            <div><label>Amount</label><span>{pr.invoice.currency} {pr.invoice.total:,.2f}</span></div>
            <div><label>Score</label><span class="score">{mr.overall_score}/100</span></div>
            <div><label>OCR Conf.</label><span>{pr.invoice.ocr_confidence:.0%}</span></div>
            <div><label>Review</label><span>{"REQUIRED" if mr.requires_human_review else "Clear"}</span></div>
          </div>
          <p class="summary">{mr.explanation_summary}</p>
          <div class="exceptions">{exc_html if exc_html else "<p class='clean'>No exceptions — ready for approval.</p>"}</div>
        </article>
        """)

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>MATCHPILOT AP · Cloud Dynasty</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=Manrope:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet"/>
<style>
:root {{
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
}}
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
body {{
  background: var(--cd-black);
  color: var(--cd-ivory);
  font-family: "Manrope", system-ui, sans-serif;
  line-height: 1.55;
  min-height: 100vh;
}}
.hero {{
  background: linear-gradient(165deg, var(--cd-midnight) 0%, #0a1225 50%, var(--cd-black) 100%);
  border-bottom: 1px solid var(--cd-border);
  padding: 64px 24px 48px;
  text-align: center;
}}
.hero .brand {{
  font-family: "IBM Plex Mono", monospace;
  font-size: 11px;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: var(--cd-gold);
  margin-bottom: 16px;
}}
.hero h1 {{
  font-family: "Cormorant Garamond", serif;
  font-size: clamp(2.4rem, 5vw, 3.6rem);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--cd-ivory);
}}
.hero .tag {{
  margin-top: 12px;
  color: var(--cd-platinum);
  font-size: 1.05rem;
}}
.hero .manifesto {{
  margin-top: 28px;
  font-size: 0.85rem;
  color: var(--cd-muted);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}}
.container {{
  max-width: 1100px;
  margin: 0 auto;
  padding: 48px 24px 80px;
}}
.intro {{
  margin-bottom: 40px;
  padding: 24px;
  background: var(--cd-surface);
  border: 1px solid var(--cd-border);
  border-radius: var(--cd-radius);
}}
.intro h2 {{
  font-family: "Cormorant Garamond", serif;
  font-size: 1.6rem;
  color: var(--cd-gold);
  margin-bottom: 8px;
}}
.intro p {{ color: var(--cd-silver); }}
.grid {{
  display: grid;
  gap: 28px;
}}
.card {{
  background: var(--cd-surface);
  border: 1px solid var(--cd-border);
  border-radius: var(--cd-radius);
  overflow: hidden;
  box-shadow: 0 20px 60px #00000055;
}}
.card header {{
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid var(--cd-border);
  background: linear-gradient(90deg, #0d1526, var(--cd-surface));
}}
.card header h2 {{
  font-family: "Cormorant Garamond", serif;
  font-size: 1.35rem;
  font-weight: 600;
}}
.badge {{
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  padding: 6px 12px;
  border-radius: 999px;
  color: #fff;
  font-weight: 500;
}}
.meta {{
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  padding: 20px 24px;
  border-bottom: 1px solid var(--cd-border);
}}
.meta label {{
  display: block;
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--cd-muted);
  margin-bottom: 4px;
}}
.meta span {{ color: var(--cd-silver); font-size: 0.95rem; }}
.score {{ color: var(--cd-gold) !important; font-weight: 600; }}
.summary {{
  padding: 16px 24px;
  color: var(--cd-platinum);
  font-size: 0.95rem;
  border-bottom: 1px solid var(--cd-border);
}}
.exceptions {{ padding: 16px 24px 24px; }}
.exc {{
  padding: 14px 0;
  border-bottom: 1px solid var(--cd-border);
}}
.exc:last-child {{ border-bottom: none; }}
.sev {{
  font-family: "IBM Plex Mono", monospace;
  font-size: 10px;
  letter-spacing: 0.08em;
  padding: 3px 8px;
  border-radius: 4px;
  margin-right: 8px;
}}
.sev-critical {{ background: #c0392b; color: #fff; }}
.sev-high {{ background: #e74c3c; color: #fff; }}
.sev-medium {{ background: #f39c12; color: #111; }}
.sev-low {{ background: #3498db; color: #fff; }}
.sev-info {{ background: #2c3e50; color: #fff; }}
.exc p {{ margin-top: 6px; color: var(--cd-muted); font-size: 0.9rem; }}
.exc .action {{ color: var(--cd-gold); font-size: 0.88rem; }}
.clean {{ color: #2ecc71; }}
footer {{
  text-align: center;
  padding: 40px 24px;
  border-top: 1px solid var(--cd-border);
  color: var(--cd-muted);
  font-size: 0.8rem;
}}
footer .wordmark {{
  font-family: "Cormorant Garamond", serif;
  font-size: 1.4rem;
  color: var(--cd-platinum);
  letter-spacing: 0.15em;
  margin-bottom: 8px;
}}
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
      {''.join(cards)}
    </div>
  </div>

  <footer>
    <div class="wordmark">CLOUD DYNASTY</div>
    <div>MATCHPILOT AP v1.0 · Demo Dashboard · Generated by Infinity Dynasty execution</div>
  </footer>
</body>
</html>
"""
    out_path.write_text(html, encoding="utf-8")
    print(f"HTML dashboard written → {out_path}")


def main():
    print("=" * 64)
    print("  MATCHPILOT AP  ·  Cloud Dynasty")
    print("  Exception-First AP Copilot Demo")
    print("=" * 64)

    copilot = MatchPilotAP()
    build_demo_data(copilot)

    scenarios = [
        scenario_perfect(copilot),
        scenario_amount_exception(copilot),
        scenario_vendor_mismatch(copilot),
        scenario_missing_receipt_and_partial(copilot),
        scenario_duplicate(copilot),
        scenario_no_po_low_ocr(copilot),
    ]

    for sc in scenarios:
        pr = sc["result"]
        mr = pr.match_result
        print("\n" + "─" * 64)
        print(f"SCENARIO: {sc['name']}")
        print("─" * 64)
        if mr:
            print(copilot.explain(mr))
            plan = copilot.action_plan(mr)
            print("\nACTION PLAN:")
            for step in plan:
                print(f"  [{step['severity'].upper()}] {step['title']}")
                print(f"       → {step['action']}")
        else:
            print("Processing failed:", pr.error)

    out = Path(__file__).parent / "static" / "matchpilot_demo_dashboard.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    render_html_dashboard(scenarios, out)

    # JSON summary for verification
    summary = []
    for sc in scenarios:
        mr = sc["result"].match_result
        if mr:
            summary.append(
                {
                    "scenario": sc["name"],
                    "status": mr.status.value,
                    "score": mr.overall_score,
                    "exceptions": len(mr.exceptions),
                    "review_required": mr.requires_human_review,
                }
            )
    summary_path = Path(__file__).parent / "static" / "demo_summary.json"
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"\nJSON summary → {summary_path}")
    print("\nDemo complete. All scenarios executed.")
    print(copilot.get_status_summary())


if __name__ == "__main__":
    main()