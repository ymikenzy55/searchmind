import sqlite3
import os
from typing import List, Dict

DB_PATH = os.getenv("DB_PATH", "users.db")


def get_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


class ConversationMemory:
    def __init__(self):
        self._init_table()

    def _init_table(self):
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
            conn.commit()

    def save_session(self, session_id: str, user_id: str, title: str):
        with get_connection() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO sessions (session_id, user_id, title) VALUES (?, ?, ?)",
                (session_id, user_id, title[:80])
            )
            conn.commit()

    def get_sessions(self, user_id: str) -> List[Dict]:
        with get_connection() as conn:
            rows = conn.execute(
                """SELECT session_id, title, created_at FROM sessions
                   WHERE user_id = ? ORDER BY created_at DESC LIMIT 50""",
                (user_id,)
            ).fetchall()
            return [dict(row) for row in rows]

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

    def get_recent_context(self, session_id: str = "default", num_messages: int = 6) -> str:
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
