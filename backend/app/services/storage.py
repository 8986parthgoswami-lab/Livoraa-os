"""Private file storage. INTEGRATION BOUNDARY: production object storage is not chosen yet.

Files are never served directly; the API checks tenant and property access on every read.
To add a provider, implement Storage and return it from get_storage.
"""

import re
from pathlib import Path
from typing import Protocol

from app.core.config import get_settings

_KEY = re.compile(r"[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png)")


class Storage(Protocol):
    def save(self, key: str, data: bytes) -> None: ...
    def load(self, key: str) -> bytes | None: ...
    def delete(self, key: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path) -> None:
        self._root = root

    def _path(self, key: str) -> Path:
        if not _KEY.fullmatch(key):
            raise ValueError("Invalid storage key")
        return self._root / key

    def save(self, key: str, data: bytes) -> None:
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def load(self, key: str) -> bytes | None:
        try:
            return self._path(key).read_bytes()
        except FileNotFoundError:
            return None

    def delete(self, key: str) -> None:
        self._path(key).unlink(missing_ok=True)


def get_storage() -> Storage:
    return LocalStorage(Path(get_settings().upload_dir))
