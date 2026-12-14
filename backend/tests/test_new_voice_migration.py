import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import closing


class MigrationTests(unittest.TestCase):
    def test_upgrade_preserves_legacy_schema_and_data_and_downgrade_is_scoped(self):
        backend = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory(prefix="aios-new-voice-") as folder:
            database = Path(folder) / "migration.db"
            env = {**os.environ, "DATABASE_URL": "sqlite:///" + database.as_posix()}
            def migrate(*args):
                result = subprocess.run([sys.executable, "-m", "alembic", *args], cwd=backend, env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            migrate("upgrade", "7c3e5a91d2b4")
            with closing(sqlite3.connect(database)) as conn, conn:
                conn.execute("INSERT INTO voice_agents (name,instructions,greeting,language,voice,is_active,inbound_enabled,outbound_enabled,created_at,updated_at) VALUES ('Legacy','unchanged','Hello','en','female',0,0,0,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)")
                before = conn.execute("SELECT * FROM voice_agents").fetchall()
                schema = conn.execute("SELECT name,sql FROM sqlite_master WHERE type='table' AND name != 'alembic_version' ORDER BY name").fetchall()
            migrate("upgrade", "head")
            with closing(sqlite3.connect(database)) as conn, conn:
                self.assertEqual(conn.execute("SELECT * FROM voice_agents").fetchall(), before)
                after = dict(conn.execute("SELECT name,sql FROM sqlite_master WHERE type='table'").fetchall())
                for name, sql in schema:
                    self.assertEqual(after[name], sql)
                self.assertEqual(len([name for name in after if name.startswith("new_voice_")]), 4)
            migrate("downgrade", "7c3e5a91d2b4")
            with closing(sqlite3.connect(database)) as conn, conn:
                self.assertEqual(conn.execute("SELECT * FROM voice_agents").fetchall(), before)
                self.assertEqual(conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'new_voice_%'").fetchall(), [])


if __name__ == "__main__":
    unittest.main()
