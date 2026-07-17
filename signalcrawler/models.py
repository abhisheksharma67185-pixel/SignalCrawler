from __future__ import annotations

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Mapping


class ErrorType(StrEnum):
    DNS_ERROR = "DNS_ERROR"
    CONNECTION_TIMEOUT = "CONNECTION_TIMEOUT"
    READ_TIMEOUT = "READ_TIMEOUT"
    TLS_ERROR = "TLS_ERROR"
    ROBOTS_DISALLOWED = "ROBOTS_DISALLOWED"
    HTTP_4XX = "HTTP_4XX"
    HTTP_5XX = "HTTP_5XX"
    RESPONSE_TOO_LARGE = "RESPONSE_TOO_LARGE"
    INVALID_CONTENT_TYPE = "INVALID_CONTENT_TYPE"
    PARSER_ERROR = "PARSER_ERROR"
    DATABASE_ERROR = "DATABASE_ERROR"


RETRYABLE_ERRORS = {
    ErrorType.DNS_ERROR,
    ErrorType.CONNECTION_TIMEOUT,
    ErrorType.READ_TIMEOUT,
    ErrorType.TLS_ERROR,
    ErrorType.HTTP_5XX,
    ErrorType.DATABASE_ERROR,
}


@dataclass(frozen=True, slots=True)
class CrawledPage:
    url: str
    status_code: int
    headers: Mapping[str, str]
    html: str
    cookies: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class Evidence:
    kind: str
    value: str
    description: str
    weight: float


@dataclass(frozen=True, slots=True)
class Detection:
    technology: str
    confidence: float
    evidence: tuple[Evidence, ...]
    category: str = "Other"
    version: str | None = None


def should_retry(error_type: ErrorType, attempt: int, max_attempts: int = 3) -> bool:
    return attempt < max_attempts and error_type in RETRYABLE_ERRORS
