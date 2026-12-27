import os

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.pool import NullPool

from querymesh.config.settings import get_settings


def _build_engine(url: str) -> Engine:
    connect_args = {"prepare_threshold": None}
    if os.getenv("VERCEL"):
        return create_engine(
            url,
            poolclass=NullPool,
            connect_args=connect_args,
            future=True,
        )
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=10,
        connect_args=connect_args,
        future=True,
    )


settings = get_settings()

readonly_engine: Engine = _build_engine(settings.readonly_db_url)
metadata_engine: Engine = _build_engine(settings.metadata_db_url)
