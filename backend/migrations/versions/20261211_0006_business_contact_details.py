"""business_contact_details

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-11 10:30:00+00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op


revision: str = '0006'
down_revision: str | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_COLUMNS = (
    ('contact_phone', 16),
    ('contact_email', 254),
    ('website', 200),
    ('instagram', 30),
    ('tagline', 80),
    ('locations_line', 120),
)


def upgrade() -> None:
    # Additive only: six optional columns for the booking voucher. Existing rows get NULL, which
    # means "not set" (left off the voucher). No existing value changes.
    for name, length in _COLUMNS:
        op.add_column('businesses', sa.Column(name, sa.String(length=length), nullable=True))


def downgrade() -> None:
    # Development only: removes the contact details the owner entered.
    for name, _ in reversed(_COLUMNS):
        op.drop_column('businesses', name)
