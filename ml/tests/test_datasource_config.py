from __future__ import annotations

import sys
import types

import pytest
from pydantic import SecretStr

from casahost_ml.config import DataSourceConfigurationError, PipelineConfig
from casahost_ml.extraction.postgres import _connect


DATASOURCE_VARS = {
    "CASAHOST_ML_DB_HOST": "db.example.test",
    "CASAHOST_ML_DB_PORT": "5432",
    "CASAHOST_ML_DB_NAME": "postgres",
    "CASAHOST_ML_DB_USER": "postgres.example",
    "CASAHOST_ML_DB_PASSWORD": "p@ss:word/with?special#chars",
    "CASAHOST_ML_DB_SSLMODE": "require",
}


def _clear_datasource_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (*DATASOURCE_VARS, "CASAHOST_ML_DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)


def _set_separate_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in DATASOURCE_VARS.items():
        monkeypatch.setenv(name, value)


def test_complete_separate_variables_are_preferred(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    _set_separate_environment(monkeypatch)
    monkeypatch.setenv("CASAHOST_ML_DATABASE_URL", "postgresql://ignored:ignored@ignored/postgres")

    config = PipelineConfig.from_environment()

    assert config.datasource_source() == "separate"
    assert config.datasource_presence() == {
        "host_present": True,
        "port_present": True,
        "database_present": True,
        "user_present": True,
        "password_present": True,
        "sslmode_present": True,
    }
    assert config.datasource_connection() == {
        "host": DATASOURCE_VARS["CASAHOST_ML_DB_HOST"],
        "port": 5432,
        "dbname": DATASOURCE_VARS["CASAHOST_ML_DB_NAME"],
        "user": DATASOURCE_VARS["CASAHOST_ML_DB_USER"],
        "password": DATASOURCE_VARS["CASAHOST_ML_DB_PASSWORD"],
        "sslmode": DATASOURCE_VARS["CASAHOST_ML_DB_SSLMODE"],
    }


def test_database_url_is_backwards_compatible_fallback(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    url = "postgresql://legacy-user:p%40ss%3Aword@db.example.test:5432/postgres?sslmode=require"
    monkeypatch.setenv("CASAHOST_ML_DATABASE_URL", url)

    config = PipelineConfig.from_environment()

    assert config.datasource_source() == "url"
    assert config.datasource_connection() == {"connection_string": url}


def test_partial_separate_variables_do_not_override_url_fallback(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    monkeypatch.setenv("CASAHOST_ML_DB_HOST", "partial.example.test")
    url = "postgresql://legacy-user:p%40ss@db.example.test:5432/postgres?sslmode=require"
    monkeypatch.setenv("CASAHOST_ML_DATABASE_URL", url)

    config = PipelineConfig.from_environment()

    assert config.datasource_source() == "url"
    assert config.datasource_connection() == {"connection_string": url}


def test_missing_password_reports_only_missing_variable_name(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    _set_separate_environment(monkeypatch)
    monkeypatch.delenv("CASAHOST_ML_DB_PASSWORD")

    config = PipelineConfig.from_environment()
    with pytest.raises(DataSourceConfigurationError) as raised:
        config.datasource_connection()

    assert raised.value.code == "ML_DATASOURCE_CONFIG_MISSING"
    assert raised.value.variable_names == ("CASAHOST_ML_DB_PASSWORD",)
    assert str(raised.value) == "ML_DATASOURCE_CONFIG_MISSING: missing=CASAHOST_ML_DB_PASSWORD"


def test_missing_host_reports_only_missing_variable_name(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    _set_separate_environment(monkeypatch)
    monkeypatch.delenv("CASAHOST_ML_DB_HOST")

    config = PipelineConfig.from_environment()
    with pytest.raises(DataSourceConfigurationError) as raised:
        config.datasource_connection()

    assert raised.value.variable_names == ("CASAHOST_ML_DB_HOST",)
    assert "CASAHOST_ML_DB_HOST" in str(raised.value)


def test_configuration_diagnostics_never_leak_secret(monkeypatch: pytest.MonkeyPatch):
    _clear_datasource_environment(monkeypatch)
    _set_separate_environment(monkeypatch)
    monkeypatch.delenv("CASAHOST_ML_DB_HOST")
    secret = DATASOURCE_VARS["CASAHOST_ML_DB_PASSWORD"]

    config = PipelineConfig.from_environment()
    diagnostics = config.datasource_presence()
    with pytest.raises(DataSourceConfigurationError) as raised:
        config.datasource_connection()

    assert diagnostics["password_present"] is True
    assert secret not in str(raised.value)
    assert secret not in repr(raised.value)
    assert secret not in repr(diagnostics)


def test_separate_connection_uses_psycopg_keyword_parameters(monkeypatch: pytest.MonkeyPatch):
    captured: dict[str, object] = {}

    class FakeConnection:
        def execute(self, *_args, **_kwargs):
            return None

        def commit(self):
            return None

    def fake_connect(*args, **kwargs):
        captured["args"] = args
        captured["kwargs"] = kwargs
        return FakeConnection()

    fake_psycopg = types.SimpleNamespace(connect=fake_connect)
    monkeypatch.setitem(sys.modules, "psycopg", fake_psycopg)
    config = PipelineConfig(
        database_host="db.example.test",
        database_port=5432,
        database_name="postgres",
        database_user="postgres.example",
        database_password=SecretStr(DATASOURCE_VARS["CASAHOST_ML_DB_PASSWORD"]),
        database_sslmode="require",
    )

    _connect(config)

    assert captured["args"] == ()
    assert captured["kwargs"] == {
        "host": "db.example.test",
        "port": 5432,
        "dbname": "postgres",
        "user": "postgres.example",
        "password": DATASOURCE_VARS["CASAHOST_ML_DB_PASSWORD"],
        "sslmode": "require",
    }
