"""Sign-in, session lifecycle, throttling, passwords, OTP, team rules and audit log."""

import time
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text, update
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app import cli
from app.api import auth as auth_api
from app.cli import create_business
from app.core.security import sha256
from app.db.session import get_engine
from app.models import AuditLog, AuthSession, Business, LoginOtp, User
from tests.integration.conftest import (
    HEADERS,
    PASSWORD,
    SignIn,
    Tenant,
    ids,
    unique,
)

pytestmark = pytest.mark.integration

NEW_PASSWORD = "copper-Window-47-rain"  # noqa: S105


def _login(c: TestClient, identifier: str | None, password: str = PASSWORD) -> int:
    body = {"identifier": identifier, "password": password}
    return c.post("/api/auth/login", json=body).status_code


# --- Sign-in --------------------------------------------------------------------------------


def test_login_by_email_or_phone_any_format(a: Tenant, anon: TestClient) -> None:
    assert a.owner.email and a.owner.phone
    assert _login(anon, a.owner.email.upper()) == 200
    assert _login(anon, a.owner.phone) == 200
    assert _login(anon, a.owner.phone[-10:]) == 200
    me = anon.get("/api/auth/me").json()
    assert me["role"] == "owner" and me["business_name"] == a.business.name
    assert "password_hash" not in me


def test_cookie_flags_and_token_stored_only_as_hash(
    a: Tenant, anon: TestClient, db: Session
) -> None:
    res = anon.post("/api/auth/login", json={"identifier": a.owner.email, "password": PASSWORD})
    cookie = res.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=lax" in cookie and "path=/" in cookie
    token = anon.cookies["livoraa_session"]
    assert token not in res.text
    stored = db.scalar(select(AuthSession).where(AuthSession.user_id == a.owner.id))
    assert stored is not None and stored.token_hash == sha256(token) != token


