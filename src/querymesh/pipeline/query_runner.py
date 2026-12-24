from dataclasses import dataclass
from decimal import Decimal
import time
from typing import Literal, Protocol
import uuid

from querymesh.db.executor import (
    ExecutionResult,
    QueryExecutionError,
    execute_readonly_query,
)
from querymesh.db.introspection import format_schema_for_prompt, introspect_schema
from querymesh.db.repository import (
    ensure_conversation,
    get_conversation_history,
    log_audit_event,
)
from querymesh.llm.sql_generator import GeminiSQLGenerator, SQLGenerationOutput
from querymesh.security.sql_validator import (
    SQLValidationError,
    ValidationResult,
    validate_sql,
)


class SQLGeneratorProtocol(Protocol):
    def generate_sql(
        self,
        question: str,
        schema_context: str,
        previous_sql: str | None = None,
        previous_error: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> SQLGenerationOutput: ...


@dataclass
class QueryRunResult:
    status: Literal["success", "refused", "failed"]
    question: str
    attempts: int
    reasoning: str
    suggested_chart: Literal["metric", "bar", "line", "pie", "table"] = "table"
    request_id: str | None = None
    conversation_id: str | None = None
    validated_sql: str | None = None
    validation: ValidationResult | None = None
    execution: ExecutionResult | None = None
    latency_ms: int | None = None
    tokens: int = 0
    error_type: str | None = None
    error: str | None = None


def run_text_to_sql(
    question: str,
    generator: SQLGeneratorProtocol | None = None,
    conversation_id: str | None = None,
    history: list[dict[str, str]] | None = None,
    max_retries: int = 2,
    enable_audit: bool = True,
) -> QueryRunResult:
    start = time.perf_counter()
    request_id = str(uuid.uuid4())
    llm = generator or GeminiSQLGenerator()

    active_conv_id = conversation_id
    effective_history = history
    if enable_audit:
        active_conv_id = ensure_conversation(conversation_id)
        if effective_history is None:
            effective_history = get_conversation_history(active_conv_id)

    tables = introspect_schema()
    allowed_tables = set(tables.keys())
    schema_context = format_schema_for_prompt(tables)

    previous_sql: str | None = None
    previous_error: str | None = None
    last_reasoning = ""
    last_policy_decision = "allowed"
    total_tokens = 0

    for attempt in range(1, max_retries + 2):
        gen = llm.generate_sql(
            question=question,
            schema_context=schema_context,
            previous_sql=previous_sql,
            previous_error=previous_error,
            history=effective_history,
        )
        total_tokens += getattr(gen, "tokens_used", 0)
        last_reasoning = gen.reasoning

        if not gen.can_answer:
            latency_ms = int((time.perf_counter() - start) * 1000)
            if enable_audit:
                log_audit_event(
                    request_id=request_id,
                    conversation_id=active_conv_id,
                    user_question=question,
                    selected_tables=None,
                    normalized_sql=None,
                    policy_decision="rejected",
                    rejection_reason=gen.reasoning,
                    execution_status="refused",
                    latency_ms=latency_ms,
                )
            return QueryRunResult(
                status="refused",
                question=question,
                attempts=attempt,
                reasoning=gen.reasoning,
                request_id=request_id,
                conversation_id=active_conv_id,
                latency_ms=latency_ms,
                tokens=total_tokens,
                error_type="refused",
            )

        try:
            validation = validate_sql(gen.sql, allowed_tables=allowed_tables)
            last_policy_decision = "allowed"
            execution = execute_readonly_query(validation.validated_sql)
            latency_ms = int((time.perf_counter() - start) * 1000)

            suggested_chart = gen.suggested_chart
            if (
                execution.row_count == 1
                and execution.rows
                and len(execution.rows[0]) == 1
            ):
                only_val = next(iter(execution.rows[0].values()))
                if not isinstance(only_val, bool) and (
                    isinstance(only_val, (int, float, Decimal))
                    or (
                        isinstance(only_val, str)
                        and only_val.replace(".", "", 1).lstrip("-").isdigit()
                    )
                ):
                    suggested_chart = "metric"
            elif (
                execution.row_count == 1
                and execution.rows
                and len(execution.rows[0]) > 1
                and suggested_chart == "metric"
            ):
                suggested_chart = "table"

            if enable_audit:
                log_audit_event(
                    request_id=request_id,
                    conversation_id=active_conv_id,
                    user_question=question,
                    selected_tables=validation.tables_referenced,
                    normalized_sql=validation.validated_sql,
                    policy_decision="allowed",
                    rejection_reason=None,
                    execution_status="success",
                    latency_ms=latency_ms,
                )

            return QueryRunResult(
                status="success",
                question=question,
                attempts=attempt,
                reasoning=gen.reasoning,
                suggested_chart=suggested_chart,
                request_id=request_id,
                conversation_id=active_conv_id,
                validated_sql=validation.validated_sql,
                validation=validation,
                execution=execution,
                latency_ms=latency_ms,
                tokens=total_tokens,
            )

        except SQLValidationError as exc:
            latency_ms = int((time.perf_counter() - start) * 1000)
            if enable_audit:
                log_audit_event(
                    request_id=request_id,
                    conversation_id=active_conv_id,
                    user_question=question,
                    selected_tables=None,
                    normalized_sql=gen.sql,
                    policy_decision="rejected",
                    rejection_reason=str(exc),
                    execution_status="failed",
                    latency_ms=latency_ms,
                )
            return QueryRunResult(
                status="failed",
                question=question,
                attempts=attempt,
                reasoning=gen.reasoning,
                request_id=request_id,
                conversation_id=active_conv_id,
                latency_ms=latency_ms,
                tokens=total_tokens,
                error_type="policy_rejected",
                error=str(exc),
            )

        except QueryExecutionError as exc:
            last_policy_decision = "allowed"
            previous_sql = gen.sql
            previous_error = str(exc)

    latency_ms = int((time.perf_counter() - start) * 1000)
    if enable_audit:
        log_audit_event(
            request_id=request_id,
            conversation_id=active_conv_id,
            user_question=question,
            selected_tables=None,
            normalized_sql=previous_sql,
            policy_decision=last_policy_decision,
            rejection_reason=previous_error,
            execution_status="failed",
            latency_ms=latency_ms,
        )

    return QueryRunResult(
        status="failed",
        question=question,
        attempts=max_retries + 1,
        reasoning=last_reasoning,
        request_id=request_id,
        conversation_id=active_conv_id,
        latency_ms=latency_ms,
        tokens=total_tokens,
        error_type="execution_error",
        error=previous_error,
    )