from dataclasses import dataclass
from typing import Literal, Protocol

from querymesh.db.executor import (
    ExecutionResult,
    QueryExecutionError,
    execute_readonly_query,
)
from querymesh.db.introspection import format_schema_for_prompt, introspect_schema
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
    validated_sql: str | None = None
    validation: ValidationResult | None = None
    execution: ExecutionResult | None = None
    error: str | None = None


def run_text_to_sql(
    question: str,
    generator: SQLGeneratorProtocol | None = None,
    history: list[dict[str, str]] | None = None,
    max_retries: int = 2,
) -> QueryRunResult:
    llm = generator or GeminiSQLGenerator()
    tables = introspect_schema()
    allowed_tables = set(tables.keys())
    schema_context = format_schema_for_prompt(tables)

    previous_sql: str | None = None
    previous_error: str | None = None
    last_reasoning = ""

    for attempt in range(1, max_retries + 2):
        gen = llm.generate_sql(
            question=question,
            schema_context=schema_context,
            previous_sql=previous_sql,
            previous_error=previous_error,
            history=history,
        )
        last_reasoning = gen.reasoning

        if not gen.can_answer:
            return QueryRunResult(
                status="refused",
                question=question,
                attempts=attempt,
                reasoning=gen.reasoning,
            )

        try:
            validation = validate_sql(gen.sql, allowed_tables=allowed_tables)
            execution = execute_readonly_query(validation.validated_sql)
            return QueryRunResult(
                status="success",
                question=question,
                attempts=attempt,
                reasoning=gen.reasoning,
                validated_sql=validation.validated_sql,
                validation=validation,
                execution=execution,
            )
        except (SQLValidationError, QueryExecutionError) as exc:
            previous_sql = gen.sql
            previous_error = str(exc)

    return QueryRunResult(
        status="failed",
        question=question,
        attempts=max_retries + 1,
        reasoning=last_reasoning,
        error=previous_error,
    )