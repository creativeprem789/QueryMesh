from fastapi.testclient import TestClient

from querymesh.api.main import app, get_sql_generator
from querymesh.llm.sql_generator import SQLGenerationOutput

client = TestClient(app)


class StubSQLGenerator:
    def __init__(self, output: SQLGenerationOutput) -> None:
        self.output = output

    def generate_sql(
        self,
        question: str,
        schema_context: str,
        previous_sql: str | None = None,
        previous_error: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> SQLGenerationOutput:
        return self.output


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "querymesh"}


def test_schema_endpoint():
    res = client.get("/schema")
    assert res.status_code == 200
    body = res.json()
    assert body["schema_name"] == "ecommerce"
    assert "orders" in body["tables"]
    assert "Table: orders" in body["formatted_context"]


def test_query_endpoint_success_and_history():
    stub = StubSQLGenerator(
        SQLGenerationOutput(
            can_answer=True,
            sql="SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status ORDER BY cnt DESC",
            reasoning="Aggregates orders by status.",
            suggested_chart="bar",
        )
    )
    app.dependency_overrides[get_sql_generator] = lambda: stub
    try:
        res = client.post("/query", json={"question": "Count orders by status"})
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "success"
        assert body["row_count"] == 4
        assert body["tables_referenced"] == ["orders"]
        assert body["suggested_chart"] == "bar"
        assert body["conversation_id"] is not None

        # Verify conversation appears in /conversations and /history
        conv_id = body["conversation_id"]
        hist_res = client.get(f"/conversations/{conv_id}/history")
        assert hist_res.status_code == 200
        assert len(hist_res.json()) == 1
        assert hist_res.json()[0]["question"] == "Count orders by status"
    finally:
        app.dependency_overrides.clear()


def test_query_endpoint_refused():
    stub = StubSQLGenerator(
        SQLGenerationOutput(
            can_answer=False,
            sql="",
            reasoning="Destructive actions are forbidden.",
        )
    )
    app.dependency_overrides[get_sql_generator] = lambda: stub
    try:
        res = client.post("/query", json={"question": "Drop all tables"})
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "refused"
        assert body["row_count"] == 0
    finally:
        app.dependency_overrides.clear()


def test_query_endpoint_rejects_empty_question():
    res = client.post("/query", json={"question": ""})
    assert res.status_code == 422


def test_audit_endpoint_returns_events():
    res = client.get("/audit?limit=10")
    assert res.status_code == 200
    body = res.json()
    assert isinstance(body, list)
    assert len(body) >= 1
    assert "policy_decision" in body[0]
    assert "execution_status" in body[0]