# QueryMesh — v1.0 Specification

## 1. Core Scope & User Stories

**Product Definition:** QueryMesh lets business users and AI clients ask questions about a PostgreSQL database in natural language. It grounds requests in the database schema and business definitions, resolves ambiguity, generates and validates SQL, executes it with read-only permissions, explains results, and exposes the exact same capabilities through MCP.

**Target Users:** Business analysts, operations teams, developers, and AI-agent builders.

### MVP Boundaries
* **Build in v1:** PostgreSQL support (synthetic e-commerce dataset), schema discovery and relationships, natural-language SQL + clarification, SQL AST validation + read-only execution, REST API + MCP server backed by shared application services, and benchmark/audit records.
* **Defer until later:** MySQL and other database engines, automatic discovery of every business rule, `INSERT`/`UPDATE`/`DELETE` or unrestricted SQL, complex multi-agent workflows, multiple MCP transports, advanced enterprise federation, and continuous autonomous retraining.

### Core User Stories & Acceptance Criteria
1. **Verified Analytics Query (First Vertical Slice):** As a business analyst, I ask *"How many orders were placed last month?"* so I get an accurate answer without writing SQL.
   * *Acceptance:* Retrieves only the relevant schema, generates a PostgreSQL `SELECT` query, validates it via SQLGlot, executes it through a read-only role, returns the result + explanation, and records an audit event.
2. **Ambiguity Resolution:** As an operations user, I ask an underspecified question (e.g., *"What were our top sales?"*) so the system does not guess the wrong metric or timeframe.
   * *Acceptance:* The intent layer detects missing metric/dimension/timeframe definitions and returns a targeted clarification prompt before generating SQL.
3. **Unsafe Query Rejection:** As a security-conscious admin, I want any destructive, unauthorized, or malformed SQL attempt blocked before it touches the database.
   * *Acceptance:* DDL, DML, multi-statement payloads, and unauthorized table requests are rejected at the AST/policy layer and logged in the audit trail.
4. **Controlled AI Agent Access (MCP):** As an AI-agent developer, I connect an MCP client to inspect schemas and run safe read-only queries.
   * *Acceptance:* MCP exposes narrow, validated tools that invoke the exact same shared application services, policies, and audit logging as the REST API.

---

## 2. Database Isolation (2 Separate Responsibilities)

The database being queried is treated as untrusted, sensitive business data. Application metadata must never be reachable by the query execution engine.

| Schema / Store | What It Contains | Isolation & Security Rule |
| :--- | :--- | :--- |
| **`ecommerce`** *(Business Data)* | Synthetic e-commerce tables: `customers`, `products`, `orders`, `order_items`, `payments`. | Accessed via a **dedicated read-only PostgreSQL role** with `SELECT`-only privileges on explicitly allowed schemas/tables, using a **separate connection string**. |
| **`app_meta`** *(QueryMesh Metadata)* | Users/workspaces, connection references, semantic definitions, conversations, query runs, audit events, and evaluation cases. | Isolated from the read-only business role. **Never store raw passwords** in ordinary application tables; use environment secrets (`.env` locally, deployment secrets in production). |

---

## 3. API & MCP Contracts

**Architectural Rule (Shared Core):** Do not implement separate SQL-generation or validation logic for REST and MCP. Both interfaces are thin adapters calling the **same shared application services** (intent, schema retrieval, LLM adapter, SQL AST/policy check, read-only execution, and audit logging).

### REST API Endpoints
* `GET /health` — Application health check. Returns service status only; never leaks secrets or internal database details.
* `GET /v1/schema` — Returns only permitted schema metadata (table names, column names, types, foreign-key relationships, and approved business definitions).
* `POST /v1/queries` — Accepts a natural-language question (and optional conversation ID). Returns either:
  * A **clarification prompt** (when intent/metric/timeframe is ambiguous), or
  * A **validated query result** (generated SQL, result rows, plain-English explanation, and request/audit ID).

### MCP Server Tools (Narrowly Scoped)
* `list_tables` — List permitted tables in the configured schema.
* `get_table_schema` — Inspect columns, types, and foreign keys for an allowed table.
* `search_business_metrics` — Look up approved business definitions in the semantic catalog.
* `preview_sql` — Generate and AST-validate SQL without executing it.
* `execute_readonly_query` — Run a validated, policy-approved read-only query within timeout and row limits.
* `explain_query_result` — Return a natural-language explanation of the query output.

---

## 4. Threat Model (Top 5 Attacks & Layered Mitigations)

**Hard Security Premise:** The LLM only *proposes* a query; the application and database permissions *decide* whether it may run. A prompt instruction like *"only generate safe SQL"* is **not** a security control.

| # | Threat / Attack Vector | How QueryMesh Blocks It (Defense-in-Depth) |
| :--- | :--- | :--- |
| **1** | **Destructive SQL & Injection** (DDL/DML like `DROP`/`DELETE`, writable CTEs, multi-statement payloads, or malformed SQL) | **Layer 1 (App):** SQLGlot parses SQL into an AST and allows only approved read-only statement forms. **Layer 2 (DB):** Dedicated `SELECT`-only PostgreSQL role. |
| **2** | **Unauthorized Data Access** (Querying `app_meta` or restricted tables/columns) | **Layer 1 (App):** Explicit table/column allowlists and authorization checked before execution. **Layer 2 (DB):** Read-only role granted `SELECT` only on permitted `ecommerce` tables. |
| **3** | **Resource Exhaustion / DoS** (Expensive cross-joins, `pg_sleep`, or returning millions of rows) | **Execution Limits:** Enforce PostgreSQL `statement_timeout`, strict row limits, response-size limits, per-request deadlines, and read-only transactions. |
| **4** | **SSRF & Secret / Data Leakage** (Pointing the app at internal hosts, committing credentials, or logging sensitive rows) | **Connection & Secret Safety:** One trusted DB via environment variables (no user-supplied URLs in MVP). Keys in `.env` (gitignored) / cloud secrets. Audit logs record request ID, tables, normalized SQL, policy decision, status, and timing—**never sensitive row contents**. |
| **5** | **Unrestricted MCP Tool Abuse** (AI agent attempting arbitrary SQL execution or passing malicious arguments) | **MCP Safeguards:** Never expose an unrestricted `execute_sql` tool. Expose only narrow tools, validate all arguments, and authorize every call through the shared service layer. |