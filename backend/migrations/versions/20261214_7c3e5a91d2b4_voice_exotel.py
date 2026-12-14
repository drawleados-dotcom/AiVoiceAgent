"""voice: Exotel calls, recordings, WhatsApp follow-ups, call-back rules

Revision ID: 7c3e5a91d2b4
Revises: 2f14b2b995d0
Create Date: 2026-12-14 12:00:00.000000
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '7c3e5a91d2b4'
down_revision: Union[str, None] = '2f14b2b995d0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('call_records', schema=None) as batch_op:
        batch_op.add_column(sa.Column('recording_url', sa.String(length=500), nullable=True))
        batch_op.add_column(sa.Column('error', sa.String(length=300), nullable=True))
        batch_op.add_column(sa.Column('followup_status', sa.String(length=20), nullable=True))
        batch_op.add_column(sa.Column('followup_detail', sa.String(length=300), nullable=True))

    with op.batch_alter_table('wa_automation_rules', schema=None) as batch_op:
        batch_op.add_column(sa.Column('call_agent_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            batch_op.f('fk_wa_automation_rules_call_agent_id_voice_agents'),
            'voice_agents',
            ['call_agent_id'],
            ['id'],
            ondelete='SET NULL',
        )


def downgrade() -> None:
    with op.batch_alter_table('wa_automation_rules', schema=None) as batch_op:
        batch_op.drop_constraint(batch_op.f('fk_wa_automation_rules_call_agent_id_voice_agents'), type_='foreignkey')
        batch_op.drop_column('call_agent_id')

    with op.batch_alter_table('call_records', schema=None) as batch_op:
        batch_op.drop_column('followup_detail')
        batch_op.drop_column('followup_status')
        batch_op.drop_column('error')
        batch_op.drop_column('recording_url')
