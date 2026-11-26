"""Optional SQLite persistence for issued IntegralStor licenses."""
import datetime
import sqlite3
from pathlib import Path
from typing import Any, Optional


def _connect(db_path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: str) -> None:
    """Create the licenses table if it does not already exist."""
    Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS licenses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                holder TEXT NOT NULL,
                fingerprint TEXT NOT NULL,
                expires TEXT NOT NULL,
                signature TEXT NOT NULL,
                public_key_hex TEXT NOT NULL,
                is_test_key INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )


def save_license(
    db_path: str,
    license_data: dict[str, Any],
    public_key_hex: str,
    is_test_key: bool,
) -> dict[str, Any]:
    """Persist a generated license record and return it as a dict."""
    created_at = (
        datetime.datetime.now(datetime.timezone.utc)
        .replace(microsecond=0)
        .isoformat()
    )
    with _connect(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO licenses (
                holder, fingerprint, expires, signature,
                public_key_hex, is_test_key, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                license_data["holder"],
                license_data["fingerprint"],
                license_data["expires"],
                license_data["signature"],
                public_key_hex,
                int(bool(is_test_key)),
                created_at,
            ),
        )
        row_id = cur.lastrowid
        row = conn.execute(
            "SELECT * FROM licenses WHERE id = ?", (row_id,)
        ).fetchone()
    return dict(row)


def list_licenses(
    db_path: str, query: str = "", limit: int = 100
) -> list[dict[str, Any]]:
    """Return recent licenses, optionally filtered by holder or fingerprint."""
    q = (query or "").strip()
    with _connect(db_path) as conn:
        if q:
            pattern = f"%{q}%"
            rows = conn.execute(
                """
                SELECT * FROM licenses
                WHERE holder LIKE ? COLLATE NOCASE
                   OR fingerprint LIKE ? COLLATE NOCASE
                ORDER BY id DESC
                LIMIT ?
                """,
                (pattern, pattern, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM licenses ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
    return [dict(r) for r in rows]


def get_license(db_path: str, license_id: int) -> Optional[dict[str, Any]]:
    """Fetch a single license record by ID, or None if not found."""
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT * FROM licenses WHERE id = ?", (license_id,)
        ).fetchone()
    return dict(row) if row else None
