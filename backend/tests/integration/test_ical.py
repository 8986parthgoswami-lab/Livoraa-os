"""iCal reading, writing, syncing and conflict alerts. No outside website is contacted."""

import socket
import uuid
from datetime import date, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import AuditLog, CalendarEntry, IcalFeed
from app.services import ical, ical_sync
from app.services.ical import IcalError
from tests.integration.conftest import SignIn, Tenant
from tests.integration.test_bookings import BASE, booking, day, make

IST = ZoneInfo("Asia/Kolkata")
URL = "https://calendar.example.test/ical/secret-key-123.ics"


def event(uid: str, start: int, end: int, summary: str = "Reserved", extra: str = "") -> str:
    def ymd(n: int) -> str:
        return (BASE + timedelta(days=n)).strftime("%Y%m%d")

    return (
        f"BEGIN:VEVENT\r\nUID:{uid}\r\nDTSTART;VALUE=DATE:{ymd(start)}\r\n"
        f"DTEND;VALUE=DATE:{ymd(end)}\r\nSUMMARY:{summary}\r\n{extra}END:VEVENT\r\n"
    )


def cal(*events: str) -> str:
    return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\n" + "".join(events) + "END:VCALENDAR\r\n"


def one(lines: str) -> ical.Event:
    events = ical.parse(cal(f"BEGIN:VEVENT\r\n{lines}\r\nEND:VEVENT\r\n"), IST)
    assert len(events) == 1
    return events[0]


# --- Reading text ---------------------------------------------------------------------------


def test_reads_dates_times_and_long_lines() -> None:
    e = one(
        "UID:a\r\nDTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270108\r\nSUMMARY:Res\r\n erved"
    )
    assert (e.start, e.end, e.summary) == (date(2027, 1, 5), date(2027, 1, 8), "Reserved")
    # 20:00 UTC is already the next day in India.
    e = one("UID:a\r\nDTSTART:20270105T200000Z\r\nDTEND:20270107T053000Z")
    assert (e.start, e.end) == (date(2027, 1, 6), date(2027, 1, 7))
    e = one('UID:a\r\nDTSTART;TZID="America/New_York":20270105T180000\r\nDURATION:P2D')
    assert (e.start, e.end) == (date(2027, 1, 6), date(2027, 1, 8))
    e = one("UID:a\r\nDTSTART;TZID=Made/Up:20270105T180000")
    assert (e.start, e.end) == (date(2027, 1, 5), date(2027, 1, 6))
    e = one("UID:a\r\nDTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270105")
    assert e.end == date(2027, 1, 6)


def test_skips_cancelled_and_our_own_events_and_alarms() -> None:
    alarm = "BEGIN:VALARM\r\nDTSTART:20200101\r\nUID:z\r\nEND:VALARM\r\n"
    events = ical.parse(
        cal(
            event("a", 0, 1, extra=alarm),
            event("b", 0, 1, extra="STATUS:CANCELLED\r\n"),
            event("c@livoraa-os", 0, 1),
            event("d" * 400, 0, 1),
            event("", 2, 3),
        ),
        IST,
    )
    assert [e.uid[:6] for e in events] == ["a", "sha256", "no-uid"]
    assert events[0].start == BASE


@pytest.mark.parametrize(
    "text_",
    [
        "",
        "<html>Sign in</html>",
        "BEGIN:VCALENDAR\r\n" + event("a", 0, 1),  # cut off
        "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nEND:VCALENDAR\r\n",
        cal("BEGIN:VEVENT\r\nUID:a\r\nEND:VEVENT\r\n"),
        cal("BEGIN:VEVENT\r\nUID:a\r\nDTSTART:soon\r\nEND:VEVENT\r\n"),
        cal("BEGIN:VEVENT\r\nUID:a\r\nDTSTART;VALUE=DATE:20270230\r\nEND:VEVENT\r\n"),
        cal(event("a", 0, 1, extra="RRULE:FREQ=DAILY\r\n")),
    ],
)
def test_unreadable_calendars_fail_as_a_whole(text_: str) -> None:
    with pytest.raises(IcalError):
        ical.parse(text_, IST)


def test_what_we_write_can_be_read_back() -> None:
    from datetime import UTC, datetime

    out = ical.write([("x", BASE, BASE + timedelta(days=2), False, datetime.now(UTC))])
    assert "\r\nSUMMARY:Reserved\r\n" in out
    assert ical.parse(out, IST) == []  # our own events are never imported
    back = ical.parse(out.replace("@livoraa-os", "@other"), IST)
    assert (back[0].start, back[0].end) == (BASE, BASE + timedelta(days=2))


