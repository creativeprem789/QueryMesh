from typing import Any, Literal
from pydantic import BaseModel, Field

class QueryRequest(BaseModel):
    question: str = Field(
        ...,
        min_length=2,
        max_length=1000,
        description="Natural-language analytics question.",
        
    )
    conversation_id: str | None = Field(
        default=None,
        description="Optional conversation UUID for multi-turn follow-up queries."
    )
    
class QueryResponse(BaseModel):
    status: Literal["success", "refused", "failed"]
    request_id: str | None = None
    conversation_id: str | None = None
    question: str
    attempts: int
    reasoning: str
    validated_sql: str | None = None
    tables_referenced: list[str] = Field(default_factory=list)
    columns: list[str] = Field(default_factory=list)
    rows: list[dict[str, Any]] = Field(default_factory=list)
    row_count: int = 0
    execution_ms: float | None = None
    error: str | None = None
    suggested_chart: Literal["metric", "bar", "line", "pie", "table"] = "table"
    latency_ms: int | None = None
    tokens: int = 0
    error_type: str | None = None


class ConversationSummary(BaseModel):
    conversation_id: str
    created_at: str | None = None
    updated_at: str | None = None
    title: str


class HistoryTurn(BaseModel):
    question: str
    sql: str


class SchemaResponse(BaseModel):
    schema_name: str
    tables: dict[str, Any]
    formatted_context: str

class AuditEventSummary(BaseModel):
    event_id: int
    request_id: str
    conversation_id: str | None = None
    user_question: str
    selected_tables: list[str] = Field(default_factory=list)
    normalized_sql: str | None = None
    policy_decision: str
    rejection_reason: str | None = None
    execution_status: str
    latency_ms: int | None = None
    created_at: str | None = None