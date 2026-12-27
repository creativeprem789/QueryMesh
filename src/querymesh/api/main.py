from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
import os
from querymesh.api.schemas import (
    AuditEventSummary,
    ConversationSummary,
    HistoryTurn,
    QueryRequest,
    QueryResponse,
    SchemaResponse,
)
from querymesh.db.introspection import format_schema_for_prompt, introspect_schema
from querymesh.db.repository import (
    get_conversation_history,
    list_audit_events,
    list_conversations,
)
from querymesh.llm.sql_generator import GeminiSQLGenerator
from querymesh.pipeline.query_runner import SQLGeneratorProtocol, run_text_to_sql

app = FastAPI(
    title="QueryMesh API",
    description="Production-grade Text-to-SQL analytics backend with AST security guardrails.",
    version="0.1.0",
)

_raw_origins = os.getenv(
    "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
)
ALLOWED_ORIGINS = [o.strip().rstrip("/") for o in _raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/", tags=["System"])
def root() -> dict[str, str]:
    return {"service": "querymesh", "docs": "/docs", "health": "/health"}

def get_sql_generator() -> SQLGeneratorProtocol:
    return GeminiSQLGenerator()


@app.get("/health", tags=["System"])
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "querymesh"}


@app.get("/schema", response_model=SchemaResponse, tags=["Schema"])
def get_schema() -> SchemaResponse:
    tables = introspect_schema()
    return SchemaResponse(
        schema_name="ecommerce",
        tables=tables,
        formatted_context=format_schema_for_prompt(tables),
    )


@app.get("/conversations", response_model=list[ConversationSummary], tags=["History"])
def get_conversations(limit: int = 20) -> list[ConversationSummary]:
    rows = list_conversations(limit=limit)
    return [ConversationSummary(**row) for row in rows]


@app.get(
    "/conversations/{conversation_id}/history",
    response_model=list[HistoryTurn],
    tags=["History"],
)
def get_history(conversation_id: str, limit: int = 10) -> list[HistoryTurn]:
    turns = get_conversation_history(conversation_id=conversation_id, limit=limit)
    return [HistoryTurn(**t) for t in turns]


@app.post("/query", response_model=QueryResponse, tags=["Analytics"])
def execute_query(
    payload: QueryRequest,
    generator: SQLGeneratorProtocol = Depends(get_sql_generator),
) -> QueryResponse:
    result = run_text_to_sql(
        question=payload.question,
        generator=generator,
        conversation_id=payload.conversation_id,
    )
    return QueryResponse(
        status=result.status,
        request_id=result.request_id,
        conversation_id=result.conversation_id,
        question=result.question,
        attempts=result.attempts,
        reasoning=result.reasoning,
        suggested_chart=result.suggested_chart,
        validated_sql=result.validated_sql,
        tables_referenced=(
            result.validation.tables_referenced if result.validation else []
        ),
        columns=result.execution.columns if result.execution else [],
        rows=result.execution.rows if result.execution else [],
        row_count=result.execution.row_count if result.execution else 0,
        execution_ms=result.execution.execution_ms if result.execution else None,
        latency_ms=result.latency_ms,
        tokens=result.tokens,
        error_type=result.error_type,
        error=result.error,
    )
    
@app.get("/audit", response_model=list[AuditEventSummary], tags=["Observability"])
def get_audit_logs(limit: int = 50) -> list[AuditEventSummary]:
    events = list_audit_events(limit=limit)
    return [AuditEventSummary(**e) for e in events]