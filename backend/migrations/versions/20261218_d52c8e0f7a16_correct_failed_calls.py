"""voice: mark calls the AI voice failed on as failed again

Until 9ee80e0, Exotel's "completed" callback changed a failed call to completed and left its error
in place. A completed call that carries an error is one of those, unless it has a transcript: then
a second stream of the same call did reach the AI. Data only, no schema change.

Revision ID: d52c8e0f7a16
Revises: a18d37e9b501
Create Date: 2026-12-18 18:00:00.000000
"""
import logging
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd52c8e0f7a16'
down_revision: Union[str, None] = 'a18d37e9b501'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

log = logging.getLogger("alembic.runtime.migration")  # shown in the deploy log

calls = sa.table("call_records", sa.column("id", sa.Integer), sa.column("status", sa.String), sa.column("error", sa.String))
transcripts = sa.table("call_transcripts", sa.column("call_id", sa.Integer))


def upgrade() -> None:
    conn = op.get_bind()
    has_transcript = sa.exists().where(transcripts.c.call_id == calls.c.id)
    wrong = sa.select(calls.c.id).where(calls.c.status == "completed", calls.c.error != "", ~has_transcript)
    ids = list(conn.scalars(wrong.order_by(calls.c.id)))
    if ids:
        conn.execute(calls.update().where(calls.c.id.in_(ids)).values(status="failed"))
    # The ids are the only record of what changed.
    log.info("Calls changed from completed to failed: %d%s", len(ids), f" (ids {', '.join(map(str, ids))})" if ids else "")


def downgrade() -> None:
    """Nothing to undo: the old status was wrong, and the old code can read the new one."""
