"""Reading and writing iCalendar text, and fetching it safely."""

import http.client
import ipaddress
import re
import socket
import ssl
import time as clock
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from hashlib import sha256
from urllib.parse import urljoin, urlsplit
from zoneinfo import ZoneInfo

MAX_BYTES = 2 * 1024 * 1024
MAX_EVENTS = 5000
# Short enough that "Read now" answers while the person waits.
TIMEOUT = 6
OWN_UID = "@livoraa-os"


class IcalError(Exception):
    """The message is safe to show: it never contains the link."""


@dataclass(frozen=True)
class Event:
    uid: str
    start: date
    end: date
    summary: str


# --- Reading --------------------------------------------------------------------------------


def _date(value: str, params: str, local: ZoneInfo) -> date:
    if re.fullmatch(r"\d{8}", value):
        return datetime.strptime(value, "%Y%m%d").date()
    match = re.fullmatch(r"(\d{8}T\d{6})(Z?)", value)
    if match is None:
        raise ValueError("date")
    moment = datetime.strptime(match[1], "%Y%m%dT%H%M%S")
    if match[2]:
        return moment.replace(tzinfo=UTC).astimezone(local).date()
    zone = re.search(r"TZID=\"?([^;\":]+)", params, re.IGNORECASE)
    if zone:
        try:
            return moment.replace(tzinfo=ZoneInfo(zone[1])).astimezone(local).date()
        except (KeyError, ValueError, OSError):
            return moment.date()  # An unknown zone name: use the date as written.
    return moment.date()


def parse(text: str, local: ZoneInfo) -> list[Event]:
    """All events, as whole nights on the property's calendar. Raises IcalError when unreadable.

    Anything not understood fails the whole read, so a booking is never silently left out.
    """
    lines = re.sub(r"\r?\n[ \t]", "", text.lstrip("﻿")).splitlines()
    marks = {line.strip().upper() for line in lines}
    if not {"BEGIN:VCALENDAR", "END:VCALENDAR"} <= marks:
        raise IcalError("The link did not return a complete calendar.")
    events: dict[str, Event] = {}
    fields: dict[str, tuple[str, str]] | None = None
    depth = 0
    for line in lines:
        mark = line.strip().upper()
        if mark == "BEGIN:VEVENT":
            fields, depth = {}, 0
        elif mark == "END:VEVENT" and fields is not None:
            event = _event(fields, local)
            if event is not None:
                events[event.uid] = event
                if len(events) > MAX_EVENTS:
                    raise IcalError("The calendar has too many events.")
            fields = None
        elif fields is not None:
            if mark.startswith("BEGIN:"):
                depth += 1
            elif mark.startswith("END:"):
                depth -= 1
            elif depth == 0:
                # Quoted parameter values may contain ":" or ";".
                match = re.match(r"([A-Za-z0-9-]+)((?:;[^\":;]+=(?:\"[^\"]*\"|[^\":;]*))*):", line)
                if match:
                    fields[match[1].upper()] = (line[match.end() :].strip(), match[2])
    if fields is not None:
        raise IcalError("The link did not return a complete calendar.")
    return list(events.values())


def _event(fields: dict[str, tuple[str, str]], local: ZoneInfo) -> Event | None:
    if fields.get("STATUS", ("", ""))[0].upper() == "CANCELLED":
        return None
    if "RRULE" in fields or "RDATE" in fields:
        raise IcalError("The calendar has repeating events, which are not supported.")
    try:
        start = _date(*fields["DTSTART"], local)
        if "DTEND" in fields:
            end = _date(*fields["DTEND"], local)
        elif "DURATION" in fields:
            match = re.fullmatch(r"P(?:(\d{1,4})W)?(?:(\d{1,5})D)?(T.*)?", fields["DURATION"][0])
            if match is None:
                raise ValueError("duration")
            end = start + timedelta(weeks=int(match[1] or 0), days=int(match[2] or 0))
        else:
            end = start + timedelta(days=1)
        end = max(end, start + timedelta(days=1))
    except (KeyError, ValueError, OverflowError) as exc:
        raise IcalError("The calendar has an event with dates that could not be read.") from exc
    summary = re.sub(r"[\x00-\x1f\x7f]", " ", fields.get("SUMMARY", ("", ""))[0])[:200]
    uid = fields.get("UID", ("", ""))[0] or f"no-uid-{start}-{end}-{summary}"
    if uid.endswith(OWN_UID):
        return None
    if "RECURRENCE-ID" in fields:
        uid += "#" + fields["RECURRENCE-ID"][0]
    if len(uid) > 255 or re.search(r"[\x00-\x1f\x7f]", uid):
        uid = "sha256-" + sha256(uid.encode()).hexdigest()
    return Event(uid, start, end, summary)


