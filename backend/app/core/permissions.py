"""Role permissions (PRD section 4 and owner decisions), limited to what exists so far.

Capabilities say WHAT a role may do. WHERE (which properties) is decided separately by
property scoping in app.services.scope; both must pass.
"""

from enum import StrEnum

from app.models import Role


class Capability(StrEnum):
    TEAM_MANAGE = "team.manage"
    AUDIT_VIEW = "audit.view"
    CITY_MANAGE = "city.manage"
    PROPERTY_VIEW = "property.view"
    PROPERTY_CREATE = "property.create"
    PROPERTY_EDIT = "property.edit"
    UNIT_VIEW_INACTIVE = "unit.view_inactive"
    UNIT_STATUS = "unit.status"
    QR_VIEW = "qr.view"
    BOOKING_VIEW = "booking.view"
    # Create bookings, and edit the guest, guest count and notes.
    BOOKING_CREATE = "booking.create"
    # Price, dates, unit, source, cancelling, no-show, date blocks and conflicts.
    BOOKING_MANAGE = "booking.manage"
    # Links to outside calendars (PRD section 4: integrations are the owner's).
    ICAL_MANAGE = "ical.manage"
    # Owner only: creating units, activating/deactivating, names, unit type, tax rate, new QR codes.
    PROPERTY_ADMIN = "property.admin"
    # PRD section 4 "Record payments": owner, manager, reception. Money the guest paid directly.
    PAYMENT_RECORD = "payment.record"
    # Channel settlements, commissions and voiding entries: owner and manager only.
    PAYMENT_MANAGE = "payment.manage"
    # PRD section 4 "Expenses": owner and manager.
    EXPENSE_MANAGE = "expense.manage"
    # Money screen, today's money on Overview, commissions and net on bookings. Owner and manager
    # (assigned properties). Profit reports are a later milestone ("if allowed by owner").
    MONEY_VIEW = "money.view"
    # PRD 3.3 Settings "Business profile": the brand and contact details on vouchers. Owner only.
    BUSINESS_MANAGE = "business.manage"


_MATRIX: dict[Role, frozenset[Capability]] = {
    Role.OWNER: frozenset(Capability),
    # PRD: managers "Edit within property".
    Role.MANAGER: frozenset(
        {
            Capability.PROPERTY_VIEW,
            Capability.PROPERTY_EDIT,
            Capability.UNIT_VIEW_INACTIVE,
            Capability.UNIT_STATUS,
            Capability.QR_VIEW,
            Capability.BOOKING_VIEW,
            Capability.BOOKING_CREATE,
            Capability.BOOKING_MANAGE,
            Capability.PAYMENT_RECORD,
            Capability.PAYMENT_MANAGE,
            Capability.EXPENSE_MANAGE,
            Capability.MONEY_VIEW,
        }
    ),
    # PRD: reception creates bookings with limited edits; price and cancelling need a manager.
    Role.RECEPTION: frozenset(
        {
            Capability.PROPERTY_VIEW,
            Capability.BOOKING_VIEW,
            Capability.BOOKING_CREATE,
            Capability.PAYMENT_RECORD,
        }
    ),
    # PRD 3.5: own tasks only (Milestone 6). "Nothing else."
    Role.HOUSEKEEPING: frozenset(),
}


def capabilities_for(role: str) -> frozenset[Capability]:
    return _MATRIX[Role(role)]
