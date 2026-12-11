"""account: user IDs and password change time

Revision ID: f9915ea7cd4b
Revises: b77270f38d69
Create Date: 2026-12-11 10:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
import app.database.base


revision: str = 'f9915ea7cd4b'
down_revision: Union[str, None] = 'b77270f38d69'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.add_column(sa.Column('username', sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column('password_changed_at', app.database.base.UTCDateTime(), nullable=True))
        batch_op.create_index(batch_op.f('ix_users_username'), ['username'], unique=True)


def downgrade() -> None:
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_users_username'))
        batch_op.drop_column('password_changed_at')
        batch_op.drop_column('username')
