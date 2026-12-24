from dataclasses import dataclass

import sqlglot
from sqlglot import exp
from sqlglot.errors import ParseError

from querymesh.config.settings import get_settings


class SQLValidationError(ValueError):
    """Raised when a SQL query violates QueryMesh security rules."""


FORBIDDEN_NODE_TYPES = (
    exp.Insert,
    exp.Update,
    exp.Delete,
    exp.Drop,
    exp.Alter,
    exp.Create,
    exp.Command,
    exp.Merge,
    exp.Copy,
    exp.Set,
    exp.Transaction,
    exp.Commit,
    exp.Rollback,
    exp.Into,
)

FORBIDDEN_FUNCTIONS = {
    "pg_sleep",
    "pg_read_file",
    "pg_read_binary_file",
    "pg_ls_dir",
    "pg_terminate_backend",
    "pg_cancel_backend",
    "dblink",
    "dblink_exec",
    "lo_import",
    "lo_export",
    "set_config",
    "current_setting",
}

SET_OPERATION_TYPES = (exp.Union, exp.Intersect, exp.Except)

ALLOWED_SCHEMA = "ecommerce"


@dataclass
class ValidationResult:
    original_sql: str
    validated_sql: str
    limit_applied: int
    tables_referenced: list[str]


def _validate_query_branches(node: exp.Expression) -> None:
    if isinstance(node, exp.Subquery):
        if node.this is None:
            raise SQLValidationError("Invalid empty subquery.")
        _validate_query_branches(node.this)
    elif isinstance(node, SET_OPERATION_TYPES):
        if node.this is None or node.expression is None:
            raise SQLValidationError(
                f"Incomplete set operation: {type(node).__name__}."
            )
        _validate_query_branches(node.this)
        _validate_query_branches(node.expression)
    elif not isinstance(node, exp.Select):
        raise SQLValidationError(
            f"Only SELECT statements are allowed. Found: {type(node).__name__}."
        )


def validate_sql(
    sql: str,
    allowed_tables: set[str] | None = None,
    default_limit: int | None = None,
    max_limit: int | None = None,
) -> ValidationResult:
    settings = get_settings()
    default_limit = (
        default_limit if default_limit is not None else settings.default_row_limit
    )
    max_limit = max_limit if max_limit is not None else settings.max_row_limit
    normalized_allowed = (
        {table.lower() for table in allowed_tables}
        if allowed_tables is not None
        else None
    )

    if not sql or not sql.strip():
        raise SQLValidationError("SQL query cannot be empty.")

    try:
        parsed = sqlglot.parse(sql, read="postgres")
    except ParseError as exc:
        raise SQLValidationError(f"Invalid SQL syntax: {exc}") from exc

    statements = [stmt for stmt in parsed if stmt is not None]
    if len(statements) != 1:
        raise SQLValidationError("Only a single SQL statement is allowed.")

    stmt = statements[0]

    # 1. Root and every set-operation branch must be SELECT / UNION / INTERSECT / EXCEPT
    _validate_query_branches(stmt)

    if list(stmt.find_all(exp.Lock)):
        raise SQLValidationError(
            "Locking reads (FOR UPDATE / FOR SHARE) are not allowed."
        )

    # 2. Walk entire AST for forbidden operations or functions
    for node in stmt.walk():
        if isinstance(node, FORBIDDEN_NODE_TYPES):
            raise SQLValidationError(
                f"Forbidden SQL operation detected: {type(node).__name__}."
            )
        if isinstance(node, exp.Func):
            func_name = (
                node.name if isinstance(node, exp.Anonymous) else node.sql_name()
            ).lower()
            if func_name in FORBIDDEN_FUNCTIONS:
                raise SQLValidationError(f"Forbidden function detected: {func_name}.")

    # 3. Validate schemas and tables (ignoring CTE aliases)
    cte_names = {cte.alias_or_name.lower() for cte in stmt.find_all(exp.CTE)}
    referenced_tables: set[str] = set()

    for table in stmt.find_all(exp.Table):
        schema_name = (table.db or "").lower()
        table_name = table.name.lower()

        if schema_name and schema_name != ALLOWED_SCHEMA:
            raise SQLValidationError(
                f"Access to schema '{schema_name}' is forbidden. Only '{ALLOWED_SCHEMA}' is allowed."
            )

        if table_name in cte_names:
            continue

        if normalized_allowed is not None and table_name not in normalized_allowed:
            raise SQLValidationError(
                f"Table '{table_name}' is not in the allowed schema."
            )

        referenced_tables.add(table_name)

    # 4. Enforce / cap LIMIT
    limit_expr = stmt.args.get("limit")
    if limit_expr is None:
        stmt = stmt.limit(default_limit)
        applied_limit = default_limit
    else:
        limit_val = limit_expr.expression
        if isinstance(limit_val, exp.Literal) and limit_val.is_int:
            requested = int(limit_val.this)
            if requested <= 0:
                raise SQLValidationError("LIMIT must be a positive integer.")
            if requested > max_limit:
                stmt = stmt.limit(max_limit)
                applied_limit = max_limit
            else:
                applied_limit = requested
        else:
            stmt = stmt.limit(max_limit)
            applied_limit = max_limit

    validated_sql = stmt.sql(dialect="postgres")
    return ValidationResult(
        original_sql=sql,
        validated_sql=validated_sql,
        limit_applied=applied_limit,
        tables_referenced=sorted(referenced_tables),
    )