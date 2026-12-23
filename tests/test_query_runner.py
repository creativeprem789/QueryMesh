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
                suggested_chart="bar",
                tokens_used=120,
            )
        ]
    )
    res = run_text_to_sql("Count orders by status", generator=fake)
    assert res.status == "success"
    assert res.attempts == 1
    assert res.suggested_chart == "bar"
    assert res.tokens == 120
    assert res.latency_ms is not None
    assert res.execution is not None
    assert res.execution.row_count == 4
    assert "LIMIT 100" in (res.validated_sql or "")


def test_runner_blocks_validation_error_without_retrying():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT * FROM app_meta.audit_events",
                reasoning="Bad attempt touching app_meta.",
                tokens_used=95,
            ),
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT order_id FROM orders LIMIT 3",
                reasoning="Should never be called.",
            ),
        ]
    )
    res = run_text_to_sql("Show 3 order IDs", generator=fake)
    assert res.status == "failed"
    assert res.attempts == 1
    assert len(fake.calls) == 1
    assert res.error_type == "policy_rejected"
    assert res.tokens == 95
    assert res.execution is None
    assert "app_meta" in (res.error or "")


def test_runner_self_corrects_after_postgres_execution_error():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT nonexistent_col FROM orders LIMIT 2",
                reasoning="Wrong column name.",
                tokens_used=100,
            ),
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT order_id, status FROM orders LIMIT 2",
                reasoning="Corrected column names.",
                tokens_used=110,
            ),
        ]
    )
    res = run_text_to_sql("Show 2 orders", generator=fake)
    assert res.status == "success"
    assert res.attempts == 2
    assert res.tokens == 210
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
                tokens_used=80,
            )
        ]
    )
    res = run_text_to_sql("Drop all tables", generator=fake)
    assert res.status == "refused"
    assert res.attempts == 1
    assert res.error_type == "refused"
    assert res.tokens == 80
    assert res.execution is None


def test_runner_fails_cleanly_after_max_retries():
    fake = FakeSQLGenerator(
        [
            SQLGenerationOutput(can_answer=True, sql="SELECT bad1 FROM orders", reasoning="Try 1", tokens_used=50),
            SQLGenerationOutput(can_answer=True, sql="SELECT bad2 FROM orders", reasoning="Try 2", tokens_used=50),
            SQLGenerationOutput(can_answer=True, sql="SELECT bad3 FROM orders", reasoning="Try 3", tokens_used=50),
        ]
    )
    res = run_text_to_sql("Broken query", generator=fake, max_retries=2)
    assert res.status == "failed"
    assert res.attempts == 3
    assert res.error_type == "execution_error"
    assert res.tokens == 150
    assert res.error is not None