"""Role permissions (PRD section 4), limited to what exists in Milestone 1.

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
    # Creating units, and activating/deactivating properties or units: owner only.
    PROPERTY_ADMIN = "property.admin"


_MATRIX: dict[Role, frozenset[Capability]] = {
    Role.OWNER: frozenset(Capability),
    # PRD: managers "Edit within property".
    Role.MANAGER: frozenset({Capability.PROPERTY_VIEW, Capability.PROPERTY_EDIT}),
    Role.RECEPTION: frozenset({Capability.PROPERTY_VIEW}),
    # PRD 3.5: own tasks only (Milestone 6). "Nothing else."
    Role.HOUSEKEEPING: frozenset(),
}


def capabilities_for(role: str) -> frozenset[Capability]:
    return _MATRIX[Role(role)]
