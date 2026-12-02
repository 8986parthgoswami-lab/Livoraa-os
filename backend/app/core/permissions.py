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
    # Owner only: creating units, activating/deactivating, names, unit type, tax rate, new QR codes.
    PROPERTY_ADMIN = "property.admin"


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
        }
    ),
    Role.RECEPTION: frozenset({Capability.PROPERTY_VIEW}),
    # PRD 3.5: own tasks only (Milestone 6). "Nothing else."
    Role.HOUSEKEEPING: frozenset(),
}


def capabilities_for(role: str) -> frozenset[Capability]:
    return _MATRIX[Role(role)]
