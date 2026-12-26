<!--
  README.md — MATCHPILOT AP by Cloud Dynasty
  GitHub-flavoured Markdown; no custom CSS or JavaScript required.
-->

<!-- ========================= HERO / BRANDING ========================= -->
<div align="center">

<img src="https://placehold.co/1200x320/080F1D/C8A96B?text=MATCHPILOT+AP+%C2%B7+CLOUD+DYNASTY" alt="MATCHPILOT AP by Cloud Dynasty — Exception-first Accounts Payable Intelligence banner" width="100%" />

<h1>MATCHPILOT AP</h1>

<p>
  <strong>Exception-first Accounts Payable intelligence platform for paper/PDF invoices, explainable 3-way &amp; 4-way matching, fraud risk signals, vendor intelligence, and safe finance queries.</strong>
</p>

<p>
  <a href="#-project-architecture">Architecture</a> ·
  <a href="https://github.com/Vedrathod21/matchpilot-ap/discussions">Discussions</a> ·
  <a href="https://github.com/Vedrathod21/matchpilot-ap/issues">Report an Issue</a>
</p>

<p>
  <img src="https://img.shields.io/github/stars/Vedrathod21/matchpilot-ap?style=for-the-badge&logo=github&color=C8A96B&label=STARS" alt="GitHub stars" />
  <img src="https://img.shields.io/github/forks/Vedrathod21/matchpilot-ap?style=for-the-badge&logo=github&color=315D91&label=FORKS" alt="GitHub forks" />
  <img src="https://img.shields.io/github/issues/Vedrathod21/matchpilot-ap?style=for-the-badge&logo=github&color=6550A0&label=ISSUES" alt="Open issues" />
  <img src="https://img.shields.io/badge/version-2.3.0-C8A96B?style=for-the-badge" alt="Version 2.3.0" />
</p>

<p>
  <img src="https://img.shields.io/badge/status-active%20development-315D91?style=flat-square" alt="Project status: active development" />
  <img src="https://img.shields.io/badge/runtime-Node.js%2022%20%7C%20TypeScript-D9E0E8?style=flat-square" alt="Runtime: Node.js 22 and TypeScript" />
  <img src="https://img.shields.io/badge/tests-34%2F34%20passing-00D1B2?style=flat-square" alt="Tests: 34 of 34 passing" />
  <img src="https://img.shields.io/badge/brand-Cloud%20Dynasty-080F1D?style=flat-square" alt="Brand: Cloud Dynasty" />
</p>

<p>Reconcile messy invoices with clear evidence, catch duplicate and anomaly risks early, and keep humans in charge of every financial approval.</p>

</div>

---

## Navigation