# --- Fetching safely ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.5",
        "192.168.1.1",
        "172.16.0.1",
        "169.254.169.254",
        "0.0.0.0",  # noqa: S104
        "100.64.0.1",
        "::1",
        "fe80::1",
        "fd00::1",
        "::ffff:127.0.0.1",
        "224.0.0.1",
    ],
)
def test_private_addresses_are_refused(address: str, monkeypatch: pytest.MonkeyPatch) -> None:
    def fake(*_: Any, **__: Any) -> Any:
        return [(0, 0, 0, "", ("8.8.8.8", 443)), (0, 0, 0, "", (address, 443))]

    monkeypatch.setattr(socket, "getaddrinfo", fake)
    with pytest.raises(IcalError, match="private"):
        ical.fetch("https://calendar.example.test/x.ics")


@pytest.mark.parametrize(
    "url",
    [
        "http://calendar.example.test/x",
        "file:///etc/passwd",
        "https://user@calendar.example.test/x",
        "https://calendar.example.test:8443/x",
        "https://calendar.example.test:bad/x",
        "https:///x",
    ],
)
def test_only_plain_https_links(url: str) -> None:
    with pytest.raises(IcalError):
        ical.fetch(url)


class FakeResponse:
    def __init__(self, status: int, body: bytes = b"", location: str | None = None) -> None:
        self.status, self._body, self._location = status, body, location

    def getheader(self, _: str) -> str | None:
        return self._location

    def read(self, n: int) -> bytes:
        out, self._body = self._body[:n], self._body[n:]
        return out


def _answers(monkeypatch: pytest.MonkeyPatch, *responses: FakeResponse) -> list[str]:
    asked: list[str] = []
    queue = list(responses)

    class Connection:
        def __init__(self, host: str, address: str) -> None:
            self.host = host

        def request(self, _: str, path: str, headers: dict[str, str]) -> None:
            asked.append(self.host + path)

        def getresponse(self) -> FakeResponse:
            return queue.pop(0)

        def close(self) -> None:
            pass

    def resolve(host: str) -> str:
        if host.startswith("inside"):
            raise IcalError("That link points to a private network address.")
        return "8.8.8.8"

    monkeypatch.setattr(ical, "_PinnedConnection", Connection)
    monkeypatch.setattr(ical, "public_address", resolve)
    return asked


def test_redirects_are_checked_again(monkeypatch: pytest.MonkeyPatch) -> None:
    asked = _answers(monkeypatch, FakeResponse(302, location="/b"), FakeResponse(200, b"ok"))
    assert ical.fetch("https://one.example.test/a?k=1") == "ok"
    assert asked == ["one.example.test/a?k=1", "one.example.test/b"]
    _answers(monkeypatch, FakeResponse(302, location="https://inside.example.test/"))
    with pytest.raises(IcalError, match="private"):
        ical.fetch("https://one.example.test/a")
    _answers(monkeypatch, FakeResponse(302, location="http://one.example.test/"))
    with pytest.raises(IcalError, match="https"):
        ical.fetch("https://one.example.test/a")
    _answers(monkeypatch, *[FakeResponse(302, location="/a") for _ in range(9)])
    with pytest.raises(IcalError, match="too many"):
        ical.fetch("https://one.example.test/a")


def test_errors_and_huge_answers_are_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    _answers(monkeypatch, FakeResponse(404))
    with pytest.raises(IcalError, match="404"):
        ical.fetch("https://one.example.test/a")
    _answers(monkeypatch, FakeResponse(200, b"x" * (ical.MAX_BYTES + 1)))
    with pytest.raises(IcalError, match="too large"):
        ical.fetch("https://one.example.test/a")


# --- Syncing --------------------------------------------------------------------------------


class Outside:
    """Stands in for Airbnb: set .text (or .error) and sync."""

    def __init__(self) -> None:
        self.text = cal()
        self.error: Exception | None = None

    def __call__(self, url: str) -> str:
        if self.error:
            raise self.error
        return self.text


@pytest.fixture
def outside(monkeypatch: pytest.MonkeyPatch) -> Outside:
    fake = Outside()
    monkeypatch.setattr(ical, "fetch", fake)
    return fake


def ical_path(t: Tenant) -> str:
    return f"/api/properties/{t.p1.id}/units/{t.unit1.id}/ical"


def link(c: TestClient, t: Tenant, source: str = "airbnb", url: str = URL) -> str:
    res = c.post(f"{ical_path(t)}/feeds", json={"source": source, "url": url})
    assert res.status_code == 201, res.text
    return str(res.json()["id"])


