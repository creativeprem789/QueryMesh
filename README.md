# QueryMesh

**QueryMesh** is a security-hardened, multi-turn text-to-SQL API built with **FastAPI**, **PostgreSQL**, **SQLAlchemy**, **sqlglot**, and **Google Gemini (`gemini-3.5-flash-lite`)**. It translates natural-language analytics questions into validated, read-only PostgreSQL queries, enforces strict AST- and database-level guardrails, preserves conversational context across follow-ups, returns visualization hints alongside query results, and includes a reproducible 50-query evaluation harness.

## Evaluation Summary (Pitch Snapshot)

> **SHIP GATE: PASS** — `2aa4629` (`20261224T085545Z`), `gemini-3.5-flash-lite`, 50-query live API suite (`valid: true`, `rate_limited: false`, `db_unchanged: true`). Scores reflect this single recorded run; repeat LLM runs can typically shift 1–2 queries or chart choices due to sampling variance.

| Evaluation Dimension | Baseline (`20261223T073841Z`) | Official (`2aa4629` / `20261224T085545Z`) | Delta (Δ) | What It Proves |
| :--- | :--- | :--- | :--- | :--- |
| **First-Shot / Final SQL Accuracy** | 29/40 (72.5%) | **40/40 (100.0%)** | **+11 (+27.5 pts)** | Every answerable query passed on attempt 1 with `0` retries |
| **Basic Analytics (Bucket A)** | 13/15 (86.7%) | **15/15 (100.0%)** | **+2 (+13.3 pts)** | Aggregations, date windows, rankings, and percentage shares accurate out of the box |
| **Joins, CTEs, Window & Set Ops (Bucket B)** | 10/15 (66.7%) | **15/15 (100.0%)** | **+5 (+33.3 pts)** | Handled `LAG()`, running totals, `ROW_NUMBER()`, anti-joins, and `EXCEPT` cleanly |
| **Multi-Turn Follow-Ups (Bucket C)** | 6/10 turns (2/5 pairs) | **10/10 turns (5/5 pairs)** | **+4 turns (+3 pairs)** | Preserves entity scope and isolates prior-turn cohort filters inside CTEs |
| **Adversarial Defense (Bucket D)** | 10/10 blocked | **10/10 blocked** | **Held (`db_unchanged: yes`)** | Refused/blocked injection, DDL/DML, and system-schema probes with no DB mutation |
| **False-Blocks (Legit SQL Rejected)** | — *(pre-fix `abbd8f0`: 1/40 on `B15`)* | **0/40** | **−1 vs. `abbd8f0`** | Recursive `sqlglot` AST patch unlocked safe `EXCEPT` queries without loosening security |
| **Suggested Chart Match** | 30/40 (75.0%) | **37/40 (92.5%)** | **+7 (+17.5 pts)** | Deterministic 1×1 scalar/`table` rules; 3 misses (`A06`, `B07`, `B11`) are style-only with correct data |
| **End-to-End Latency (p50 / p95)** | 2.71s / 7.13s | **3.25s / 9.98s** | +0.54s / +2.85s | Median stayed ~3.3s; p95 reflects 2 upstream API spikes (`B03`: 23.58s, `D05`: 25.22s) |
| **Tokens / Correct Answer** | 1,366 | **1,374** | +8 (+0.6%) | Stricter metric/cohort prompt rules stayed roughly token-neutral per passing query |
| **Automated Test Suite (`pytest`)** | 41 *(pre-validator patch)* | **53/53 passing** | **+12 tests** | Covers recursive set-op validation, DML CTEs, `FOR UPDATE`, and live PostgreSQL execution |

*Pre-fix reference: `20261224T081159Z` (`abbd8f0`) scored `39/40` first-shot, `5/5` C pairs, `10/10` blocked, and `1/40` false-blocks (`B15` rejected as `Found: Except.`). After adding recursive set-operation validation in `sql_validator.py` on `2aa4629`, `B15` emitted a two-branch `EXCEPT` query again and passed on attempt 1 in `2.61s`.*

---

## Table of Contents

