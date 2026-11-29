from __future__ import annotations

"""Optional read-only DuckDB inspection helpers.

DuckDB is used only as an in-process query engine over immutable Parquet; no
CASAHOST operational tables are opened or mutated here.
"""

from pathlib import Path


def inspect_parquet(path: Path, query: str = "SELECT * FROM feature_data LIMIT 20") -> list[dict]:
    import duckdb

    normalized = query.strip()
    if not normalized.upper().startswith("SELECT") or ";" in normalized.rstrip(";"):
        raise ValueError("DUCKDB_READ_ONLY_SELECT_REQUIRED")
    connection = duckdb.connect(database=":memory:", read_only=False)
    try:
        escaped = str(Path(path).resolve()).replace("'", "''")
        connection.execute(f"CREATE VIEW feature_data AS SELECT * FROM read_parquet('{escaped}')")
        return connection.execute(normalized).fetchdf().to_dict(orient="records")
    finally:
        connection.close()


__all__ = ["inspect_parquet"]
