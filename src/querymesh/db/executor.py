from dataclasses import dataclass
from datetime import date,datetime
from decimal import Decimal
import time 
from typing import Any

from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import OperationalError,SQLAlchemyError

from querymesh.db.engine import readonly_engine

class QueryExecutionError(RuntimeError):
    """Raised when a validated SQL query fails during PostgreSQL execution."""

@dataclass
class ExecutionResult:
    columns: list[str]
    rows: list[dict[str,Any]]
    row_count:int
    execution_ms: float
    
def _serialize_value(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return value


def execute_readonly_query(
    sql: str,
    engine: Engine = readonly_engine,
) -> ExecutionResult:
    start = time.perf_counter()
    try:
        with engine.connect() as conn:
            result = conn.execute(text(sql))
            columns = list(result.keys())
            raw_rows = result.fetchall()
    except OperationalError as exc:
        raise QueryExecutionError(f"Database operational/timeout error: {exc.orig}") from exc
    except SQLAlchemyError as exc:
        raise QueryExecutionError(f"Query execution failed: {exc.orig}") from exc

    elapsed_ms = round((time.perf_counter() - start) * 1000, 2)
    rows = [
        {col: _serialize_value(val) for col, val in zip(columns, row)}
        for row in raw_rows
    ]

    return ExecutionResult(
        columns=columns,
        rows=rows,
        row_count=len(rows),
        execution_ms=elapsed_ms,
    )