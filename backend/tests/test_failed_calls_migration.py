"""The migration that corrects calls an Exotel callback had changed from failed to completed."""

import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

BEFORE, AFTER = "a18d37e9b501", "d52c8e0f7a16"
COULD_NOT_START = "The AI voice could not start: quota exceeded"


class FailedCallsMigrationTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="aios-failed-calls-")
        self.addCleanup(folder.cleanup)
        self.database = Path(folder.name) / "migration.db"

    def migrate(self, *args):
        env = {**os.environ, "DATABASE_URL": "sqlite:///" + self.database.as_posix()}
        result = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def query(self, sql, *params):
        with closing(sqlite3.connect(self.database)) as conn, conn:
            return conn.execute(sql, params).fetchall()

    def add_call(self, id, status, error):
        self.query(
            "INSERT INTO call_records (id,direction,from_number,to_number,status,duration_seconds,error,created_at,updated_at) "
            "VALUES (?,'outbound','1','2',?,7,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)", id, status, error,
        )

    def test_only_calls_the_ai_failed_on_are_changed(self):
        self.migrate("upgrade", BEFORE)
        self.add_call(1, "completed", COULD_NOT_START)
        self.add_call(2, "completed", None)
        self.add_call(3, "completed", "")
        self.add_call(4, "completed", COULD_NOT_START)  # its second stream worked
        self.query("INSERT INTO call_transcripts (call_id,speaker,text,offset_ms,created_at) VALUES (4,'agent','Hello',0,CURRENT_TIMESTAMP)")
        self.add_call(5, "failed", COULD_NOT_START)
        self.add_call(6, "busy", None)
        self.add_call(7, "completed", "The call was answered but never reached the AI voice stream.")
        before = self.query("SELECT * FROM call_records ORDER BY id")

        output = self.migrate("upgrade", AFTER)
        self.assertIn("Calls changed from completed to failed: 2 (ids 1, 7)", output)
        status = [c[1] for c in self.query("PRAGMA table_info(call_records)")].index("status")
        expected = [(*row[:status], "failed", *row[status + 1 :]) if row[0] in (1, 7) else row for row in before]
        self.assertEqual(self.query("SELECT * FROM call_records ORDER BY id"), expected)

        self.migrate("downgrade", BEFORE)  # leaves the corrected calls as they are
        self.assertIn("Calls changed from completed to failed: 0", self.migrate("upgrade", AFTER))
        self.assertEqual(self.query("SELECT * FROM call_records ORDER BY id"), expected)


if __name__ == "__main__":
    unittest.main()