# --- Writing --------------------------------------------------------------------------------


def write(events: list[tuple[str, date, date, bool, datetime]]) -> str:
    """Each event: (id, start, end, is a block, changed at). Never includes guest details."""
    out = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//LIVORAA OS//Calendar//EN",
        "CALSCALE:GREGORIAN",
    ]
    for uid, start, end, block, changed in events:
        out += [
            "BEGIN:VEVENT",
            f"UID:{uid}{OWN_UID}",
            f"DTSTAMP:{changed.astimezone(UTC):%Y%m%dT%H%M%SZ}",
            f"DTSTART;VALUE=DATE:{start:%Y%m%d}",
            f"DTEND;VALUE=DATE:{end:%Y%m%d}",
            f"SUMMARY:{'Not available' if block else 'Reserved'}",
            "END:VEVENT",
        ]
    return "\r\n".join([*out, "END:VCALENDAR", ""])


# --- Fetching -------------------------------------------------------------------------------


class _PinnedConnection(http.client.HTTPSConnection):
    """Connects to an address that was already checked, so a name cannot change in between."""

    def __init__(self, host: str, address: str) -> None:
        self._tls = ssl.create_default_context()
        super().__init__(host, 443, timeout=TIMEOUT, context=self._tls)
        self._address = address

    def connect(self) -> None:
        raw = socket.create_connection((self._address, 443), timeout=TIMEOUT)
        self.sock = self._tls.wrap_socket(raw, server_hostname=self.host)


def public_address(host: str) -> str:
    try:
        found = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError) as exc:
        raise IcalError("The calendar's website was not found.") from exc
    addresses = [str(item[4][0]) for item in found]
    if not addresses:
        raise IcalError("The calendar's website was not found.")
    for address in addresses:
        ip = ipaddress.ip_address(address.split("%")[0])
        mapped = getattr(ip, "ipv4_mapped", None) or ip
        if not mapped.is_global or mapped.is_multicast:
            raise IcalError("That link points to a private network address.")
    return addresses[0]


def fetch(url: str) -> str:
    """Download a calendar. Only public HTTPS addresses, checked again after every redirect."""
    deadline = clock.monotonic() + TIMEOUT * 2
    for _ in range(4):
        if clock.monotonic() > deadline:
            raise IcalError("The calendar's website was too slow.")
        try:
            parts = urlsplit(url)
            port = parts.port
        except ValueError as exc:
            raise IcalError("The calendar link is not valid.") from exc
        if (
            parts.scheme != "https"
            or not parts.hostname
            or "@" in parts.netloc
            or port not in (None, 443)
        ):
            raise IcalError("The calendar link must start with https://")
        connection = _PinnedConnection(parts.hostname, public_address(parts.hostname))
        try:
            path = (parts.path or "/") + (f"?{parts.query}" if parts.query else "")
            connection.request(
                "GET", path, headers={"User-Agent": "calendar-sync", "Accept": "text/calendar"}
            )
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                url = urljoin(url, response.getheader("Location") or "")
                continue
            if response.status != 200:
                raise IcalError(f"The calendar's website answered with error {response.status}.")
            body = b""
            while chunk := response.read(65536):
                body += chunk
                if len(body) > MAX_BYTES:
                    raise IcalError("The calendar is too large.")
                if clock.monotonic() > deadline:
                    raise IcalError("The calendar's website was too slow.")
            return body.decode("utf-8", errors="replace")
        except (OSError, http.client.HTTPException, ValueError) as exc:
            raise IcalError("The calendar's website could not be reached.") from exc
        finally:
            connection.close()
    raise IcalError("The calendar link redirects too many times.")
