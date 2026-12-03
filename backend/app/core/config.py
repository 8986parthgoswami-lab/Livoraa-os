"""Application settings, loaded from environment variables (and backend/.env in development).

No secrets have defaults here: DATABASE_URL must be provided explicitly.
"""

from functools import lru_cache
from typing import Annotated, Literal, Self

from pydantic import Field, HttpUrl, PostgresDsn, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: Literal["development", "test", "staging", "production"] = "development"
    database_url: PostgresDsn
    # Seconds to wait when probing the database for readiness.
    db_connect_timeout: int = Field(default=3, ge=1, le=30)
    # Comma-separated list of allowed browser origins, e.g. "http://localhost:5173".
    cors_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)

    # Sessions end after this long without use, and after the absolute limit regardless of use.
    session_idle_hours: int = Field(default=72, ge=1)
    session_absolute_hours: int = Field(default=336, ge=1)
    # OTP delivery. "disabled" until an SMS/WhatsApp provider is approved. "console" prints codes
    # to the API log and is refused outside development/test.
    otp_sender: Literal["disabled", "console"] = "disabled"

    # Private photo storage for development (gitignored). Production storage is not chosen yet.
    upload_dir: str = "uploads"
    # Address printed inside QR codes.
    public_app_url: HttpUrl = HttpUrl("http://localhost:5173")

    # Minutes between reads of outside calendars. 0 turns the background reader off.
    ical_sync_minutes: int = Field(default=20, ge=0, le=1440)

    @model_validator(mode="after")
    def _console_otp_is_local_only(self) -> Self:
        if self.otp_sender == "console" and self.app_env not in ("development", "test"):
            raise ValueError("OTP_SENDER=console is only allowed in development/test")
        return self

    @property
    def cookie_secure(self) -> bool:
        return self.app_env not in ("development", "test")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [o.strip() for o in value.split(",") if o.strip()]
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()  # values come from the environment / .env
