from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator


_DATASOURCE_VARIABLES = (
    "CASAHOST_ML_DB_HOST",
    "CASAHOST_ML_DB_PORT",
    "CASAHOST_ML_DB_NAME",
    "CASAHOST_ML_DB_USER",
    "CASAHOST_ML_DB_PASSWORD",
    "CASAHOST_ML_DB_SSLMODE",
)


class DataSourceConfigurationError(ValueError):
    """Safe configuration error containing names only, never secret values."""

    def __init__(self, code: str, variable_names: list[str]):
        self.code = code
        self.variable_names = tuple(variable_names)
        super().__init__(f"{code}: missing={','.join(variable_names)}")


class PipelineConfig(BaseModel):
    """Non-secret pipeline configuration loaded from environment/CLI values."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    database_url: Optional[SecretStr] = None
    # Separate connection parameters are preferred over a URL so passwords
    # containing URL-special characters never need URL escaping.
    database_host: Optional[str] = None
    database_port: Optional[int] = None
    database_name: Optional[str] = None
    database_user: Optional[str] = None
    database_password: Optional[SecretStr] = None
    database_sslmode: Optional[str] = None
    output_dir: Path = Path("artifacts")
    dataset_version: str = "schedule_opportunity_events_v1"
    schema_version: str = "schedule_opportunity_events_schema_v1"
    source_schema_version: Optional[str] = None
    validation_mode: Literal["PRODUCTION", "CONTROLLED_VALIDATION", "CONTROLLED_VALIDATION_LEGACY", "OWNER_BEHAVIOR_VALIDATION"] = "PRODUCTION"
    source_label: str = "UNSPECIFIED"
    legacy_manifest: Optional[Path] = None
    owner_behavior_manifest: Optional[Path] = None
    observation_start: Optional[str] = None
    observation_end: Optional[str] = None
    statement_timeout_ms: int = Field(default=30_000, ge=1_000, le=300_000)
    pseudonym_key: Optional[SecretStr] = None

    @field_validator("dataset_version", "schema_version")
    @classmethod
    def bounded_identifier(cls, value: str) -> str:
        value = value.strip()
        if not value or len(value) > 120:
            raise ValueError("dataset identifiers must be 1-120 characters")
        return value

    @field_validator("source_label")
    @classmethod
    def bounded_source_label(cls, value: str) -> str:
        value = value.strip()
        if not value or len(value) > 120 or not re.fullmatch(r"[A-Za-z0-9_.-]+", value):
            raise ValueError("source_label must be 1-120 characters")
        return value

    def datasource_presence(self) -> dict[str, bool]:
        """Return redacted presence diagnostics for datasource variables."""
        return {
            "host_present": bool(self.database_host and self.database_host.strip()),
            "port_present": self.database_port is not None,
            "database_present": bool(self.database_name and self.database_name.strip()),
            "user_present": bool(self.database_user and self.database_user.strip()),
            "password_present": bool(
                self.database_password
                and self.database_password.get_secret_value().strip()
            ),
            "sslmode_present": bool(self.database_sslmode and self.database_sslmode.strip()),
        }

    def datasource_source(self) -> Literal["separate", "url", "missing"]:
        presence = self.datasource_presence()
        separate = all(presence[name] for name in (
            "host_present", "port_present", "database_present", "user_present",
            "password_present", "sslmode_present",
        ))
        if separate:
            return "separate"
        if self.database_url and self.database_url.get_secret_value():
            return "url"
        return "missing"

    def datasource_connection(self) -> dict[str, Any]:
        """Resolve psycopg arguments using strict, non-secret precedence."""
        source = self.datasource_source()
        if source == "separate":
            assert self.database_host is not None
            assert self.database_port is not None
            assert self.database_name is not None
            assert self.database_user is not None
            assert self.database_password is not None
            assert self.database_sslmode is not None
            return {
                "host": self.database_host.strip(),
                "port": self.database_port,
                "dbname": self.database_name.strip(),
                "user": self.database_user.strip(),
                "password": self.database_password.get_secret_value(),
                "sslmode": self.database_sslmode.strip(),
            }
        if source == "url":
            assert self.database_url is not None
            return {"connection_string": self.database_url.get_secret_value()}
        presence = self.datasource_presence()
        missing = [name for name, present in zip(_DATASOURCE_VARIABLES, (
            presence["host_present"], presence["port_present"], presence["database_present"],
            presence["user_present"], presence["password_present"], presence["sslmode_present"],
        )) if not present]
        raise DataSourceConfigurationError("ML_DATASOURCE_CONFIG_MISSING", missing)

    @classmethod
    def from_environment(cls, output_dir: Path | None = None) -> "PipelineConfig":
        raw_url = os.getenv("CASAHOST_ML_DATABASE_URL")
        separate = {name: os.getenv(name) for name in _DATASOURCE_VARIABLES}
        # A complete separate configuration is parsed strictly.  If it is
        # partial, retain URL fallback behavior; if no URL exists, the
        # resolver reports only missing variable names.
        complete_text = all(value is not None and value.strip() for value in separate.values())
        parsed_port: int | None = None
        raw_port = separate["CASAHOST_ML_DB_PORT"]
        if raw_port is not None and raw_port.strip():
            try:
                parsed_port = int(raw_port)
            except ValueError as error:
                # A partial separate configuration may still use the URL
                # fallback.  Only reject the port when all six parameters
                # were supplied and therefore the separate path is selected.
                if complete_text:
                    raise DataSourceConfigurationError(
                        "ML_DATASOURCE_CONFIG_INVALID", ["CASAHOST_ML_DB_PORT"]
                    ) from error
            if parsed_port is not None and (parsed_port < 1 or parsed_port > 65535):
                if not complete_text:
                    parsed_port = None
                else:
                    raise DataSourceConfigurationError(
                        "ML_DATASOURCE_CONFIG_INVALID", ["CASAHOST_ML_DB_PORT"]
                    )
        return cls(
            database_url=SecretStr(raw_url) if raw_url else None,
            database_host=separate["CASAHOST_ML_DB_HOST"] or None,
            database_port=parsed_port,
            database_name=separate["CASAHOST_ML_DB_NAME"] or None,
            database_user=separate["CASAHOST_ML_DB_USER"] or None,
            database_password=(SecretStr(separate["CASAHOST_ML_DB_PASSWORD"])
                               if (separate["CASAHOST_ML_DB_PASSWORD"]
                                   and separate["CASAHOST_ML_DB_PASSWORD"].strip()) else None),
            database_sslmode=separate["CASAHOST_ML_DB_SSLMODE"] or None,
            output_dir=output_dir or Path(os.getenv("CASAHOST_ML_OUTPUT_DIR", "artifacts")),
            observation_start=os.getenv("CASAHOST_ML_OBSERVATION_START"),
            observation_end=os.getenv("CASAHOST_ML_OBSERVATION_END"),
            source_schema_version=os.getenv("CASAHOST_ML_SOURCE_SCHEMA_VERSION"),
            validation_mode=os.getenv("CASAHOST_ML_VALIDATION_MODE", "PRODUCTION"),
            source_label=os.getenv("CASAHOST_ML_SOURCE_LABEL", "UNSPECIFIED"),
            legacy_manifest=(Path(os.environ["CASAHOST_ML_LEGACY_MANIFEST"])
                             if os.getenv("CASAHOST_ML_LEGACY_MANIFEST") else None),
            owner_behavior_manifest=(Path(os.environ["CASAHOST_ML_OWNER_BEHAVIOR_MANIFEST"])
                                     if os.getenv("CASAHOST_ML_OWNER_BEHAVIOR_MANIFEST") else None),
            pseudonym_key=(SecretStr(os.environ["CASAHOST_ML_PSEUDONYM_KEY"])
                           if os.getenv("CASAHOST_ML_PSEUDONYM_KEY") else None),
        )
