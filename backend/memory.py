import sqlite3
import os
import threading
from typing import List, Dict


DB_PATH = os.getenv("DB_PATH", "users.db")

_local = threading.local()


def get_connection():
    """Return a thread-local SQLite connection.

    SQLite connections cannot be shared across threads by default.
    Using a thread-local connection plus check_same_thread=False makes
    the memory layer safe for FastAPI's ThreadPoolExecutor.
    """
    conn = getattr(_local, "conn", None)
    if conn is None:
        conn = sqlite3.connect(DB_PATH, check_same_thread=False, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")
        _local.conn = conn
    return conn


class ConversationMemory:
    """Persistent conversation memory backed by SQLite.

    All messages are stored in the `conversations` table and keyed by
    `session_id`, so a user can resume a past conversation at any time.
    """

    _initialized = False
    _init_lock = threading.Lock()

    def __init__(self):
        self._init_table()

    def _init_table(self):
        with self._init_lock:
            if self._initialized:
                return
            with get_connection() as conn:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS conversations (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        session_id TEXT NOT NULL,
                        role TEXT NOT NULL,
                        content TEXT NOT NULL,
                        timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                """)
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS sessions (
                        session_id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        title TEXT NOT NULL,
                        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                    )
                """)
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_conversations_session "
                    "ON conversations(session_id, timestamp)"
                )
                conn.commit()
            self._initialized = True

    def save_session(self, session_id: str, user_id: str, title: str):
        with get_connection() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO sessions (session_id, user_id, title) VALUES (?, ?, ?)",
                (session_id, user_id, title[:80])
            )
            conn.commit()

    def add_message(self, role: str, content: str, session_id: str = "default"):
        with get_connection() as conn:
            conn.execute(
                "INSERT INTO conversations (session_id, role, content) VALUES (?, ?, ?)",
                (session_id, role, content)
            )
            conn.commit()

    def get_conversation_history(self, session_id: str = "default", limit: int = 50) -> List[Dict]:
        with get_connection() as conn:
            rows = conn.execute(
                """SELECT role, content, timestamp FROM conversations
                   WHERE session_id = ? ORDER BY timestamp ASC LIMIT ?""",
                (session_id, limit)
            ).fetchall()
            return [dict(row) for row in rows]

    def get_recent_context(self, session_id: str = "default", num_messages: int = 10) -> str:
        with get_connection() as conn:
            rows = conn.execute(
                """SELECT role, content FROM conversations
                   WHERE session_id = ? ORDER BY timestamp DESC LIMIT ?""",
                (session_id, num_messages)
            ).fetchall()
            return "\n".join(
                f"{row['role']}: {row['content']}" for row in reversed(rows)
            )

    def clear_history(self, session_id: str = "default"):
        with get_connection() as conn:
            conn.execute("DELETE FROM conversations WHERE session_id = ?", (session_id,))
            conn.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,))
            conn.commit()
