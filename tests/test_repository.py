import uuid

from querymesh.db.repository import (
    ensure_conversation,
    get_conversation_history,
    list_conversations,
    log_audit_event,
)
from querymesh.llm.sql_generator import SQLGenerationOutput
from querymesh.pipeline.query_runner import run_text_to_sql


class RecordingFakeGenerator:
    def __init__(self, responses: list[SQLGenerationOutput]) -> None:
        self.responses = list(responses)
        self.seen_histories: list[list[dict[str, str]] | None] = []

    def generate_sql(
        self,
        question: str,
        schema_context: str,
        previous_sql: str | None = None,
        previous_error: str | None = None,
        history: list[dict[str, str]] | None = None,
    ) -> SQLGenerationOutput:
        self.seen_histories.append(history)
        return self.responses.pop(0)


def test_ensure_conversation_and_list():
    conv_id = ensure_conversation()
    assert conv_id
    # Calling again with same ID should succeed (upsert)
    assert ensure_conversation(conv_id) == conv_id
    convs = list_conversations(limit=50)
    assert any(c["conversation_id"] == conv_id for c in convs)


def test_log_audit_and_chronological_history():
    conv_id = ensure_conversation()
    ev1 = log_audit_event(
        request_id=str(uuid.uuid4()),
        conversation_id=conv_id,
        user_question="Q1: count orders",
        selected_tables=["orders"],
        normalized_sql="SELECT COUNT(*) FROM orders LIMIT 100",
        policy_decision="allowed",
        rejection_reason=None,
        execution_status="success",
        latency_ms=12,
    )
    # Failed/refused turns must be excluded from LLM history
    log_audit_event(
        request_id=str(uuid.uuid4()),
        conversation_id=conv_id,
        user_question="Drop tables",
        selected_tables=None,
        normalized_sql=None,
        policy_decision="rejected",
        rejection_reason="Not allowed",
        execution_status="refused",
        latency_ms=5,
    )
    ev3 = log_audit_event(
        request_id=str(uuid.uuid4()),
        conversation_id=conv_id,
        user_question="Q2: count customers",
        selected_tables=["customers"],
        normalized_sql="SELECT COUNT(*) FROM customers LIMIT 100",
        policy_decision="allowed",
        rejection_reason=None,
        execution_status="success",
        latency_ms=9,
    )

    assert ev3 > ev1
    history = get_conversation_history(conv_id, limit=5)
    assert len(history) == 2
    assert history[0]["question"] == "Q1: count orders"
    assert history[1]["question"] == "Q2: count customers"


def test_runner_persists_and_reuses_multi_turn_history():
    fake = RecordingFakeGenerator(
        [
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT status, COUNT(*) AS cnt FROM orders GROUP BY status",
                reasoning="First turn.",
            ),
            SQLGenerationOutput(
                can_answer=True,
                sql="SELECT status, COUNT(*) AS cnt FROM orders WHERE status = 'completed' GROUP BY status",
                reasoning="Follow-up turn.",
            ),
        ]
    )

    r1 = run_text_to_sql("Orders by status", generator=fake)
    assert r1.status == "success"
    assert r1.conversation_id is not None
    assert fake.seen_histories[0] == []

    r2 = run_text_to_sql(
        "Filter only completed",
        generator=fake,
        conversation_id=r1.conversation_id,
    )
    assert r2.status == "success"
    assert r2.conversation_id == r1.conversation_id
    assert len(fake.seen_histories[1] or []) == 1
    assert fake.seen_histories[1][0]["question"] == "Orders by status"