def test_cookie_is_secure_outside_development(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.config import Settings

    for env, secure in (("development", False), ("staging", True), ("production", True)):
        monkeypatch.setenv("APP_ENV", env)
        assert Settings(_env_file=None).cookie_secure is secure


def test_wrong_password_and_unknown_user_look_identical(a: Tenant, anon: TestClient) -> None:
    body = {"identifier": a.owner.email, "password": "wrong"}
    wrong = anon.post("/api/auth/login", json=body)
    unknown = anon.post(
        "/api/auth/login", json=body | {"identifier": f"{unique('x')}@example.test"}
    )
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


def test_inactive_user_or_business_cannot_sign_in(
    a: Tenant, b: Tenant, anon: TestClient, db: Session
) -> None:
    db.execute(update(User).where(User.id == a.manager.id).values(is_active=False))
    db.execute(update(Business).where(Business.id == b.business.id).values(is_active=False))
    db.commit()
    assert _login(anon, a.manager.email) == 401
    assert _login(anon, b.owner.email) == 401


def test_throttle_blocks_even_the_right_password(a: Tenant, b: Tenant, anon: TestClient) -> None:
    for _ in range(auth_api.MAX_FAILURES_PER_IDENTIFIER):
        assert _login(anon, a.owner.email, "wrong") == 401
    assert _login(anon, a.owner.email) == 429
    assert _login(anon, b.owner.email) == 200, "other accounts are unaffected"


def test_throttle_cannot_be_beaten_by_parallel_requests(
    a: Tenant, app: FastAPI, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(auth_api, "MAX_FAILURES_PER_IDENTIFIER", 3)

    def attempt(_: int) -> int:
        with TestClient(app, headers=HEADERS) as c:
            return _login(c, a.owner.email, "wrong")

    with ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(attempt, range(8)))
    assert codes.count(401) == 3 and codes.count(429) == 5


def test_throttle_by_ip(a: Tenant, anon: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth_api, "MAX_FAILURES_PER_IP", 3)
    for _ in range(3):
        assert _login(anon, f"{unique('x')}@example.test", "wrong") == 401
    assert _login(anon, a.owner.email) == 429


def test_request_header_required_on_changes(a: Tenant, app: FastAPI) -> None:
    with TestClient(app) as c:
        assert _login(c, a.owner.email) == 403


def test_validation_errors_never_echo_passwords(anon: TestClient) -> None:
    secret = "super-Secret-Value-99"  # noqa: S105
    res = anon.post("/api/auth/login", json={"password": secret, "oops": secret})
    assert res.status_code == 422 and secret not in res.text


def test_nul_bytes_are_handled(anon: TestClient, a: Tenant, sign_in: SignIn) -> None:
    assert _login(anon, "x\x00y") == 401
    assert _login(anon, "x\x00@example.test") == 401
    res = sign_in(a.owner).post("/api/cities", json={"name": "x\x00y", "state": "S"})
    assert res.status_code == 422


# --- Session lifecycle ----------------------------------------------------------------------


def test_logout_revokes_the_session_on_the_server(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    token = c.cookies["livoraa_session"]
    assert c.post("/api/auth/logout").status_code == 204
    c.cookies.set("livoraa_session", token)
    assert c.get("/api/auth/me").status_code == 401


def test_new_login_rotates_token(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    old = c.cookies["livoraa_session"]
    assert _login(c, a.owner.email) == 200
    assert c.cookies["livoraa_session"] != old
    c.cookies.clear()
    c.cookies.set("livoraa_session", old)
    assert c.get("/api/auth/me").status_code == 401


def test_idle_and_absolute_expiry(a: Tenant, sign_in: SignIn, db: Session) -> None:
    now = datetime.now(UTC)
    mine = update(AuthSession).where(AuthSession.user_id == a.owner.id)
    c = sign_in(a.owner)
    db.execute(mine.values(last_seen_at=now - timedelta(hours=71)))
    db.commit()
    assert c.get("/api/auth/me").status_code == 200, "still inside the idle limit"
    db.execute(mine.values(last_seen_at=now - timedelta(hours=73)))
    db.commit()
    assert c.get("/api/auth/me").status_code == 401
    db.execute(mine.values(last_seen_at=now, expires_at=now - timedelta(seconds=1)))
    db.commit()
    assert c.get("/api/auth/me").status_code == 401


def test_deactivating_a_member_ends_their_sessions(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    url = f"/api/team/{a.manager.id}"
    assert owner.patch(url, json={"is_active": False}).status_code == 200
    assert manager.get("/api/auth/me").status_code == 401
    assert owner.patch(url, json={"is_active": True}).status_code == 200
    assert manager.get("/api/auth/me").status_code == 401, "old session must not come back"


def test_role_change_ends_sessions(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    res = owner.patch(f"/api/team/{a.manager.id}", json={"role": "housekeeping"})
    assert res.status_code == 200
    assert manager.get("/api/properties").status_code == 401
    assert sign_in(a.manager).get("/api/properties").status_code == 403


# --- Passwords ------------------------------------------------------------------------------


def test_change_password_signs_out_other_devices(a: Tenant, sign_in: SignIn) -> None:
    c, other = sign_in(a.owner), sign_in(a.owner)
    body = {"current_password": PASSWORD, "new_password": NEW_PASSWORD}
    assert c.post("/api/auth/change-password", json=body).status_code == 204
    assert c.get("/api/auth/me").status_code == 200
    assert other.get("/api/auth/me").status_code == 401
    assert _login(other, a.owner.email) == 401
    assert _login(other, a.owner.email, NEW_PASSWORD) == 200


@pytest.mark.parametrize(
    "bad", ["short-1", "aaaaaaaaaaaaaaaa", "MyPassword-12345", "Test-owner-lamp-31", PASSWORD]
)
def test_weak_passwords_rejected(bad: str, a: Tenant, sign_in: SignIn) -> None:
    body = {"current_password": PASSWORD, "new_password": bad}
    c = sign_in(a.owner)
    assert c.post("/api/auth/change-password", json=body).status_code == 400
    body = {"current_password": "wrong", "new_password": NEW_PASSWORD}
    assert c.post("/api/auth/change-password", json=body).status_code == 400


def test_new_member_must_replace_temporary_password(a: Tenant, sign_in: SignIn) -> None:
    owner = sign_in(a.owner)
    email = f"{unique('new')}@example.test"
    res = owner.post(
        "/api/team",
        json={
            "full_name": "New Manager",
            "role": "manager",
            "email": email,
            "property_ids": [str(a.p2.id)],
        },
    )
    assert res.status_code == 201
    temp = res.json()["temporary_password"]
    assert temp not in owner.get("/api/audit").text
    assert temp not in owner.get("/api/team").text
    user = User(email=email)
    c = sign_in(user, temp)
    assert c.get("/api/auth/me").json()["must_change_password"] is True
    blocked = c.get("/api/properties")
    assert blocked.status_code == 403 and blocked.json()["detail"] == "password_change_required"
    body = {"current_password": temp, "new_password": NEW_PASSWORD}
    assert c.post("/api/auth/change-password", json=body).status_code == 204
    assert ids(c.get("/api/properties")) == {str(a.p2.id)}


def test_reset_password(a: Tenant, sign_in: SignIn, anon: TestClient) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    res = owner.post(f"/api/team/{a.manager.id}/reset-password")
    assert res.status_code == 200
    assert manager.get("/api/auth/me").status_code == 401
    assert _login(anon, a.manager.email) == 401
    assert _login(anon, a.manager.email, res.json()["temporary_password"]) == 200


# --- Team rules -----------------------------------------------------------------------------


def test_owner_cannot_lock_themselves_out(a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    url = f"/api/team/{a.owner.id}"
    assert c.patch(url, json={"is_active": False}).status_code == 409
    assert c.patch(url, json={"role": "manager"}).status_code == 409


def test_two_owners_removing_each_other_leaves_one(a: Tenant, sign_in: SignIn, db: Session) -> None:
    db.execute(update(User).where(User.id == a.manager.id).values(role="owner"))
    db.commit()
    one, two = sign_in(a.owner), sign_in(a.manager)
    jobs = [(one, a.manager.id), (two, a.owner.id)]
    # Hold the team lock until both requests are waiting on it, so they truly overlap.
    db.scalar(
        select(Business.id).where(Business.id == a.business.id).with_for_update(key_share=True)
    )
    waiting_sql = text(
        "SELECT count(*) FROM pg_stat_activity "
        "WHERE datname = current_database() AND wait_event_type = 'Lock'"
    )
    with ThreadPoolExecutor(2) as pool:
        futures = [
            pool.submit(c.patch, f"/api/team/{uid}", json={"is_active": False}) for c, uid in jobs
        ]
        deadline = time.monotonic() + 10
        waiting = 0
        while waiting < 2 and time.monotonic() < deadline:
            time.sleep(0.05)
            # A fresh connection each time: one transaction keeps seeing its first snapshot.
            with get_engine().connect() as probe:
                waiting = probe.scalar(waiting_sql) or 0
        db.rollback()
        codes = sorted(f.result().status_code for f in futures)
    assert waiting == 2, "both requests must queue for the team lock"
    assert codes == [200, 403]
    active = db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.business_id == a.business.id, User.role == "owner", User.is_active)
    )
    assert active == 1


def test_login_details_required_and_unique(a: Tenant, b: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    base = {"full_name": "Someone", "role": "housekeeping"}
    assert c.post("/api/team", json=base).status_code == 422
    body = base | {"role": "manager", "phone": "9876500000"}
    assert c.post("/api/team", json=body).status_code == 422
    assert c.post("/api/team", json=base | {"phone": "12"}).status_code == 422
    taken = c.post("/api/team", json=base | {"email": b.owner.email})
    assert taken.status_code == 409 and b.business.name not in taken.text
    res = c.patch(f"/api/team/{a.manager.id}", json={"email": None})
    assert res.status_code == 422


# --- OTP (no real delivery provider) --------------------------------------------------------


class _Capture:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def send(self, phone: str, code: str) -> None:
        self.sent.append((phone, code))


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Capture]:
    capture = _Capture()
    monkeypatch.setattr(auth_api, "get_otp_sender", lambda: capture)
    yield capture


def test_otp_is_refused_until_a_provider_is_connected(a: Tenant, anon: TestClient) -> None:
    res = anon.post("/api/auth/otp/request", json={"phone": a.housekeeping.phone})
    assert res.status_code == 503


def test_otp_sign_in_is_single_use(a: Tenant, anon: TestClient, outbox: _Capture) -> None:
    phone = a.housekeeping.phone
    assert anon.post("/api/auth/otp/request", json={"phone": phone}).status_code == 202
    body = {"phone": phone, "code": outbox.sent[0][1]}
    assert anon.post("/api/auth/otp/verify", json=body).status_code == 200
    assert anon.get("/api/auth/me").json()["role"] == "housekeeping"
    assert anon.post("/api/auth/otp/verify", json=body).status_code == 401


def test_otp_wrong_guesses_burn_the_code(a: Tenant, anon: TestClient, outbox: _Capture) -> None:
    phone = a.reception.phone
    anon.post("/api/auth/otp/request", json={"phone": phone})
    code = outbox.sent[0][1]
    wrong = "000000" if code != "000000" else "000001"
    for _ in range(auth_api.MAX_OTP_ATTEMPTS):
        res = anon.post("/api/auth/otp/verify", json={"phone": phone, "code": wrong})
        assert res.status_code == 401
    res = anon.post("/api/auth/otp/verify", json={"phone": phone, "code": code})
    assert res.status_code == 401


def test_otp_expires_and_requests_are_limited(
    a: Tenant, anon: TestClient, outbox: _Capture, db: Session
) -> None:
    phone = a.reception.phone
    anon.post("/api/auth/otp/request", json={"phone": phone})
    db.execute(
        update(LoginOtp)
        .where(LoginOtp.user_id == a.reception.id)
        .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
    )
    db.commit()
    body = {"phone": phone, "code": outbox.sent[0][1]}
    assert anon.post("/api/auth/otp/verify", json=body).status_code == 401
    for _ in range(auth_api.MAX_OTP_REQUESTS - 1):
        assert anon.post("/api/auth/otp/request", json={"phone": phone}).status_code == 202
    assert anon.post("/api/auth/otp/request", json={"phone": phone}).status_code == 429


def test_otp_not_available_to_owners_managers_or_strangers(
    a: Tenant, anon: TestClient, outbox: _Capture
) -> None:
    replies = [
        anon.post("/api/auth/otp/request", json={"phone": p})
        for p in (a.owner.phone, a.manager.phone, "+919000000001", a.reception.phone)
    ]
    assert {r.status_code for r in replies} == {202}
    assert len({r.text for r in replies}) == 1
    assert [p for p, _ in outbox.sent] == [a.reception.phone]


# --- Audit log ------------------------------------------------------------------------------


def test_changes_are_audited_with_actor(a: Tenant, sign_in: SignIn) -> None:
    owner, manager = sign_in(a.owner), sign_in(a.manager)
    manager.patch(f"/api/properties/{a.p1.id}", json={"accent_color": "#2F4A36"})
    owner.patch(f"/api/team/{a.reception.id}", json={"role": "housekeeping"})
    rows = owner.get("/api/audit").json()
    by_action = {r["action"]: r for r in rows}
    assert by_action["property.updated"]["actor_name"] == "Test manager"
    assert by_action["property.updated"]["details"] == {"accent_color": [None, "#2f4a36"]}
    assert by_action["team.member_updated"]["details"] == {"role": ["reception", "housekeeping"]}
    page = owner.get("/api/audit", params={"limit": 1}).json()
    older = owner.get("/api/audit", params={"limit": 1, "before_id": page[0]["id"]}).json()
    assert older[0]["id"] < page[0]["id"]


def test_refused_change_leaves_no_audit_entry(a: Tenant, sign_in: SignIn, db: Session) -> None:
    sign_in(a.manager).patch(f"/api/properties/{a.p1.id}", json={"name": "No", "address": "No"})
    count = db.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.business_id == a.business.id, AuditLog.action == "property.updated")
    )
    assert count == 0


@pytest.mark.parametrize(
    "sql",
    ["UPDATE audit_logs SET action = 'x'", "DELETE FROM audit_logs", "TRUNCATE audit_logs"],
)
def test_audit_log_is_append_only(sql: str, a: Tenant, db: Session) -> None:
    with pytest.raises(DBAPIError, match="append-only"):
        db.execute(text(sql))
    db.rollback()


# --- First owner ----------------------------------------------------------------------------


def test_cli_creates_a_working_owner(db: Session, anon: TestClient) -> None:
    email = f"{unique('first')}@example.test"
    with pytest.raises(ValueError, match="at least 12"):
        create_business(db, business_name="B", owner_name="O", email=email, password="short")  # noqa: S106
    create_business(
        db, business_name="B", owner_name="First Owner", email=email, password=NEW_PASSWORD
    )
    assert _login(anon, email, NEW_PASSWORD) == 200
    assert anon.get("/api/properties").json() == []


def _run_cli(
    monkeypatch: pytest.MonkeyPatch, email: str, *args: str, passwords: tuple[str, ...] = ()
) -> int:
    answers = iter(["Sample Business", "Asha Sample", email])
    typed = iter(passwords)
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    monkeypatch.setattr("getpass.getpass", lambda _: next(typed))
    monkeypatch.setattr("sys.argv", ["app.cli", "create-business", *args])
    return cli.main()


def test_cli_temporary_password_must_be_replaced(
    db: Session,
    anon: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    email = f"{unique('temp')}@example.test"
    assert _run_cli(monkeypatch, email, "--temporary-password") == 0
    temp = capsys.readouterr().out.split("shown only once): ")[1].split()[0]
    assert len(temp) >= 12
    assert _login(anon, email, temp) == 200
    assert anon.get("/api/auth/me").json()["must_change_password"] is True
    assert anon.get("/api/properties").status_code == 403
    body = {"current_password": temp, "new_password": NEW_PASSWORD}
    assert anon.post("/api/auth/change-password", json=body).status_code == 204
    assert anon.get("/api/properties").status_code == 200
    assert _login(anon, email, temp) == 401
    user = db.scalar(select(User).where(User.email == email))
    assert user is not None and user.role == "owner" and temp not in user.password_hash


def test_cli_mismatch_saves_nothing(
    db: Session, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    email = f"{unique('typo')}@example.test"
    assert _run_cli(monkeypatch, email, passwords=(NEW_PASSWORD, "something-else")) == 1
    output = capsys.readouterr()
    assert "Nothing was saved" in output.err and NEW_PASSWORD not in output.out + output.err
    assert db.scalar(select(User).where(User.email == email)) is None