def sync(feed: str) -> None:
    ical_sync.sync_feed(uuid.UUID(feed))


def entries(c: TestClient) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = c.get(f"/api/calendar?start={day(-5)}&days=60").json()["entries"]
    return rows


def spans(c: TestClient) -> list[tuple[str, str, bool]]:
    return [(e["kind"], e["start_date"], e["overlapping"]) for e in entries(c)]


@pytest.mark.integration
def test_import_takes_the_dates_and_frees_them_again(
    outside: Outside, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("e1", 0, 3), event("e2", 5, 7))
    feed = link(c, a)
    assert spans(c) == [("import", day(0), False), ("import", day(5), False)]
    res = c.post("/api/bookings", json=booking(a, 2, 4))
    assert res.status_code == 409 and "Airbnb" in res.text
    sync(feed)
    sync(feed)
    assert len(entries(c)) == 2  # reading again adds nothing
    outside.text = cal(event("e2", 6, 8))
    sync(feed)
    assert spans(c) == [("import", day(6), False)]
    make(c, a, 0, 6)


@pytest.mark.integration
def test_event_that_moves_to_a_new_id_is_not_a_conflict(
    outside: Outside, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("old", 0, 3))
    feed = link(c, a)
    outside.text = cal(event("new", 0, 3))
    sync(feed)
    assert spans(c) == [("import", day(0), False)]
    assert c.get("/api/conflicts").json() == []


@pytest.mark.integration
def test_swapped_dates_are_not_a_conflict(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("x", 0, 3), event("y", 3, 6))
    feed = link(c, a)
    outside.text = cal(event("x", 3, 6), event("y", 0, 3))
    sync(feed)
    assert c.get("/api/conflicts").json() == []
    assert [s[2] for s in spans(c)] == [False, False]


@pytest.mark.integration
def test_conflict_is_flagged_and_clears_when_solved(
    outside: Outside, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.manager)
    mine = make(c, a, 0, 3)
    outside.text = cal(event("e1", 2, 5))
    link(sign_in(a.owner), a)
    found = c.get("/api/conflicts").json()
    assert len(found) == 1
    assert found[0]["entry"]["alert"] == "overlap"
    assert [x["id"] for x in found[0]["clashes"]] == [mine["id"]]
    assert spans(c)[1] == ("import", day(2), True)
    # The booking that came first keeps its dates.
    assert c.get(f"/api/bookings/{mine['id']}").json()["status"] == "confirmed"
    c.post(f"/api/bookings/{mine['id']}/cancel", json={})
    assert c.get("/api/conflicts").json() == []
    assert spans(c) == [("import", day(2), False)]
    assert c.post("/api/bookings", json=booking(a, 4, 6)).status_code == 409


