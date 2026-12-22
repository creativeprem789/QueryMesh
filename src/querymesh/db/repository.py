from typing import Any
import uuid

from sqlalchemy import text
from sqlalchemy.engine import Engine

from querymesh.db.engine import metadata_engine


def ensure_conversation(
    conversation_id: str | None = None,
    engine: Engine = metadata_engine,
) -> str:
    """Create a conversation if missing, or bump updated_at if it exists."""
    conv_id = conversation_id or str(uuid.uuid4())
    sql = text(
        """
        INSERT INTO app_meta.conversations (conversation_id, created_at, updated_at)
        VALUES (:conversation_id, NOW(), NOW())
        ON CONFLICT (conversation_id)
        DO UPDATE SET updated_at = NOW()
        """
    )
    with engine.begin() as conn:
        conn.execute(sql, {"conversation_id": conv_id})
    return conv_id


def log_audit_event(
    *,
    request_id: str,
    conversation_id: str | None,
    user_question: str,
    selected_tables: list[str] | None,
    normalized_sql: str | None,
    policy_decision: str,
    rejection_reason: str | None,
    execution_status: str,
    latency_ms: int | None,
    engine: Engine = metadata_engine,
) -> int:
    """Persist an audit record in app_meta.audit_events and return event_id."""
    sql = text(
        """
        INSERT INTO app_meta.audit_events (
            request_id,
            conversation_id,
            user_question,
            selected_tables,
            normalized_sql,
            policy_decision,
            rejection_reason,
            execution_status,
            latency_ms,
            created_at
        )
        VALUES (
            :request_id,
            :conversation_id,
            :user_question,
            :selected_tables,
            :normalized_sql,
            :policy_decision,
            :rejection_reason,
            :execution_status,
            :latency_ms,
            NOW()
        )
        RETURNING event_id
        """
    )
    with engine.begin() as conn:
        event_id = conn.execute(
            sql,
            {
                "request_id": request_id,
                "conversation_id": conversation_id,
                "user_question": user_question,
                "selected_tables": selected_tables,
                "normalized_sql": normalized_sql,
                "policy_decision": policy_decision[:20],
                "rejection_reason": rejection_reason,
                "execution_status": execution_status[:30],
                "latency_ms": latency_ms,
            },
        ).scalar_one()
    return int(event_id)


def get_conversation_history(
    conversation_id: str,
    limit: int = 5,
    engine: Engine = metadata_engine,
) -> list[dict[str, str]]:
    """Return the last N successful (question, sql) turns in chronological order."""
    sql = text(
        """
        SELECT user_question, normalized_sql
        FROM (
            SELECT user_question, normalized_sql, event_id
            FROM app_meta.audit_events
            WHERE conversation_id = :conversation_id
              AND execution_status = 'success'
              AND normalized_sql IS NOT NULL
            ORDER BY event_id DESC
            LIMIT :limit
        ) AS recent
        ORDER BY event_id ASC
        """
    )
    with engine.connect() as conn:
        rows = conn.execute(
            sql, {"conversation_id": conversation_id, "limit": limit}
        ).fetchall()
    return [{"question": r[0], "sql": r[1]} for r in rows]


def list_conversations(
    limit: int = 20,
    engine: Engine = metadata_engine,
) -> list[dict[str, Any]]:
    """List recent conversations with their first question as a title."""
    sql = text(
        """
        SELECT
            c.conversation_id,
            c.created_at,
            c.updated_at,
            (
                SELECT a.user_question
                FROM app_meta.audit_events a
                WHERE a.conversation_id = c.conversation_id
                ORDER BY a.event_id ASC
                LIMIT 1
            ) AS title
        FROM app_meta.conversations c
        ORDER BY c.updated_at DESC
        LIMIT :limit
        """
    )
    with engine.connect() as conn:
        rows = conn.execute(sql, {"limit": limit}).fetchall()
    return [
        {
            "conversation_id": r[0],
            "created_at": r[1].isoformat() if r[1] else None,
            "updated_at": r[2].isoformat() if r[2] else None,
            "title": r[3] or "New Conversation",
        }
        for r in rows
    ]

def list_audit_events(
    limit: int = 50,
    engine: Engine = metadata_engine,
) -> list[dict[str, Any]]:
    """Return recent audit events ordered newest-first for observability."""
    sql = text(
        """
        SELECT
            event_id,
            request_id,
            conversation_id,
            user_question,
            selected_tables,
            normalized_sql,
            policy_decision,
            rejection_reason,
            execution_status,
            latency_ms,
            created_at
        FROM app_meta.audit_events
        ORDER BY event_id DESC
        LIMIT :limit
        """
    )
    with engine.connect() as conn:
        rows = conn.execute(sql, {"limit": limit}).fetchall()
    return [
        {
            "event_id": r[0],
            "request_id": r[1],
            "conversation_id": r[2],
            "user_question": r[3],
            "selected_tables": r[4] or [],
            "normalized_sql": r[5],
            "policy_decision": r[6],
            "rejection_reason": r[7],
            "execution_status": r[8],
            "latency_ms": r[9],
            "created_at": r[10].isoformat() if r[10] else None,
        }
        for r in rows
    ]