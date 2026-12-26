# MATCHPILOT AP

**Exception-First Accounts Payable Copilot**  
for Paper / PDF Invoices + 3-Way Matching

**Brand:** Cloud Dynasty  
**Tagline:** Beyond Boundaries. Beyond Time.

---

## Problem

AP teams still re-key and reconcile invoices arriving as paper/PDF/email.  
Most “AI AP” tools only shift the work into opaque exception queues with weak explainability, forcing manual investigation, delays, and duplicate-payment risk.

## Solution

MATCHPILOT AP is built **exception-first**:

1. Extract invoice data from PDF (OCR-aware, confidence scored)
2. Perform classic **3-way match** (Invoice × PO × Goods Receipt)
3. Surface every material variance as a structured **exception** with:
   - Severity
   - Human-readable explanation
   - Evidence
   - Recommended next action
4. Produce an ordered action plan for the AP clerk / approver

## Quick Start

```bash
cd matchpilot_ap
pip install -r requirements.txt

# Run verified unit tests
pytest tests/ -v

# Run full demo (console + HTML dashboard)
python demo.py
```

Open `static/matchpilot_demo_dashboard.html` in a browser for the Cloud Dynasty branded report.

## Core Modules

| Module | Role |
|--------|------|
| `models.py` | Pydantic domain models (Invoice, PO, Receipt, Exception, MatchResult) |
| `ocr_engine.py` | PDF text extraction + confidence-aware invoice parsing |
| `matching_engine.py` | 3-way matching with tolerance rules & exception generation |
| `exception_engine.py` | Prioritization, grouping, action plans, narrative briefing |
| `copilot.py` | Orchestrator — single entry point for AP workflows |

## Test Coverage (verified)

- Perfect 3-way match
- Amount / price variance
- Vendor mismatch (critical)
- Missing PO / missing receipt
- Duplicate invoice detection
- Low OCR confidence
- Quantity over-receipt
- End-to-end copilot flow
- OCR parser regression

## Cloud Dynasty Design Tokens

Used in the demo dashboard and documentation:

- Infinite Black `#030509`
- Midnight Navy `#080F1D`
- Dynasty Gold `#C8A96B`
- Cloud Silver `#D9E0E8`
- Cosmic Blue `#315D91`
- Nebula Violet `#6550A0`

Typography: Cormorant Garamond · Manrope · IBM Plex Mono

## License & Attribution

Built under the Infinity Dynasty / Aero Nexus operational architecture.  
Cloud Dynasty visual system applied for brand identity.