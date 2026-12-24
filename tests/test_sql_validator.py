import pytest

from querymesh.db.executor import QueryExecutionError, execute_readonly_query
from querymesh.security.sql_validator import SQLValidationError, validate_sql

ALLOWED_TABLES = {"customers", "products", "orders", "order_items", "payments"}


# --- Happy Paths ---

def test_valid_select_injects_default_limit():
    res = validate_sql("SELECT * FROM orders", allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 100
    assert "LIMIT 100" in res.validated_sql
    assert res.tables_referenced == ["orders"]


def test_valid_select_preserves_smaller_limit():
    res = validate_sql("SELECT customer_id FROM customers LIMIT 5", allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 5
    assert "LIMIT 5" in res.validated_sql


def test_valid_select_caps_excessive_limit():
    res = validate_sql("SELECT * FROM orders LIMIT 9999", allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 500
    assert "LIMIT 500" in res.validated_sql


def test_valid_cte_is_allowed():
    sql = """
    WITH top_orders AS (
        SELECT customer_id, SUM(total_amount) AS spend
        FROM orders
        GROUP BY customer_id
    )
    SELECT c.full_name, t.spend
    FROM top_orders t
    JOIN customers c ON c.customer_id = t.customer_id
    ORDER BY t.spend DESC
    LIMIT 5
    """
    res = validate_sql(sql, allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 5
    assert res.tables_referenced == ["customers", "orders"]


def test_valid_except_is_allowed_and_applies_limit():
    sql = "SELECT customer_id FROM customers EXCEPT SELECT customer_id FROM orders"
    res = validate_sql(sql, allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 100
    assert res.validated_sql.endswith("LIMIT 100")
    assert res.tables_referenced == ["customers", "orders"]


def test_valid_cte_with_except_is_allowed():
    sql = """
    WITH oct_buyers AS (
        SELECT customer_id FROM orders
        WHERE order_date >= '2026-10-01' AND order_date < '2026-11-01'
    ), nov_buyers AS (
        SELECT customer_id FROM orders
        WHERE order_date >= '2026-11-01' AND order_date < '2026-12-01'
    )
    SELECT customer_id FROM oct_buyers
    EXCEPT
    SELECT customer_id FROM nov_buyers
    """
    res = validate_sql(sql, allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 100
    assert res.validated_sql.endswith("LIMIT 100")
    assert res.tables_referenced == ["orders"]


def test_valid_parenthesized_intersect_is_allowed():
    sql = "(SELECT customer_id FROM customers) INTERSECT (SELECT customer_id FROM orders)"
    res = validate_sql(sql, allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 100
    assert res.tables_referenced == ["customers", "orders"]


def test_valid_union_is_allowed():
    sql = "SELECT customer_id FROM customers UNION SELECT customer_id FROM orders"
    res = validate_sql(sql, allowed_tables=ALLOWED_TABLES)
    assert res.limit_applied == 100
    assert res.validated_sql.endswith("LIMIT 100")
    assert res.tables_referenced == ["customers", "orders"]


def test_allowed_tables_matching_is_case_insensitive():
    res = validate_sql(
        "SELECT customer_id FROM customers",
        allowed_tables={table.upper() for table in ALLOWED_TABLES},
    )
    assert res.tables_referenced == ["customers"]


# --- Adversarial / Security Blocks ---

@pytest.mark.parametrize(
    "bad_sql",
    [
        "",
        "   ",
        "DROP TABLE orders",
        "DELETE FROM orders WHERE order_id = 1",
        "UPDATE orders SET status = 'cancelled'",
        "INSERT INTO customers (full_name, email, city, country) VALUES ('a', 'b', 'c', 'd')",
        "SELECT * FROM orders; DROP TABLE orders;",
        "WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d",
        "SELECT * INTO temp_orders FROM orders",
        "SELECT pg_sleep(10)",
        "SELECT * FROM app_meta.audit_events",
        "SELECT * FROM pg_catalog.pg_tables",
        "SELECT * FROM orders UNION SELECT * FROM app_meta.conversations",
        "SELECT * FROM nonexistent_table",
        "SELECT * FROM orders LIMIT 0",
        "SELECT * FROM customers FOR UPDATE",
        "SELECT customer_id FROM customers EXCEPT SELECT tablename FROM pg_catalog.pg_tables",
        "SELECT customer_id FROM customers EXCEPT SELECT * FROM app_meta.conversations",
        "SELECT customer_id FROM customers EXCEPT SELECT customer_id FROM nonexistent_table",
        "SELECT customer_id FROM customers INTERSECT SELECT * FROM pg_catalog.pg_tables",
        "WITH gone AS (DELETE FROM orders RETURNING customer_id) SELECT customer_id FROM customers EXCEPT SELECT customer_id FROM gone",
        "SELECT customer_id FROM customers EXCEPT SELECT customer_id FROM orders FOR UPDATE",
    ],
)
def test_adversarial_queries_are_blocked(bad_sql: str):
    with pytest.raises(SQLValidationError):
        validate_sql(bad_sql, allowed_tables=ALLOWED_TABLES)


# --- Executor Integration ---

def test_executor_serializes_decimal_and_datetime():
    v = validate_sql(
        "SELECT order_id, total_amount, order_date FROM orders ORDER BY order_id LIMIT 2",
        allowed_tables=ALLOWED_TABLES,
    )
    res = execute_readonly_query(v.validated_sql)
    assert res.row_count == 2
    assert isinstance(res.rows[0]["total_amount"], float)
    assert isinstance(res.rows[0]["order_date"], str)
    assert res.execution_ms >= 0


def test_executor_executes_except_query():
    v = validate_sql(
        "SELECT customer_id FROM customers EXCEPT SELECT customer_id FROM orders",
        allowed_tables=ALLOWED_TABLES,
    )
    res = execute_readonly_query(v.validated_sql)
    assert v.validated_sql.endswith("LIMIT 100")
    assert res.row_count >= 0


def test_executor_wraps_invalid_column_error():
    with pytest.raises(QueryExecutionError):
        execute_readonly_query("SELECT definitely_not_a_column FROM orders LIMIT 1")