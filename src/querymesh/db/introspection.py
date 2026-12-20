from dataclasses import dataclass, field

from sqlalchemy import inspect
from sqlalchemy.engine import Engine

from querymesh.db.engine import readonly_engine


@dataclass
class ColumnInfo:
    name: str
    data_type: str
    nullable: bool
    is_primary_key: bool = False


@dataclass
class ForeignKeyInfo:
    column: str
    referred_table: str
    referred_column: str


@dataclass
class TableSchema:
    name: str
    columns: list[ColumnInfo] = field(default_factory=list)
    foreign_keys: list[ForeignKeyInfo] = field(default_factory=list)


def introspect_schema(
    engine: Engine = readonly_engine,
    schema: str = "ecommerce",
) -> dict[str, TableSchema]:
    inspector = inspect(engine)
    tables: dict[str, TableSchema] = {}

    for table_name in sorted(inspector.get_table_names(schema=schema)):
        pk_cols = set(
            inspector.get_pk_constraint(table_name, schema=schema).get(
                "constrained_columns", []
            )
        )
        columns = [
            ColumnInfo(
                name=col["name"],
                data_type=str(col["type"]),
                nullable=bool(col["nullable"]),
                is_primary_key=col["name"] in pk_cols,
            )
            for col in inspector.get_columns(table_name, schema=schema)
        ]
        foreign_keys: list[ForeignKeyInfo] = []
        for fk in inspector.get_foreign_keys(table_name, schema=schema):
            for col_name, ref_col in zip(fk["constrained_columns"], fk["referred_columns"]):
                foreign_keys.append(
                    ForeignKeyInfo(
                        column=col_name,
                        referred_table=fk["referred_table"],
                        referred_column=ref_col,
                    )
                )

        tables[table_name] = TableSchema(
            name=table_name,
            columns=columns,
            foreign_keys=foreign_keys,
        )

    return tables


def format_schema_for_prompt(tables: dict[str, TableSchema]) -> str:
    lines: list[str] = []
    for table in tables.values():
        lines.append(f"Table: {table.name}")
        for col in table.columns:
            pk_tag = " [PK]" if col.is_primary_key else ""
            null_tag = "NULL" if col.nullable else "NOT NULL"
            lines.append(f"  - {col.name}: {col.data_type} ({null_tag}){pk_tag}")
        for fk in table.foreign_keys:
            lines.append(f"  * FK: {fk.column} -> {fk.referred_table}.{fk.referred_column}")
        lines.append("")
    return "\n".join(lines).strip()

        