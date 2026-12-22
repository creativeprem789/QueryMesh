import pytest 
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from querymesh.db.engine import metadata_engine,readonly_engine
from querymesh.db.introspection import introspect_schema

def test_readonly_engine_can_read_ecommerce():
    with readonly_engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM orders")).scalar()
    assert count == 200


def test_readonly_engine_cannot_access_app_meta():
    with pytest.raises(ProgrammingError):
        with readonly_engine.connect() as conn:
            conn.execute(text("SELECT * FROM app_meta.audit_events"))


def test_readonly_engine_cannot_delete():
    with pytest.raises(ProgrammingError):
        with readonly_engine.connect() as conn:
            conn.execute(text("DELETE FROM ecommerce.orders WHERE order_id = 1"))


def test_metadata_engine_can_access_app_meta():
    with metadata_engine.connect() as conn:
        count = conn.execute(text("SELECT COUNT(*) FROM app_meta.audit_events")).scalar()
    assert isinstance(count, int) and count >= 0


def test_introspect_schema_returns_expected_tables():
    tables = introspect_schema()
    assert set(tables.keys()) == {
        "customers",
        "products",
        "orders",
        "order_items",
        "payments",
    }
    assert any(fk.referred_table == "customers" for fk in tables["orders"].foreign_keys)