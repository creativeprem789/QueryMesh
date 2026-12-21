from querymesh.llm.sql_generator import SQLGenerationOutput
from querymesh.pipeline.query_runner import run_text_to_sql


class FakeSQLGenerator:
    """Deterministic mock LLM that returns a scripted sequence of outputs."""

    def __init__(self, responses: list[SQLGenerationOutput]) -> None:
        self.responses = list(responses)
        self.calls: list[dict] = []

    def generate_sql(
        self,
        question: str,
        schema_context: str,
        previous_sql: str | None = None,
        previous_error: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> SQLGenerationOutput:
        self.calls.append(
            {
                "question": question,
                "previous_sql": previous_sql,
                "previous_error": previous_error,
                "history": history,
            }
        )
        return self.responses.pop(0)


def test_runner_single_shot_success():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status",
                reasoning="Counts orders by status.",
            )
        ]
    )
    res = run_text_to_sql("Count orders by status", generator=fake)
    assert res.status == "success"
    assert res.attempts == 1
    assert res.execution is not None
    assert res.execution.row_count == 4
    assert "LIMIT 100" in (res.validated_sql or "")


def test_runner_self_corrects_after_validation_error():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT * FROM app_meta.audit_events",
                reasoning="Bad attempt touching app_meta.",
            ),
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT order_id FROM orders LIMIT 3",
                reasoning="Fixed to query ecommerce.orders.",
            ),
        ]
    )
    res = run_text_to_sql("Show 3 order IDs", generator=fake)
    assert res.status == "success"
    assert res.attempts == 2
    assert res.execution is not None
    assert res.execution.row_count == 3
    assert "app_meta" in (fake.calls[1]["previous_error"] or "")


def test_runner_self_corrects_after_postgres_execution_error():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT nonexistent_col FROM orders LIMIT 2",
                reasoning="Wrong column name.",
            ),
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT order_id, status FROM orders LIMIT 2",
                reasoning="Corrected column names.",
            ),
        ]
    )
    res = run_text_to_sql("Show 2 orders", generator=fake)
    assert res.status == "success"
    assert res.attempts == 2
    assert res.execution is not None
    assert res.execution.row_count == 2
    assert fake.calls[1]["previous_error"] is not None


def test_runner_returns_refused_without_retrying():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=False,
                sql="",
                reasoning="Destructive requests are not permitted.",
            )
        ]
    )
    res = run_text_to_sql("Drop all tables", generator=fake)
    assert res.status == "refused"
    assert res.attempts == 1
    assert res.execution is None


def test_runner_fails_cleanly_after_max_retries():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(can_answer=True, sql="SELECT bad1 FROM orders", reasoning="Try 1"),
            SQLGenerationOutput(can_answer=True, sql="SELECT bad2 FROM orders", reasoning="Try 2"),
            SQLGenerationOutput(can_answer=True, sql="SELECT bad3 FROM orders", reasoning="Try 3"),
        ]
    )
    res = run_text_to_sql("Broken query", generator=fake, max_retries=2)
    assert res.status == "failed"
    assert res.attempts == 3
    assert res.error is not None