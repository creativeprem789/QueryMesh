<div align="center">

# QueryMesh

**Deterministic, Read-Only Text-to-SQL Analytics Platform with AST Guardrails & Dual-Role PostgreSQL Isolation**

[![Live App](https://img.shields.io/badge/Live_Demo-Vercel-10b981?style=for-the-badge&logo=vercel&logoColor=white)](https://query-mesh-rnqm.vercel.app)
[![Backend API](https://img.shields.io/badge/API-FastAPI-0f172a?style=for-the-badge&logo=fastapi&logoColor=10b981)](https://query-mesh-sigma.vercel.app/health)
[![Database](https://img.shields.io/badge/Database-Neon_Postgres-064e3b?style=for-the-badge&logo=postgresql&logoColor=white)](https://neon.tech)
[![Frontend](https://img.shields.io/badge/Frontend-React_+_Vite-0f172a?style=for-the-badge&logo=react&logoColor=61dafb)](./querymesh-ui)
[![LLM](https://img.shields.io/badge/LLM-Gemini_3.5_Flash_Lite-064e3b?style=for-the-badge&logo=google&logoColor=white)](https://ai.google.dev)

<p align="center">
  <a href="https://query-mesh-rnqm.vercel.app"><strong>Launch Live UI</strong></a> ·
  <a href="https://query-mesh-sigma.vercel.app/health">API Health</a> ·
  <a href="https://query-mesh-sigma.vercel.app/docs">Swagger Docs</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#verified-production-benchmarks--test-results">Benchmarks</a>
</p>

</div>

---

## Overview

**QueryMesh** converts natural language business questions into **verified, read-only SQL**, executes queries against PostgreSQL under a least-privilege database role, persists multi-turn conversation state, and automatically renders interactive charts, tabular results, CSV exports, and an auditable SQL & Security trace.

Instead of trusting LLM-generated SQL directly, QueryMesh enforces **defense-in-depth** across two independent security boundaries:
1. **Application Layer:** Deterministic AST validation enforces `SELECT`-only statements and automatic row-limit guardrails before any query reaches the database.
2. **Database Layer:** Analytical queries execute exclusively through an isolated read-only PostgreSQL role (`querymesh_ro`), separated from the metadata/audit writer (`neondb_owner`).

---

## Core Capabilities

| Capability | Implementation |
| :--- | :--- |
| **AST Read-Only Guardrail** | Parses generated SQL prior to execution; blocks DDL/DML mutations (`DROP`, `DELETE`, `UPDATE`, `INSERT`, multi-statements) and enforces bounded `LIMIT` caps (`100` / `500`). |
| **Dual-Role DB Isolation** | Splits database credentials into `READONLY_DB_URL` (`querymesh_ro`) for analytics execution and `METADATA_DB_URL` (`neondb_owner`) for conversation history and audit metadata. |
| **Multi-Turn Context Retention** | Loads prior turns from Neon Postgres (`app_meta`) so follow-up prompts (e.g., *"Break that down by payment method"*) inherit filters, metrics, and grain accurately. |
| **Auto-Visualization Engine** | Inspects returned column types and cardinality to select optimal views (`line` trends, grouped `bar` comparisons, data tables) with one-click CSV export. |
| **SQL & Security Inspector** | Live telemetry panel surfacing guardrail verdict (`SELECT-ONLY VERIFIED`, `AST: PASS`), active DB role, retry attempts, query latency, and exact executed SQL. |

---

## Architecture

```mermaid
flowchart TB
    classDef client fill:#0f172a,stroke:#10b981,stroke-width:1.5px,color:#f8fafc
    classDef api fill:#111827,stroke:#34d399,stroke-width:1.5px,color:#ecfdf5
    classDef gate fill:#064e3b,stroke:#10b981,stroke-width:2px,color:#ecfdf5
    classDef llm fill:#1e293b,stroke:#38bdf8,stroke-width:1.5px,color:#f0f9ff
    classDef dbRo fill:#052e16,stroke:#22c55e,stroke-width:1.5px,color:#dcfce7
    classDef dbMeta fill:#172554,stroke:#60a5fa,stroke-width:1.5px,color:#dbeafe
    classDef block fill:#450a0a,stroke:#f87171,stroke-width:1.5px,color:#fee2e2

    subgraph FE["Client Layer · querymesh-ui (React + TypeScript + Vite · Vercel Edge)"]
        UI["ChatPane · AnalyticsCanvas · IconRail<br/>Charts · Data Table · SQL & Security Inspector · CSV Export"]:::client
    end

    subgraph BE["API & Guardrail Pipeline · FastAPI (Python 3.12 · Vercel Serverless sin1)"]
        EP["POST /query · GET /schema · GET /conversations"]:::api
        CTX["Context & Schema Hydrator<br/>Schema Metadata + Multi-Turn History"]:::api
        GEN["SQL Generator Orchestrator<br/>sql_generator.py"]:::api
        AST{"AST Policy Gate<br/>SELECT-Only · Single Stmt · LIMIT Cap"}:::gate
        BLK["Fail-Closed Reject<br/>0 SQL Executed · Guardrail Report"]:::block
        VIZ["Result Formatter & Chart Spec<br/>Line / Grouped Bar / Table + Latency"]:::api
    end

    subgraph AI["Intelligence Layer"]
        GEM["Google GenAI API<br/>gemini-3.5-flash-lite"]:::llm
    end

    subgraph DB["Isolated Storage Layer · Neon Serverless PostgreSQL"]
        RO[("Analytics Pool · querymesh_ro<br/>Strictly Read-Only SELECT Role")]:::dbRo
        META[("Metadata & Audit Pool · neondb_owner<br/>app_meta · Conversation & Audit Logs")]:::dbMeta
    end

    UI -->|"HTTPS + Strict CORS Allowlist"| EP
    EP --> CTX
    CTX <-->|"Read Thread History"| META
    CTX --> GEN
    GEN <-->|"Schema + Turn Context -> SQL"| GEM
    GEN --> AST
    AST -->|"AST: FAIL / Policy Violation"| BLK
    BLK -->|"Guardrail Trace"| UI
    AST -->|"AST: PASS · SELECT-ONLY VERIFIED"| RO
    RO -->|"Bounded Rows (LIMIT 100/500)"| VIZ
    VIZ -.->|"Persist Turn & Audit Telemetry"| META
    VIZ -->|"JSON Payload + SQL + Metrics"| UI
```

### Execution Lifecycle

1. **Context Hydration:** On `POST /query`, FastAPI pulls live schema metadata and prior turns for the active `conversation_id` from `app_meta` via `neondb_owner`.
2. **SQL Synthesis:** `sql_generator.py` prompts `gemini-3.5-flash-lite` with schema constraints and conversational context to generate dialect-accurate PostgreSQL.
3. **Deterministic AST Verification:** The generated SQL passes through the AST guardrail. Non-read-only operations or malformed statements are rejected before touching the database (`ATTEMPTS: 0`).
4. **Least-Privilege Execution:** Verified SQL executes exclusively over `READONLY_DB_URL` (`querymesh_ro`) with row-limit enforcement, returning rows, execution latency, and chart recommendations.
5. **Audit Persistence:** Query metadata, generated SQL, and turn state are logged to `app_meta` to power follow-up questions and auditability.

---

## Verified Production Benchmarks & Test Results

All results below were measured end-to-end against the live production deployment (`https://query-mesh-rnqm.vercel.app` → `https://query-mesh-sigma.vercel.app` in Vercel `sin1` → Neon Serverless PostgreSQL).

### End-to-End Query Execution Runs

| Test Case | User Prompt | Context Mode | Guardrail Status | Active DB Role | Rows Returned | Auto-Selected View | DB Latency |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: | :---: |
| **T1 · Time-Series Aggregation** | *"Monthly paid revenue trend across orders"* | Single-turn (`Turn 1`) | `SELECT-ONLY VERIFIED` · `AST: PASS` | `querymesh_ro` | `6` | `line` (`LIMIT 100`) | **30.9 ms** |
| **T2 · Multi-Turn Drill-Down** | *"Break that down by payment method"* | Follow-up (`Turn 2`, inherited `status = 'paid'` & monthly grain) | `SELECT-ONLY VERIFIED` · `AST: PASS` | `querymesh_ro` | `24` (`4` methods × `6` months) | Grouped `bar` (`LIMIT 100`) | **32.4 ms** |
| **T3 · Upstream Fault Isolation** | Simulated/live LLM `503 UNAVAILABLE` spike | Multi-turn fault path | `POLICY: FAILED` · `0 SQL executed` | `querymesh_ro` | `0` | Guardrail Inspector | Fail-closed |

> **Multi-Turn Semantic Continuity (T1 → T2):** Without repeating *"monthly"*, *"paid"*, or *"revenue"* in Turn 2, QueryMesh resolved the conversational context from Neon `app_meta`, preserved `status = 'paid'`, segmented across all four payment channels (`bank_transfer`, `card`, `upi`, `wallet`), and automatically transitioned the canvas from a single-series line chart to a grouped bar chart in **32.4 ms**.

### Security & Infrastructure Verification Matrix

| Control Area | Verification Target | Result |
| :--- | :--- | :---: |
| **SQL Injection & Mutation Defense** | AST read-only validation rejects non-`SELECT` statements prior to DB handoff | Verified |
| **Privilege Separation** | Analytics engine executes strictly as `querymesh_ro`; write scope confined to `neondb_owner` (`app_meta`) | Verified |
| **CORS Origin Enforcement** | FastAPI `CORSMiddleware` restricted to explicit production & localhost origins (`CORS_ORIGINS`) | Verified |
| **API Endpoint Health** | `/health`, `/schema`, `/conversations`, `/query` verified live on Vercel Serverless (`sin1`) | Verified |
| **Serverless Bundle Hygiene** | `vercel.json` excludes `querymesh-ui/**`, `tests/**`, `benchmarks/**`, `docs/**`, and `scripts/**` from Python Lambda builds | Verified |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite, Tailwind CSS, Recharts |
| **Backend** | Python 3.12, FastAPI, Uvicorn, Pydantic |
| **LLM & Orchestration** | Google GenAI SDK (`google-genai`), `gemini-3.5-flash-lite` |
| **Database** | Neon Serverless PostgreSQL (Connection Pooling, Dual Roles) |
| **Deployment** | Vercel Monorepo (Serverless Python Backend in `sin1` + Static Vite Frontend) |

---

## Monorepo Structure

```text
QueryMesh/
├── app.py                              # Vercel ASGI entrypoint for FastAPI
├── vercel.json                         # Serverless region (sin1), maxDuration, bundle exclusions
├── src/
│   └── querymesh/
│       ├── api/
│       │   └── main.py                 # FastAPI routes (/health, /schema, /conversations, /query) & CORS
│       ├── pipeline/
│       │   └── query_runner.py         # End-to-end Text-to-SQL orchestration, AST gate & execution
│       └── llm/
│           └── sql_generator.py        # Gemini structured SQL generation pipeline
├── querymesh-ui/                       # Independent Vite + React frontend project
│   ├── index.html
│   ├── vite.config.ts
│   ├── package.json
│   └── src/
│       ├── App.tsx                     # Workspace layout & state coordination
│       ├── components/
│       │   ├── ChatPane.tsx            # Conversational prompt thread & guardrail badges
│       │   ├── AnalyticsCanvas.tsx     # Recharts visualizations, data table, SQL inspector & CSV export
│       │   └── IconRail.tsx            # Navigation & conversation sidebar
│       ├── lib/
│       │   └── api.ts                  # Typed Fetch client bound to VITE_API_BASE_URL
│       └── types/
│           └── api.ts                  # Shared API response & telemetry contracts
├── tests/                              # Automated guardrail & pipeline tests
├── benchmarks/                         # Evaluation scripts & benchmark artifacts
├── scripts/                            # Database seeding & utility scripts
└── docs/                               # Architecture notes & documentation
```

---

## API Reference

Base URL: `https://query-mesh-sigma.vercel.app`

| Method | Endpoint | Description |
| :---: | :--- | :--- |
| `GET` | `/health` | Service liveness check and database connectivity verification. |
| `GET` | `/schema` | Introspects available analytical tables and columns exposed to the SQL generator. |
| `GET` | `/conversations?limit=25` | Lists persisted conversation threads from `app_meta`. |
| `POST` | `/query` | Executes the full NL-to-SQL pipeline with AST validation, read-only execution, and telemetry. |

<details>
<summary><strong>Sample <code>POST /query</code> Request</strong></summary>

```bash
curl -X POST "[https://query-mesh-sigma.vercel.app/query](https://query-mesh-sigma.vercel.app/query)" \
  -H "Content-Type: application/json" \
  -d '{
    "question": "Monthly paid revenue trend across orders",
    "conversation_id": null
  }'
```

</details>

---

## Local Development

### Prerequisites
- Python 3.12+
- Node.js 20+
- Neon PostgreSQL instance (with `neondb_owner` and read-only `querymesh_ro` roles)
- Google Gemini API key

### 1. Clone & Configure Backend

```bash
git clone [https://github.com/creativeprem789/QueryMesh.git](https://github.com/creativeprem789/QueryMesh.git)
cd QueryMesh

python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS / Linux:
# source .venv/bin/activate

pip install -r requirements.txt
```

Create a `.env` file in the repository root:

```env
GEMINI_API_KEY=your_gemini_api_key
METADATA_DB_URL=postgresql://neondb_owner:<password>@<neon-host>/neondb?sslmode=require
READONLY_DB_URL=postgresql://querymesh_ro:<password>@<neon-host>/neondb?sslmode=require
CORS_ORIGINS=http://localhost:5173,[http://127.0.0.1:5173](http://127.0.0.1:5173)
```

Start the FastAPI server:

```bash
uvicorn app:app --reload --port 8000
```

### 2. Run the Frontend

```bash
cd querymesh-ui
npm install
```

Create `querymesh-ui/.env.local`:

```env
VITE_API_BASE_URL=[http://127.0.0.1:8000](http://127.0.0.1:8000)
```

Start the Vite dev server:

```bash
npm run dev
```

Open `http://localhost:5173`.

### 3. Run Tests

```bash
pytest tests/
```

---

## Production Deployment (Vercel Monorepo)

QueryMesh deploys as **two separate Vercel projects** from this single repository:

1. **Backend (`query-mesh`)**
   - **Root Directory:** `.` (repository root)
   - **Environment Variables:**
     - `GEMINI_API_KEY` *(Secret)*
     - `METADATA_DB_URL` *(Secret)*
     - `READONLY_DB_URL` *(Secret)*
     - `CORS_ORIGINS` *(Config)* → `https://<frontend-domain>.vercel.app,http://localhost:5173,http://127.0.0.1:5173` *(no trailing slash)*
2. **Frontend (`querymesh-ui`)**
   - **Root Directory:** `querymesh-ui` (Vite preset auto-detected)
   - **Environment Variables:**
     - `VITE_API_BASE_URL` *(Config)* → `https://<backend-domain>.vercel.app`

---

## Engineering Roadmap

- **Resilient LLM Failover:** Automatic fallback chain (`gemini-3.5-flash-lite` → `gemini-2.5-flash` → `gemini-2.5-flash-lite`) with CORS-preserving `HTTPException` responses during transient `503`/`429` spikes.
- **Chart Formatting Polish:** Automatic ISO-8601 tick formatting (`Jul 2026`, `Aug 2026`) on Recharts time-series axes.
- **Automated Regression Suite:** CI workflow running SQL accuracy and adversarial prompt-injection benchmarks on pull requests.

---

<div align="center">
Built by <a href="https://github.com/creativeprem789"><strong>Prem</strong></a> · Powered by FastAPI, React, Neon Postgres & Gemini
</div>