@pytest.mark.integration
def test_moving_the_booking_also_clears_the_conflict(
    outside: Outside, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    mine = make(c, a, 0, 3)
    outside.text = cal(event("e1", 2, 5))
    link(c, a)
    moved = c.patch(f"/api/bookings/{mine['id']}", json={"end_date": day(2)})
    assert moved.status_code == 200
    assert c.get("/api/conflicts").json() == []
    assert spans(c)[1] == ("import", day(2), False)


@pytest.mark.integration
def test_dismissed_conflict_stays_dismissed(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    make(c, a, 0, 3)
    outside.text = cal(event("e1", 2, 5))
    feed = link(c, a)
    found = c.get("/api/conflicts").json()[0]["entry"]["id"]
    assert sign_in(a.reception).post(f"/api/conflicts/{found}/dismiss").status_code == 403
    assert c.post(f"/api/conflicts/{found}/dismiss").status_code == 204
    sync(feed)
    assert c.get("/api/conflicts").json() == []
    outside.text = cal(event("e1", 1, 5))  # new dates: worth asking again
    sync(feed)
    assert len(c.get("/api/conflicts").json()) == 1


@pytest.mark.integration
def test_airbnb_copy_of_our_own_booking_is_not_a_conflict(
    outside: Outside, a: Tenant, sign_in: SignIn
) -> None:
    c = sign_in(a.owner)
    make(c, a, 0, 3)
    make(c, a, 3, 5)
    outside.text = cal(event("copy", 0, 5, "Airbnb (Not available)"))
    feed = link(c, a)
    assert c.get("/api/conflicts").json() == [] and len(entries(c)) == 2
    # A real reservation, or one night more, is a conflict.
    outside.text = cal(event("real", 0, 5, "Reserved"))
    sync(feed)
    assert len(c.get("/api/conflicts").json()) == 1
    outside.text = cal(event("more", 0, 6, "Airbnb (Not available)"))
    sync(feed)
    assert len(c.get("/api/conflicts").json()) == 1


@pytest.mark.integration
def test_two_platforms_selling_the_same_night(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("e1", 0, 3))
    first = link(c, a)
    outside.text = cal(event("e2", 1, 4))
    link(c, a, "booking_com", URL + "?b")
    assert spans(c) == [("import", day(0), False), ("import", day(1), True)]
    assert len(c.get("/api/conflicts").json()) == 1
    outside.text = cal()
    sync(first)
    assert spans(c) == [("import", day(1), False)]


@pytest.mark.integration
def test_imported_event_becomes_a_booking(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    owner, c = sign_in(a.owner), sign_in(a.reception)
    outside.text = cal(event("e1", 0, 3))
    feed = link(owner, a)
    found = entries(c)[0]["id"]
    body = booking(a, 0, 3, source="airbnb", import_id=found)
    assert c.post("/api/bookings", json=body | {"end_date": day(4)}).status_code == 422
    res = c.post("/api/bookings", json=body)
    assert res.status_code == 201 and res.json()["id"] == found
    assert c.post("/api/bookings", json=body).status_code == 404
    sync(feed)
    assert spans(c) == [("booking", day(0), False)] and c.get("/api/conflicts").json() == []
    # Airbnb changes the dates: the booking stays, and a person is told.
    outside.text = cal(event("e1", 0, 4))
    sync(feed)
    alert = c.get("/api/conflicts").json()[0]
    assert alert["entry"]["alert"] == "dates_changed" and alert["external_end"] == day(4)
    fixed = owner.patch(f"/api/bookings/{found}", json={"end_date": day(4)})
    assert fixed.json()["alert"] is None
    # Airbnb cancels it.
    outside.text = cal()
    sync(feed)
    assert c.get("/api/conflicts").json()[0]["entry"]["alert"] == "removed_at_source"
    assert c.get(f"/api/bookings/{found}").json()["status"] == "confirmed"
    outside.text = cal(event("e1", 0, 4))
    sync(feed)
    assert c.get("/api/conflicts").json() == []


@pytest.mark.integration
def test_import_of_another_property_cannot_be_used(
    outside: Outside, a: Tenant, b: Tenant, sign_in: SignIn
) -> None:
    outside.text = cal(event("e1", 0, 3))
    link(sign_in(b.owner), b)
    found = entries(sign_in(b.owner))[0]["id"]
    res = sign_in(a.owner).post("/api/bookings", json=booking(a, 0, 3, import_id=found))
    assert res.status_code == 404


@pytest.mark.integration
@pytest.mark.parametrize(
    "broken", [IcalError("The calendar's website could not be reached."), RuntimeError(URL)]
)
def test_failed_read_keeps_the_dates(
    broken: Exception,
    outside: Outside,
    a: Tenant,
    sign_in: SignIn,
    caplog: pytest.LogCaptureFixture,
) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("e1", 0, 3))
    feed = link(c, a)
    outside.error = broken
    sync(feed)
    shown = c.get(ical_path(a)).json()["feeds"][0]
    assert shown["last_error"] and shown["last_success_at"] < shown["last_attempt_at"]
    assert "secret" not in str(shown) and "secret" not in caplog.text
    outside.error, outside.text = None, "<html>Sign in</html>"
    sync(feed)
    assert spans(c) == [("import", day(0), False)]
    outside.text = cal(event("e1", 0, 3))
    sync(feed)
    assert c.get(ical_path(a)).json()["feeds"][0]["last_error"] is None


@pytest.mark.integration
def test_links_are_secret_and_owner_only(
    outside: Outside, a: Tenant, sign_in: SignIn, db: Session
) -> None:
    c = sign_in(a.owner)
    res = c.post(f"{ical_path(a)}/feeds", json={"source": "airbnb", "url": URL})
    assert "secret-key" not in res.text and "calendar.example.test" in res.text
    assert "secret-key" not in c.get(ical_path(a)).text
    again = c.post(f"{ical_path(a)}/feeds", json={"source": "airbnb", "url": URL})
    assert again.status_code == 409
    logged = db.scalars(select(AuditLog.details).where(AuditLog.business_id == a.business.id)).all()
    assert "secret-key" not in str(logged)
    for bad in ("http://x.test/a", "https://u@x.test/a", "ftp://x"):
        body = {"source": "airbnb", "url": bad}
        assert c.post(f"{ical_path(a)}/feeds", json=body).status_code == 422
    own = c.get(ical_path(a)).json()["export_url"].replace("http://", "https://")
    body = {"source": "other", "url": own}
    assert c.post(f"{ical_path(a)}/feeds", json=body).status_code == 422


@pytest.mark.integration
def test_sync_now_cannot_be_used_to_flood(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    feed = link(c, a)
    assert c.post(f"/api/ical/feeds/{feed}/sync").status_code == 429


@pytest.mark.integration
def test_removing_a_link_frees_its_dates(outside: Outside, a: Tenant, sign_in: SignIn) -> None:
    c = sign_in(a.owner)
    outside.text = cal(event("e1", 0, 3), event("e2", 5, 6))
    feed = link(c, a)
    found = entries(c)[1]["id"]
    res = c.post("/api/bookings", json=booking(a, 5, 6, import_id=found))
    assert res.status_code == 201
    assert c.post(f"/api/ical/feeds/{feed}/remove").status_code == 204
    assert spans(c) == [("booking", day(5), False)]
    sync(feed)
    assert len(entries(c)) == 1
    assert c.post(f"/api/ical/feeds/{feed}/remove").status_code == 404


@pytest.mark.integration
def test_background_sync_reads_only_what_is_due(
    outside: Outside, a: Tenant, sign_in: SignIn, db: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ICAL_SYNC_MINUTES", "20")
    from app.core.config import get_settings

    get_settings.cache_clear()
    db.execute(text("UPDATE ical_feeds SET is_active = false"))
    db.commit()
    c = sign_in(a.owner)
    feed = link(c, a)
    outside.text = cal(event("e1", 0, 3))
    ical_sync.sync_due()
    assert entries(c) == []  # read moments ago
    db.execute(
        text("UPDATE ical_feeds SET last_attempt_at = now() - interval '21 minutes' WHERE id = :i"),
        {"i": feed},
    )
    db.commit()
    ical_sync.sync_due()
    assert len(entries(c)) == 1


# --- Export ---------------------------------------------------------------------------------


@pytest.mark.integration
def test_export_shows_dates_only(
    outside: Outside, a: Tenant, sign_in: SignIn, anon: TestClient, db: Session
) -> None:
    c = sign_in(a.owner)
    make(c, a, 0, 3, guest_name="Private Person", guest_phone="9876543210", notes="VIP")
    gone = make(c, a, 4, 5)
    c.post(f"/api/bookings/{gone['id']}/cancel", json={})
    keep = ("property_id", "unit_id", "start_date", "end_date")
    blocked = {k: v for k, v in booking(a, 8, 9).items() if k in keep} | {"reason": "Secret why"}
    assert c.post("/api/blocks", json=blocked).status_code == 201
    outside.text = cal(event("e1", 12, 14))
    link(c, a)
    url = c.get(ical_path(a)).json()["export_url"]
    path = url[url.index("/api/") :]
    res = anon.get(path)
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/calendar")
    for private in ("Private", "98765", "VIP", "Secret", a.p1.name, "LV-1001"):
        assert private not in res.text
    back = ical.parse(res.text.replace("@livoraa-os", ""), IST)
    # The imported event is not passed on.
    assert [(e.start.isoformat(), e.summary) for e in back] == [
        (day(0), "Reserved"),
        (day(8), "Not available"),
    ]
    assert c.post(f"{ical_path(a)}/replace").status_code == 204
    assert anon.get(path).status_code == 404
    assert anon.get("/api/ical/guess.ics").status_code == 404
    url = c.get(ical_path(a)).json()["export_url"]
    db.execute(text("UPDATE units SET is_active = false WHERE id = :i"), {"i": a.unit1.id})
    db.commit()
    assert anon.get(url[url.index("/api/") :]).status_code == 404


@pytest.mark.integration
def test_feed_belongs_to_its_unit_in_the_database(
    outside: Outside, a: Tenant, b: Tenant, sign_in: SignIn, db: Session
) -> None:
    feed = db.get_one(IcalFeed, uuid.UUID(link(sign_in(b.owner), b)))
    db.add(
        CalendarEntry(
            business_id=a.business.id,
            property_id=a.p1.id,
            unit_id=a.unit1.id,
            kind="import",
            feed_id=feed.id,
            external_uid="x",
            start_date=BASE,
            end_date=BASE + timedelta(days=1),
        )
    )
    with pytest.raises(Exception, match="fk_calendar_entries_feed_same_business"):
        db.commit()
    db.rollback()