- [Introduction](#-introduction--who-i-am)
- [What This Project Builds](#-what-you-build)
- [Project Overview](#-what-is-this-project)
- [Problem Statement](#-problem-statement)
- [Features](#-features)
- [Tech Stack](#-tech-stack)
- [Installation](#-installation)
- [How to Use](#-how-to-use)
- [Project Architecture](#-project-architecture)
- [Engineering Experiments & Benchmarks](#-engineering-experiments--benchmarks)
- [Why Use This Project?](#-why-use-this-project)
- [Roadmap](#-roadmap)
- [FAQ](#-frequently-asked-questions-faq)
- [Contributing](#-contributing)
- [Issues & Feedback](#-issues-and-feedback)
- [License](#-license)
- [Support](#-support)
- [Author & Credits](#-author--credits)

---

## Introduction — Who I Am

Hello! I'm **Rathod Ved Manishkumar**, an independent technology enthusiast passionate about innovation, programming, artificial intelligence, and building useful digital solutions.

I enjoy exploring emerging technologies, learning new concepts, experimenting with ideas, and developing projects that solve real-world problems. My mission is to explore the possibilities of technology and contribute to the open-source community by building practical, well-documented software.

### Areas of Interest
- Artificial Intelligence (AI), Generative AI, and Large Language Models (LLMs)
- Agentic AI, AI agents, and intelligent systems
- Software development, automation, and productivity
- Open-source technology and developer tools
- Research, innovation, and emerging technologies
- Human emotional systems

### What I Do
- Explore modern technologies and AI innovations.
- Build and experiment with software projects.
- Research AI-powered tools and applications.
- Explore automation and intelligent systems.
- Learn through practical implementation.
- Share knowledge and contribute to open-source projects.

### Personal Philosophy
Keep learning. Think creatively. Build practically. Experiment continuously. Share knowledge. Innovate responsibly. Quality over quantity. Faith over time. Trust beyond time. **Beyond boundaries. Beyond time.**

*Exploring Technology. Building Ideas. Creating Possibilities.*

---

## What You Build

- **Core domain:** Financial operations automation, document intelligence, and exception-centric Accounts Payable workflows.
- **Primary capability:** Paper/PDF/text invoice ingestion, field-level OCR confidence assessment, explainable 3-way and 4-way matching, 11-signal fraud/anomaly detection, vendor intelligence, approval staging, safe NL-to-query copilot, RBAC/SoD policy governance, and integration adapter specs.
- **Target audience:** Accounts payable teams, procurement specialists, finance controllers, CFOs, SMBs, and developers researching explainable financial automation.
- **Main outcome:** Turn noisy invoice queues into evidence-backed decisions without silently approving critical exceptions or executing unauthorized payments.
- **Project type:** Full-stack web application (Express 5 + React 19 + TypeScript + Vite) with a deterministic domain library and REST API.

---

## What Is This Project?

**MATCHPILOT AP** (by **Cloud Dynasty**) is an exception-first Accounts Payable intelligence platform that helps finance teams ingest invoices, detect extraction errors, reconcile documents against purchase orders, multiple goods receipts, and contracts, investigate fraud/anomaly alerts, manage vendor compliance, and stage approvals with a complete audit trail.

### At a Glance

| Item | Details |
| --- | --- |
| **Project** | MATCHPILOT AP |
| **Brand** | Cloud Dynasty — *Beyond Boundaries, Beyond Time* |
| **Category** | Accounts Payable Automation & Financial Intelligence |
| **Main Purpose** | Exception-first invoice reconciliation, 3/4-way matching, and risk monitoring |
| **Audience** | AP clerks, AP managers, controllers, CFOs, procurement, and finance engineers |
| **Current Version** | `2.3.0` |
| **Status** | Active development (local single-workspace runtime) |
| **Repository** | `https://github.com/Vedrathod21/matchpilot-ap` |
| **License** | No `LICENSE` file is present in the repository yet (see [License](#-license)) |

---

## Problem Statement

Accounts payable teams routinely encounter friction that simple OCR extraction alone does not solve:

1. **Fragile invoice intake:** Invoices still arrive as skewed scans, multi-page PDFs, images, or emails where extraction silently drops or garbles critical fields (vendor, PO, invoice number, totals).
2. **Opaque exception queues:** Many automation tools flag a mismatch without clearly explaining *why*, forcing manual cross-checking across POs, receipts, contracts, and vendor records.
3. **Partial deliveries & multi-currency drift:** Multiple goods receipts against one PO, cumulative partial invoicing, unit-of-measure differences, and currency mismatches frequently trigger manual rework.
4. **Duplicate and fraud exposure:** Near-duplicates, threshold-splitting bursts, changed bank hints, and suspicious PO dates require transparent investigation cues rather than blind auto-approvals.

### Our Approach

MATCHPILOT AP separates **deterministic financial rules** (authoritative math, matching, duplicate checks, SLA routing, bulk-approval blockers, and payment-staging guards) from **optional AI assistance** (Gemini extraction, resolution drafts, and natural-language summaries). Every decision carries evidence, root-cause labeling, and an audit entry, and uncertain or critical items always require human review.

---

## Features

| Feature | Description |
| --- | --- |
| **Intelligent Document Ingestion** | Multi-format intake (PDF text layer via `unpdf`, image/text upload), document classification, language detection, PDF page count, garble/noise scoring, per-field confidence, side-by-side preview (`GET /api/documents/:id/preview` with `nosniff`), and human field correction. |
| **3-Way & 4-Way Matching Engine** | Invoice vs PO, multiple Goods Receipts (partial delivery aggregation), and Contracts (ceiling & expiry). Includes cumulative partial-invoicing checks, UoM conversion (`DZ`/`PAIR`/`PCS` to `EA`), indicative FX USD equivalents, fuzzy vendor matching, and suggested candidate POs without silent binding. |
| **Exception Intelligence** | Severity scoring, root-cause diagnosis, inline owner reassignment, reviewer comments, SLA tracking, escalations, collapsible Exception Analytics (`GET /api/exceptions/analytics`), and optional read-only AI resolution drafts. |
| **11-Signal Fraud & Risk Monitor** | Detects `DUP_EXACT`, `NEAR_DUPLICATE`, `AMOUNT_SPIKE`, `THRESHOLD_SPLIT`, `BANK_MISMATCH`, `TAX_RATE_ANOMALY`, `VENDOR_FLAGGED`, `LOW_OCR_NO_PO`, `INVOICE_NUM_ANOMALY`, `FREQUENCY_BURST`, and `PO_DATE_MANIPULATION` — strictly separating `confirmed_finding` from `anomaly_alert`. |
| **Vendor Intelligence** | Vendor master with duplicate vendor detection, masked bank account updates, verification status, invoice history, vendor-specific matching overrides (`custom_amount_tolerance_pct`, `require_po`), compliance document checklist, and communication log. |
| **Approval Center & Payment Staging** | Tiered routing (`AP Clerk` / `AP Manager` / `Department Manager` / `CFO Approval`), temporary approval delegation, bulk approvals that automatically skip critical or risk-blocked invoices, live header alerts, and Payment Preparation staging (**no external bank transfers are executed**). |
| **Executive CFO Dashboard** | Live KPIs, Department and Date Range filters (`all`, `30d`, `90d`, `ytd`), processing success rate, overdue unpaid invoices, upcoming 30-day obligations, spend breakdowns, and CSV exports. |
| **Dual-Mode Finance Copilot** | Works out of the box without an API key via a deterministic, read-only 9-intent query layer (`deterministic_query`) with invoice citations and zero invented figures; upgrades to Gemini AI (`gemini_ai`) when `GEMINI_API_KEY` is configured. |
| **Audit Trail, AI Decision Log & Health** | Searchable global audit log, prompt-versioned AI/query decision log (`GET /api/ai/decisions`), formula-safe CSV exports (`/api/audit-trail/export.csv`, `/api/invoices/export.csv`), and runtime system health metrics (`GET /api/system/health`). |
| **Integration Center & RBAC Matrix** | 12 honest adapter specifications (SAP, NetSuite, Dynamics 365, QuickBooks, Xero, Zoho Books, Google Drive, OneDrive, Email, E-Sign, Payment Gateway, Tax Verification) with HTTPS-only endpoint checks and env-var dry runs; 7-role RBAC & 4-rule SoD policy matrix (explicitly labeled as policy blueprint — login/SSO is not yet enforced). |
| **Cloud Dynasty Design System** | Permanent `--cd-*` Celestial Sovereignty palette, Midnight Glass header, celestial scroll progress indicator, original animated SVG emblem, italic `Cormorant Garamond` / `Manrope` / `IBM Plex Mono` typography, `prefers-reduced-motion` support, and a dedicated **Brand Architecture** showcase including **The Light Realm**. |

---

## Tech Stack

Only technologies genuinely used in this repository are listed below:

| Layer | Technology | Purpose |
| --- | --- | --- |
| **Language** | TypeScript `7.1.2` (Node.js `22`) | End-to-end typed domain logic, server, and UI |
| **Frontend** | React `19.3.1`, Vite `8.4.6`, Tailwind CSS `4.3.5`, Lucide React | Responsive SPA across 13 Cloud Dynasty views |
| **Backend** | Express `5.3.0`, `tsx` | 57 REST endpoints, Vite dev middleware, static prod serving |
| **PDF Parsing** | `unpdf` `3.1.0` | Server-side embedded PDF text and page-count extraction |
| **Optional AI** | `@google/genai` `2.32.0` | Optional Gemini OCR extraction, resolution drafts, and Copilot synthesis |
| **Persistence** | Local JSON file (`data/matchpilot_state.json`) + confined UUID uploads | Zero-dependency workspace state persistence (target PostgreSQL DDL roadmap planned) |
| **Testing** | Node.js built-in test runner (`tsx --test tests/matching.test.ts`) | 34 unit & integration tests across 5 suites |

### Technical Expertise — Verified Technologies

<p align="left">
  <img src="https://skillicons.dev/icons?i=ts,nodejs,express,react,vite,tailwind&theme=dark" alt="Technologies used in this project: TypeScript, Node.js, Express, React, Vite, Tailwind CSS" />
</p>

*Verification note:* Icons above summarize dependencies verified directly in `package.json`.

---

## Installation

### Prerequisites
- **Node.js** `22+` (tested on `v22.24.0`)
- **npm** (included with Node.js)
- Optional: a **Gemini API key** (`GEMINI_API_KEY`) to enable live AI OCR, resolution drafts, and Gemini Copilot mode

### Clone the Repository

```bash
git clone https://github.com/Vedrathod21/matchpilot-ap.git
cd matchpilot-ap
```

### Install Dependencies

```bash
npm install
```

### Configure Environment

```bash
cp .env.example .env
```

`.env.example` contains:

```dotenv
# Optional: server-side Gemini API key for multimodal invoice extraction and AI Finance Copilot
GEMINI_API_KEY=
```

Never commit secrets, access tokens, passwords, or private keys.

---

## How to Use

### Quick Start

```bash
# Development server (Express + Vite middleware on port 3000)
npm run dev

# Build client & server
npm run build

# Run production build
npm start

# Run TypeScript checks
npm run lint

# Run automated test suite (34 tests across 5 suites)
npm test

# Run standalone CLI demo scenarios
npm run demo
```

### Key API Endpoints (57 total in `server.ts`)

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service status, version (`2.3.0`), record counts, and `ai_configured` flag |
| `GET` | `/api/system/health` | Runtime uptime, RSS memory, persistence bytes, upload storage, `auth_enforced: false` |
| `GET` | `/api/queue` | Full invoice queue with match results, risk scores, SLA status, and summary |
| `POST` | `/api/upload-document` | Upload and process PDF, image, or text invoice documents |
| `POST` | `/api/queue/bulk-approve` | Approve non-critical invoices while automatically skipping critical/risk-blocked items |
| `POST` | `/api/queue/:id/payment-release` | Stage (`authorize`) or `hold` approved invoices (**staging only — no bank transfer**) |
| `GET` | `/api/vendors` / `PATCH /api/vendors/:id` | Vendor scorecards, duplicate detection, masked bank updates, and matching rules |
| `POST` | `/api/vendors/:id/communications` | Append vendor communication log entry |
| `POST` / `DELETE` | `/api/vendors/:id/documents` | Manage vendor compliance document checklist |
| `GET` | `/api/analytics` | Executive KPIs including overdue invoices and upcoming 30-day obligations |
| `POST` | `/api/copilot/query` | Finance Copilot query (`gemini_ai` when key set, otherwise `deterministic_query`) |
| `GET` | `/api/ai/decisions` | Prompt-versioned AI and deterministic query decision log |
| `GET` | `/api/rbac/matrix` | 7-role RBAC permission matrix and 4-rule SoD evaluation |
| `GET` / `PATCH` | `/api/integrations` | 12 integration adapter configurations (HTTPS-only validation) |
| `POST` | `/api/integrations/:id/test` | Dry-run env-var & endpoint check (never fakes live connectivity) |
| `GET` | `/api/audit-trail` | Chronological governance log across workflow actions and comments |
| `GET` | `/api/analytics/export.csv` | Executive AP analytics CSV export |
| `GET` | `/api/risks/export.csv` | Fraud & risk signals CSV export |
| `GET` | `/api/audit-trail/export.csv` | Global audit trail CSV export |
| `GET` | `/api/invoices/export.csv` | Full invoice register CSV export |
| `POST` | `/api/reset-demo` | Restore clean seeded demo workspace |

Example request:

```bash
curl -X POST "http://127.0.0.1:3000/api/copilot/query" \
  -H "Content-Type: application/json" \
  -d '{"question": "Find duplicate invoice suspects"}'
```

---

## Project Architecture

MATCHPILOT AP uses a **layered modular architecture** separating transport (`server.ts`), deterministic domain engines (`src/matchpilot/`), and presentation (`src/client/`).

### Architecture Layers

| Layer | Responsibility | Actual Modules |
| --- | --- | --- |
| **Input & Presentation** | Responsive UI, file/text intake, filters, side-by-side preview, CSV links | `src/client/App.tsx`, 13 view components in `src/client/components/` |
| **API & Storage Layer** | Request validation, path confinement (`isPathInside`), JSON persistence, CSV escaping | `server.ts` (57 REST routes), `data/matchpilot_state.json`, confined UUID uploads |
| **Processing & Intelligence** | OCR heuristics, classification, language detection, 3/4-way match, risk & vendor rules | `ocrEngine.ts`, `matchingEngine.ts`, `exceptionEngine.ts`, `riskEngine.ts`, `vendorEngine.ts` |
| **Governance & Copilot** | Policy/delegation, SLA tiers, RBAC/SoD policy, adapters, safe NLQ, decision telemetry | `copilot.ts`, `copilotQuery.ts`, `rbac.ts`, `integrations.ts`, `aiTelemetry.ts`, optional `geminiService.ts` |

### System Workflow

```mermaid
flowchart TD
    A["Input Layer: React 19 SPA / REST Upload"] --> B["Processing Layer: unpdf + ocrEngine.ts"]
    B --> C["Logic Layer: 3/4-Way Match, 11 Risk Signals, Exceptions, Vendor Rules"]
    C --> D["Governance Layer: SLA, Delegation, Bulk-Approve Guard & Payment Staging"]
    D --> E["Output Layer: Audit Trail, AI Decision Log, Safe Copilot & CSV Exports"]
    E -. "Human verification / feedback" .-> A

    style A fill:#080F1D,stroke:#D9E0E8,color:#F4F3EF
    style B fill:#101827,stroke:#315D91,color:#F4F3EF
    style C fill:#080F1D,stroke:#C8A96B,color:#F4F3EF
    style D fill:#101827,stroke:#6550A0,color:#F4F3EF
    style E fill:#080F1D,stroke:#C8A96B,color:#F4F3EF
```

### Repository Structure

*(Reflects only files and directories currently present in the workspace.)*

```text
matchpilot-ap/
├── .env.example
├── demo.ts
├── index.html
├── metadata.json
├── package.json
├── README.md
├── server.ts
├── tsconfig.json
├── tsconfig.server.json
├── vite.config.ts
├── src/
│   ├── client/
│   │   ├── App.tsx
│   │   ├── api.ts
│   │   ├── format.ts
│   │   ├── index.css
│   │   ├── main.tsx
│   │   ├── types.ts
│   │   ├── vite-env.d.ts
│   │   └── components/
│   │       ├── AccessControlView.tsx
│   │       ├── ApprovalsView.tsx
│   │       ├── AuditHealthView.tsx
│   │       ├── BrandView.tsx
│   │       ├── CloudDynastyEmblem.tsx
│   │       ├── CopilotView.tsx
│   │       ├── ExceptionQueueView.tsx
│   │       ├── ExecutiveDashboardView.tsx
│   │       ├── IngestView.tsx
│   │       ├── IntegrationsView.tsx
│   │       ├── RecordsView.tsx
│   │       ├── RiskView.tsx
│   │       ├── TolerancesView.tsx
│   │       └── VendorsView.tsx
│   └── matchpilot/
│       ├── aiTelemetry.ts
│       ├── copilot.ts
│       ├── copilotQuery.ts
│       ├── exceptionEngine.ts
│       ├── geminiService.ts
│       ├── index.ts
│       ├── integrations.ts
│       ├── matchingEngine.ts
│       ├── models.ts
│       ├── ocrEngine.ts
│       ├── rbac.ts
│       ├── riskEngine.ts
│       └── vendorEngine.ts
├── static/
│   ├── demo_summary.json
│   └── matchpilot_demo_dashboard.html
└── tests/
    └── matching.test.ts
```

---

## Engineering Experiments & Benchmarks

Only measured facts directly verified in this environment are reported below.

| Verification | Environment | Metric | Measured Result |
| --- | --- | --- | --- |
| Automated Test Suite (`npm test`) | Node.js `v22.24.0`, `tsx --test` | Pass / total tests | **34 / 34 passed** across 5 suites (`~937 ms`) |
| Production Build (`npm run build`) | Vite `8.4.6` + `tsc` | Build exit status | **Succeeded** cleanly |
| Type Check (`npm run lint`) | TypeScript `7.1.2` | Errors | **0 errors** (client & server configs) |
| Live Endpoint Smoke Checks | `http://127.0.0.1:3000` (`v2.3.0`) | Verified checks | **12 / 12 passed** (v2.3 routes, CSVs, dry-run guards) |
| Codebase Snapshot | Disk scan (Dec 26, 2026) | Lines & REST routes | **16,441 lines**, **57 REST endpoints** |

*Unverified / planned:* High-volume load benchmarks (e.g., 10k+ concurrent invoices, p95 latency, memory under multi-user traffic) have **not** yet been executed.

---

## Why Use This Project?

- **Explainable by default:** Every match score, exception, root cause, and risk signal includes structured evidence and recommended actions.
- **Safe without external keys:** Core matching, risk scoring, vendor intelligence, approvals, audit logs, CSV exports, and the 9-intent Finance Copilot work locally with zero external API keys required.
- **Honest guardrails:** Clearly distinguishes `anomaly_alert` from `confirmed_finding`, blocks critical invoices from bulk approval, prevents unapproved payment staging, and never fakes live ERP/bank connections.
- **Distinctive brand craft:** Built with the permanent **Cloud Dynasty** Celestial Sovereignty design system and accessible reduced-motion compliance.

---

## Roadmap

- [x] Migrate core matching, OCR, exception, and demo workflows to TypeScript / Express / React (`v2.0`)
- [x] Side-by-side document preview, multi-GR partial deliveries, cumulative invoicing, UoM/FX checks, root-cause analytics, and 11 risk signals (`v2.1`)
- [x] Vendor detail intelligence panel, approval delegation, bulk-approve guards, payment staging, overdue/30-day obligations, safe deterministic Copilot, and global Audit/Health (`v2.2`)
- [x] 7-role RBAC & SoD policy matrix, 12-adapter Integration Center, prompt-versioned AI Decision Log, Audit & Invoice CSV exports, and Cloud Dynasty Brand Architecture (`v2.3`)
- [ ] Modularize `server.ts` and `ExceptionQueueView.tsx` into smaller route/service/component files
- [ ] Add real user authentication, password hashing / OIDC SSO, server-side RBAC enforcement, and multi-tenant isolation
- [ ] Migrate local JSON state persistence (`data/matchpilot_state.json`) to PostgreSQL (transactional & indexed)
- [ ] Connect live ERP, email intake, cloud storage, e-signature, tax verification, and payment rail adapters with real credentials
- [ ] Add automated HTTP integration tests, E2E browser specs, and local raster OCR fallback for scanned TIFF/PNG/JPG documents

*Roadmap items represent planned priorities, not guaranteed delivery dates.*

---

## Frequently Asked Questions (FAQ)

**What is MATCHPILOT AP?**  
An exception-first Accounts Payable intelligence platform that pairs deterministic 3-way/4-way matching, fraud/anomaly signals, vendor intelligence, and workflow controls with optional Gemini AI assistance.

**Does it work without a Gemini API key?**  
Yes. When `GEMINI_API_KEY` is unset, all deterministic engines run normally and the Finance Copilot automatically switches to its grounded 9-intent safe query layer (`deterministic_query`). Live Gemini extraction, AI resolution drafts, and conversational AI synthesis require setting `GEMINI_API_KEY`.

**Does it execute real bank transfers or ERP syncs?**  
No. Payment release is strictly **staging-only** (`authorized_staging` / `held`). All 12 Integration Center adapters start honestly as `not_configured` and require real credentials and live connector implementations before making external calls.

**Is authentication / multi-tenancy enforced?**  
Not yet. The **Roles & Access** view defines the enterprise RBAC permission matrix and SoD rules as a policy blueprint (`auth_enforced: false`). Do not expose this runtime directly to untrusted multi-user internet traffic before adding real auth and tenant isolation.

**How do I install and run it?**  
Follow the [Installation](#-installation) and [How to Use](#-how-to-use) sections above (`npm install && npm run dev`).

---

## Contributing

Contributions, bug reports, documentation improvements, and focused feature PRs are welcome. (A dedicated `CONTRIBUTING.md` has not yet been added to the repository.)

1. Check existing issues and discussions on GitHub.
2. Fork the repository and create a focused branch.
3. Make changes and add or update tests in `tests/matching.test.ts`.
4. Run `npm test`, `npm run lint`, and `npm run build`.
5. Open a pull request with a clear summary of what changed and how it was verified.

---

## Issues and Feedback

Found a defect or want to suggest an enhancement?

- Search existing issues before opening a new one: `https://github.com/Vedrathod21/matchpilot-ap/issues`
- Include steps to reproduce, expected vs. actual behavior, Node.js version, and sanitized logs.
- Never post credentials, API keys, bank details, or private invoice data in public issues.

---

## License

No `LICENSE` file is currently present in this repository. Please contact the author before redistributing or granting reuse permissions until an explicit license file is added.

---

## Support

If this project is useful to you:
- Star the repository on GitHub.
- Fork it and experiment with your own matching policies or datasets.
- Report reproducible issues or share constructive feedback.

<div align="center">

**BUILD · EXPERIMENT · ITERATE · SHARE**

<sub>MATCHPILOT AP · Cloud Dynasty — Beyond Boundaries, Beyond Time</sub>

<p>
  <a href="#matchpilot-ap">Back to top</a>
</p>

</div>

---

## Author & Credits

**Rathod Ved Manishkumar**  
Independent technology enthusiast exploring AI, software development, automation, and open-source innovation.

- GitHub: https://github.com/Vedrathod21
- LinkedIn: https://www.linkedin.com/in/ved-rathod-583b6b37a/
- Email: `vedrathod2003@gmail.com`
- Blog: https://vedrathod2003.blogspot.com
- Instagram: https://www.instagram.com/vx_dyncarch_21/

### Acknowledgements
Built with open-source tooling including TypeScript, Node.js, Express, React, Vite, Tailwind CSS, Lucide Icons, `unpdf`, and optional Google GenAI SDK (`@google/genai`).

<!-- ========================= SEO & PUBLISHING NOTES ========================= -->
<!--
  Primary keyword: accounts payable automation
  Secondary keywords: 3-way matching, invoice exception management, AP fraud detection
  Technology keywords: TypeScript, Node.js, Express, React, Vite, Tailwind CSS
  Use-case keywords: invoice OCR review, vendor compliance management, finance copilot
-->