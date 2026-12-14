"""Independent new voice agent builder tables only."""
from alembic import op
import sqlalchemy as sa

revision = "a18d37e9b501"
down_revision = "7c3e5a91d2b4"
branch_labels = None
depends_on = None


def timestamps():
    return [sa.Column("created_at", sa.DateTime(timezone=True), nullable=False), sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False)]


def upgrade():
    op.create_table("new_voice_agents", sa.Column("id", sa.Integer, primary_key=True),
                    sa.Column("owner_id", sa.Integer, sa.ForeignKey("users.id"), nullable=False),
                    sa.Column("config", sa.JSON, nullable=False), *timestamps())
    op.create_index("ix_new_voice_agents_owner_id", "new_voice_agents", ["owner_id"])
    for table, columns in [
        ("new_voice_documents", [sa.Column("name", sa.String(200), nullable=False), sa.Column("content", sa.Text, nullable=False)]),
        ("new_voice_runs", [sa.Column("kind", sa.String(30), nullable=False), sa.Column("data", sa.JSON, nullable=False)]),
        ("new_voice_memories", [sa.Column("customer_key", sa.String(120), nullable=False), sa.Column("content", sa.Text, nullable=False)]),
    ]:
        constraints = [sa.UniqueConstraint("agent_id", "customer_key")] if table == "new_voice_memories" else []
        op.create_table(table, sa.Column("id", sa.Integer, primary_key=True),
                        sa.Column("agent_id", sa.Integer, sa.ForeignKey("new_voice_agents.id", ondelete="CASCADE"), nullable=False),
                        *columns, *timestamps(), *constraints)
        op.create_index(f"ix_{table}_agent_id", table, ["agent_id"])


def downgrade():
    for table in ("new_voice_memories", "new_voice_runs", "new_voice_documents", "new_voice_agents"):
        op.drop_table(table)
