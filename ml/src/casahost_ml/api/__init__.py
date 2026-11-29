"""Private FastAPI transport for the CASAHOST ML inference boundary."""

from .app import create_app

__all__ = ["create_app"]
