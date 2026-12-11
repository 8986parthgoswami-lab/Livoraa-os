"""Sign-in must keep working on a database that does not have the voucher contact columns yet."""

from sqlalchemy import select

from app.models import Business

CONTACT = ("contact_phone", "contact_email", "website", "instagram", "tagline", "locations_line")


def test_loading_a_business_does_not_select_contact_details() -> None:
    # Every signed-in request loads the business (app.api.deps). On 2026-12-11 the contact columns
    # were selected there too, so a database still at migration 0005 failed every request with 500.
    sql = str(select(Business))
    assert "businesses.name" in sql
    for column in CONTACT:
        assert column not in sql