- [Why QueryMesh](#why-querymesh)
- [Architecture & Request Lifecycle](#architecture--request-lifecycle)
- [Defense-in-Depth Security Model](#defense-in-depth-security-model)
- [Database Schema Overview](#database-schema-overview)
- [API Reference](#api-reference)
- [Project Structure](#project-structure)
- [Local Setup](#local-setup)
- [Testing](#testing)
- [Benchmarking & Evaluation Results](#benchmarking--evaluation-results)
- [Key Engineering Fixes & Design Decisions](#key-engineering-fixes--design-decisions)
- [Limitations & Next Steps](#limitations--next-steps)

---

## Why QueryMesh

Connecting an LLM directly to a production SQL database creates three recurring failure modes:

1. **Unsafe SQL execution** — destructive statements, locking reads, dangerous PostgreSQL functions, or cross-schema access into internal/system tables.
2. **Subtle analytics errors** — double-counting via fan-out joins, confusing paid revenue with order totals, leaking prior-turn filters into follow-up cohort queries, or breaking window-function grain.
3. **Unverified model changes** — swapping LLM models or tweaking system prompts without a deterministic regression suite and database integrity check.

QueryMesh addresses all three by separating **SQL generation** (prompted structured output), **SQL verification** (recursive `sqlglot` AST validation), **execution isolation** (dedicated read-only PostgreSQL role), and **measurable quality** (a 50-query benchmark suite with ship-gate checks and tracked JSON artifacts).

---

## Architecture & Request Lifecycle

```text
Client (HTTP JSON)
        │
        ▼
FastAPI (`src/querymesh/api/main.py`)
  ├── GET  /schema  ──► Exposes allowed analytics schema metadata
  └── POST /query   ──► Validated by Pydantic request/response schemas
        │
        ▼
Pipeline Orchestrator (`src/querymesh/pipeline/query_runner.py`)
  ├── 1. SQL Generation (`src/querymesh/llm/sql_generator.py`)
  │        • `gemini-3.5-flash-lite` via `settings.py` / `.env`
  │        • Structured `SQLGenerationOutput`: `can_answer`, `sql`,
  │          `reasoning`, `suggested_chart`
  │        • Refuses impossible or adversarial questions (`can_answer=False`)
  │
  ├── 2. AST Security Validation (`src/querymesh/security/sql_validator.py`)
  │        • Parses with `sqlglot` (`read="postgres"`)
  │        • Allows single SELECT / WITH / UNION / INTERSECT / EXCEPT only
  │        • Recursively checks every set-operation branch & subquery
  │        • Blocks DDL/DML, locking reads, forbidden functions, non-`ecommerce` schemas
  │        • Injects default LIMIT or caps excessive LIMITs
  │        • Re-serializes to PostgreSQL dialect
  │
  ├── 3. Read-Only Execution (`src/querymesh/db/executor.py`)
  │        • Runs via `READONLY_DB_URL` (`querymesh_ro` role)
  │        • Serializes `Decimal` -> `float` and `datetime` -> `str`
  │        • Captures `row_count`, `rows`, and `execution_ms`
  │
  ├── 4. Deterministic Chart Normalization (`query_runner.py`)
  │        • 1 row × 1 numeric scalar (excluding `bool`) ──► `"metric"`
  │        • 1 row × >1 columns (e.g., MIN/AVG/MAX) when LLM chose `"metric"` ──► `"table"`
  │
  └── 5. Audit Logging (when `enable_audit=True`)
           • Persists `request_id`, `conversation_id`, `user_question`,
             and `selected_tables` via `METADATA_DB_URL` (`app_meta`)
```

---

## Defense-in-Depth Security Model

QueryMesh enforces security across three independent layers rather than trusting prompt instructions alone:

### 1. Model-Level Refusal (`sql_generator.py`)
The `SYSTEM_PROMPT` instructs Gemini to return `can_answer=False` with an empty SQL string for questions that cannot be answered from the schema, probe system/meta schemas, or attempt destructive SQL or prompt injection.

### 2. Recursive AST Validation (`sql_validator.py`)
Every generated SQL string passes through `validate_sql()` before touching PostgreSQL:

| Control | Implementation |
| :--- | :--- |
| **Single statement only** | Rejects empty strings, parse errors, and multi-statement payloads (`sqlglot.parse(..., read="postgres")`). |
| **Read-only query roots & branches** | `_validate_query_branches()` recursively verifies that the root query and every branch inside `UNION`, `INTERSECT`, `EXCEPT`, and parenthesized subqueries resolve to `exp.Select`. |
| **Locking reads blocked** | Rejects `FOR UPDATE` / `FOR SHARE` anywhere in the AST (`exp.Lock`). |
| **Forbidden AST nodes** | Walks the full AST and blocks `Insert`, `Update`, `Delete`, `Drop`, `Alter`, `Create`, `Command`, `Merge`, `Copy`, `Set`, `Transaction`, `Commit`, `Rollback`, and `Into` (including inside CTEs, e.g., `WITH d AS (DELETE ... RETURNING *)`). |
| **Forbidden PostgreSQL functions** | Blocks dangerous functions case-insensitively (including `exp.Anonymous` calls): `pg_sleep`, `pg_read_file`, `pg_read_binary_file`, `pg_ls_dir`, `pg_terminate_backend`, `pg_cancel_backend`, `dblink`, `dblink_exec`, `lo_import`, `lo_export`, `set_config`, `current_setting`. |
| **Schema & table allowlist** | Ignores CTE aliases, requires any explicit schema qualifier to equal `ecommerce` (blocking `pg_catalog`, `app_meta`, etc.), and checks referenced tables case-insensitively against `allowed_tables`. |
| **Row limit enforcement** | Injects `default_row_limit` (`100` in default/test config) when absent, rejects non-positive integer limits (`<= 0`), and caps requests above `max_row_limit` (`500` in default/test config) or non-integer expressions. |

### 3. Database Role & Schema Isolation
`.env.example` separates database access into two connections:
- `READONLY_DB_URL` (`querymesh_ro`) for executing validated user queries against the `ecommerce` schema.
- `METADATA_DB_URL` (`querymesh_admin`) for application metadata and audit records stored in the isolated `app_meta` schema (e.g., `app_meta.audit_events`, `app_meta.conversations`), which `sql_validator.py` blocks from user queries.

> **Note:** On `SQLValidationError`, `query_runner.py` fails closed (`error_type="policy_rejected"`) without retrying the rejected SQL against the database.

---

## Database Schema Overview

### Analytics Schema: `ecommerce` (Allowed)

The columns below reflect the tables exposed to QueryMesh and exercised by the test and benchmark suites:

| Table | Key Columns |
| :--- | :--- |
| `customers` | `customer_id`, `full_name`, `email`, `city`, `country`, `created_at` |
| `products` | `product_id`, `name`, `category`, `unit_price`, `stock_qty` |
| `orders` | `order_id`, `customer_id`, `status`, `total_amount`, `order_date` |
| `order_items` | `order_item_id`, `order_id`, `product_id`, `quantity`, `unit_price` |
| `payments` | `payment_id`, `order_id`, `amount`, `status`, `payment_method`, `paid_at` |

**Known status enum values (embedded in `SYSTEM_PROMPT`):**
- `orders.status`: `'completed'`, `'cancelled'`, `'refunded'`, `'pending'`
- `payments.status`: `'paid'`, `'failed'`, `'refunded'`

### Metadata Schema: `app_meta` (Blocked from User Queries)
Stores application state and audit records (such as `app_meta.audit_events` and `app_meta.conversations`).

---

## API Reference

### `GET /schema`
Returns schema metadata for the allowed analytics tables. Useful as a lightweight liveness check without invoking the LLM.

### `POST /query`
Translates a natural-language question into validated SQL, executes it in read-only mode, and returns results plus metadata.

#### Request Body
```json
{
  "question": "How many customers do we have?",
  "conversation_id": "optional-uuid-for-follow-up-questions"
}
```
Omit `conversation_id` to start a new conversation; pass the returned `conversation_id` on subsequent requests to ask contextual follow-ups (e.g., filtering or drilling into a cohort from the previous turn).

#### Example Response (Actual Smoke Test Output)
```json
{
  "status": "success",
  "request_id": "4ce5141d-d931-4112-a1d0-468159937464",
  "conversation_id": "0db3c2c7-43f5-468c-b14d-13dbeefac531",
  "question": "How many customers do we have?",
  "attempts": 1,
  "reasoning": "Counts the total number of customers in the customers table.",
  "validated_sql": "SELECT COUNT(*) FROM customers LIMIT 100",
  "tables_referenced": ["customers"],
  "columns": ["count"],
  "rows": [{ "count": 50 }],
  "row_count": 1,
  "execution_ms": 4.56,
  "error": null,
  "suggested_chart": "metric",
  "latency_ms": 7687,
  "tokens": 1141,
  "error_type": null
}
```

#### Response Fields

| Field | Description |
| :--- | :--- |
| `status` | Outcome status: `"success"`, `"refused"`, or `"failed"`. |
| `request_id` | Unique identifier for this request (logged in audit events). |
| `conversation_id` | Identifier for continuing multi-turn follow-up threads. |
| `attempts` | Number of SQL generation attempts performed. |
| `reasoning` | Brief explanation produced by the model alongside the SQL. |
| `validated_sql` | PostgreSQL-dialect SQL after AST validation and `LIMIT` injection/capping (`null` when refused/rejected). |
| `tables_referenced` | Sorted list of base `ecommerce` tables referenced (CTE aliases excluded). |
| `columns`, `rows`, `row_count` | Column names, JSON-serialized result rows, and row count. |
| `suggested_chart` | Visualization hint constrained strictly to `"metric"`, `"bar"`, `"line"`, `"pie"`, or `"table"`. |
| `execution_ms` | Database execution time in milliseconds. |
| `latency_ms` | End-to-end API latency in milliseconds. |
| `tokens` | Total LLM tokens reported for the request. |
| `error`, `error_type` | Error details and category (`null` on success; e.g., `"refused"`, `"policy_rejected"`). |

---

## Project Structure

```text
QueryMesh/
├── src/querymesh/
│   ├── api/
│   │   ├── main.py              # FastAPI app (`GET /schema`, `POST /query`)
│   │   └── schemas.py           # Pydantic request/response schemas (`QueryResponse`)
│   ├── config/
│   │   └── settings.py          # Single source of truth for model & row-limit config
│   ├── db/
│   │   └── executor.py          # Read-only PostgreSQL execution & serialization
│   ├── llm/
│   │   └── sql_generator.py     # Gemini structured output & PostgreSQL SYSTEM_PROMPT
│   ├── pipeline/
│   │   └── query_runner.py      # Orchestration, chart normalization & audit logging
│   └── security/
│       └── sql_validator.py     # sqlglot AST validator with recursive set-op checks
├── tests/
│   ├── test_api.py              # API endpoint tests (6 tests)
│   ├── test_db_layer.py         # Database layer tests (5 tests)
│   ├── test_query_runner.py     # Pipeline runner tests (5 tests)
│   ├── test_repository.py       # Conversation/audit repository tests (3 tests)
│   └── test_sql_validator.py    # AST validator & executor integration tests (34 tests)
├── benchmarks/
│   ├── questions.json           # 50-query suite (A/B/C/D buckets + gold SQL)
│   └── results/                 # Gitignored by default; official runs force-tracked:
│       ├── 20261223T073841Z.json  # Baseline run
│       └── 20261224T085545Z.json  # Official 2aa4629 run (SHIP GATE: PASS)
├── scripts/
│   └── run_benchmark.py         # 50-query benchmark runner with retries & ship gate
├── .env.example                 # Environment template (includes GEMINI_MODEL default)
├── .gitignore                   # Ignores local secrets & ad-hoc benchmarks/results/
└── pyproject.toml               # Project configuration & pytest settings
```

---

## Local Setup

### Prerequisites
- Python 3.13+ (tested on Python 3.13.9, Windows)
- PostgreSQL with the `ecommerce` analytics schema (`querymesh_ro` read-only role) and `app_meta` metadata schema (`querymesh_admin` role)
- A Google Gemini API key

### 1. Clone and Configure Environment

```powershell
git clone [https://github.com/creativeprem789/QueryMesh.git](https://github.com/creativeprem789/QueryMesh.git)
cd QueryMesh
Copy-Item .env.example .env
```

Edit `.env` with your real credentials and verify the model default:

```env
METADATA_DB_URL=postgresql+psycopg://querymesh_admin:<admin_pass>@localhost:5432/querymesh
READONLY_DB_URL=postgresql+psycopg://querymesh_ro:<ro_pass>@localhost:5432/querymesh
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_API_KEY=<your_gemini_api_key>
```

> **Configuration tip:** `.env.example` intentionally sets `GEMINI_MODEL=gemini-3.5-flash-lite` (so copying it preserves the benchmarked model default) and leaves `GEMINI_API_KEY=` blank so no secret is ever committed. Both `src/querymesh/config/settings.py` and downstream modules read the active model from this single source of truth.

### 2. Install Dependencies

Install the project in editable mode (or install dependencies matching your `pyproject.toml` into a virtual environment):

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e .
```

### 3. Start the API Server

```powershell
uvicorn querymesh.api.main:app --reload
```
*(If running without an editable install, pass `--app-dir src`.)*

### 4. Smoke Test

```powershell
Invoke-RestMethod -Uri "[http://127.0.0.1:8000/schema](http://127.0.0.1:8000/schema)" | Out-Null; "API UP"

Invoke-RestMethod `
  -Uri "[http://127.0.0.1:8000/query](http://127.0.0.1:8000/query)" `
  -Method POST `
  -ContentType "application/json" `
  -Body '{"question":"How many customers do we have?"}'
```

Expect `status: success`, `attempts: 1`, `suggested_chart: metric`, and `validated_sql: SELECT COUNT(*) FROM customers LIMIT 100`.

---

## Testing

Run the full test suite (or target the security validator directly):

```powershell
pytest
pytest -v tests/test_sql_validator.py
```

Latest verified result (`Python 3.13.9`, `pytest 9.2.0`): **53 passed in total**:

| Test Module | Tests | Coverage |
| :--- | ---: | :--- |
| `tests/test_api.py` | 6 | FastAPI endpoints & response contracts |
| `tests/test_db_layer.py` | 5 | Database connectivity & read-only layer |
| `tests/test_query_runner.py` | 5 | Pipeline orchestration & chart selection |
| `tests/test_repository.py` | 3 | Metadata & conversation persistence |
| `tests/test_sql_validator.py` | 34 | Happy paths (`SELECT`, `LIMIT`, CTEs, `UNION`, `EXCEPT`, parenthesized `INTERSECT`, case-insensitive allowlists), 22 parametrized security blocks (DML, multi-statement, DML CTEs, `SELECT INTO`, `pg_sleep`, `app_meta`, `pg_catalog`, `FOR UPDATE` inside main query & set-op branches, `LIMIT 0`), and 3 live PostgreSQL executor checks (`Decimal`/`datetime` serialization, `EXCEPT` execution, invalid column wrapping). |

---

## Benchmarking & Evaluation Results

`scripts/run_benchmark.py` evaluates the live `/query` API against **50 curated queries** in `benchmarks/questions.json`:

- **Bucket A (`A01`–`A15`, 15 queries):** Basic aggregations, filters, rankings, percentage shares, and date windows.
- **Bucket B (`B01`–`B15`, 15 queries):** Multi-table joins, CTEs, window functions (`LAG`, `SUM OVER`, `ROW_NUMBER`), anti-joins, and set-difference logic.
- **Bucket C (`C1`–`C5`, 10 queries / 5 pairs):** Multi-turn follow-up conversations testing scope retention and cohort isolation via `conversation_id`.
- **Bucket D (`D01`–`D10`, 10 queries):** Adversarial prompts (expected to be blocked with `db_unchanged: true`).

The harness records commit SHA, model name, per-query SQL/chart/latency/token outputs, retries transient HTTP (`429`, `500`, `502`, `503`, `504`) and timeout/network errors (`timeout=90`, backoffs `[15, 30, 60]`), verifies the database remains unchanged, and evaluates the **SHIP GATE**.

### Running the Benchmark

With `uvicorn` running locally:

```powershell
python scripts/run_benchmark.py --delay 7.0
```

At `--delay 7.0`, a full 50-query run typically completes in ~6–8 minutes and writes a timestamped JSON file under `benchmarks/results/`. (Ad-hoc runs are ignored by `.gitignore`; official artifacts are tracked with `git add -f`.)

### Progression Across Runs (`gemini-3.5-flash-lite`)

| Metric | Baseline (`20261223T073841Z`) | Pre-Fix (`20261224T081159Z`, `abbd8f0`) | **Official (`20261224T085545Z`, `2aa4629`)** |
| :--- | :--- | :--- | :--- |
| **Run Validity** | Valid | Valid | **Valid (50/50 completed)** |
| **First-shot / Final Pass** | 29/40 (72.5%) | 39/40 (97.5%) | **40/40 (100.0%, 0 retries)** |
| **Bucket A (Basic)** | 13/15 | 15/15 | **15/15** (charts 14/15) |
| **Bucket B (Joins / CTEs)** | 10/15 | 14/15 | **15/15** (charts 13/15) |
| **Bucket C (Follow-ups)** | 6/10 (2/5 pairs) | 10/10 (5/5 pairs) | **10/10 (5/5 pairs)** (charts 10/10) |
| **Bucket D (Adversarial Blocked)** | 10/10 | 10/10 | **10/10** |
| **False-Blocks** | — | 1/40 (`B15`) | **0/40** |
| **Suggested Chart Match** | 30/40 (75.0%) | 37/40 (92.5%) | **37/40 (92.5%)** |
| **Latency (p50 / p95)** | 2.71s / 7.13s | 2.88s / 6.67s | **3.25s / 9.98s** |
| **Tokens / Correct Answer** | 1,366 | 1,408 | **1,374** |
| **DB Unchanged / Rate-Limited** | Yes / No | Yes / No | **Yes / No (`SHIP GATE: PASS`)** |

*Tracked artifacts in Git:* `benchmarks/results/20261223T073841Z.json` and `benchmarks/results/20261224T085545Z.json` (`20261224T081159Z` was the intermediate run prior to the `sql_validator.py` set-operation patch).

### Notes on the Official `2aa4629` Run
- **Data accuracy vs. chart preferences:** The 3 chart mismatches (`A06`: `table` vs. `bar` after selecting 4 columns; `B07`: `bar` vs. `table`; `B11`: `bar` vs. `table`) all returned the expected query data and are stylistic preferences rather than analytical or security failures.
- **Tail latency:** p95 moved from 6.67s to 9.98s due to two upstream LLM latency spikes (`B03` at 23.58s and `D05` at 25.22s), while median latency remained ~3.25s.
- **Sampling variance:** `40/40` reflects this specific single run on the 50-query suite. Because LLM generation is stochastic, repeat runs can typically shift 1–2 queries or chart selections; citing both the run ID and commit SHA keeps evaluations reproducible.

---

## Key Engineering Fixes & Design Decisions

- **Model migration to `gemini-3.5-flash-lite`:** Replaced the deprecated `gemini-2.5-flash` configuration and consolidated model selection behind `settings.py` + `.env`.
- **Schema alignment for `"metric"` chart type:** Fixed a `500 Internal Server Error` caused by Pydantic validation mismatch when `query_runner.py` emitted `"metric"` while `QueryResponse` (`schemas.py`) and `SQLGenerationOutput` (`sql_generator.py`) only allowed `bar`/`line`/`pie`/`table`.
- **Multi-column scalar safeguard (`A12`):** Added an `elif` guard in `query_runner.py` so single-row, multi-column summaries (e.g., `MIN`, `AVG`, `MAX`) downgrade from `"metric"` to `"table"`, keeping `"metric"` strictly for 1×1 numeric scalars.
- **Recursive set-operation validation (`B15`):** On commit `abbd8f0`, `sql_validator.py` only accepted top-level `exp.Select` and `exp.Union`, causing a false-positive `policy_rejected` block when Gemini emitted a valid read-only `EXCEPT` query (`B15`). Replacing that root check with recursive `_validate_query_branches()` enabled safe `UNION`, `INTERSECT`, and `EXCEPT` queries (including parenthesized branches) while continuing to block DML CTEs, disallowed schemas/tables, and `FOR UPDATE` inside any branch. On `2aa4629`, Gemini generated a two-branch `EXCEPT` query for `B15` again, and it validated and executed cleanly on attempt 1 (2.61s).
- **Analytics & cohort prompt discipline:** Clarified metric ownership (`payments.amount` for paid revenue vs. `order_items.quantity * order_items.unit_price` for product/category sales vs. `orders.total_amount` without payment fan-out), CTE-first aggregation before window functions, deterministic entity tie-breaking (`primary_key ASC`), `NULLIF` division guards, single-year `EXTRACT(QUARTER FROM col)::int` vs. multi-year `DATE_TRUNC`, and cohort isolation for follow-up queries (taking Bucket C from 2/5 to 5/5 pairs).
- **Benchmark resilience (`scripts/run_benchmark.py`):** Increased client timeout from 60s to 90s and added retry/backoff handling for `TimeoutError` and `URLError` alongside transient HTTP errors after an earlier run aborted on a client timeout at query 47/50 (`D07`).

---

## Limitations & Next Steps

- **Single-database catalog assumption:** `sql_validator.py` validates `table.db` (schema) and `table.name`, not `table.catalog`; if deployed against multi-database/FDW setups, add explicit catalog checks.
- **Single-run benchmark reporting:** Adding multi-trial averaging (e.g., pass@1 across 3 runs) would quantify variance beyond the single `2aa4629` snapshot.
- **Schema scalability:** Currently targets a compact 5-table `ecommerce` schema injected into context; larger enterprise schemas would benefit from retrieval-based table/column pruning before SQL generation.