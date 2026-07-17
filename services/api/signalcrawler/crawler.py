from __future__ import annotations

import asyncio
import ipaddress
import socket
from dataclasses import dataclass
from urllib.robotparser import RobotFileParser

import httpx

from .models import CrawledPage, ErrorType
from .urls import normalize_url


class CrawlFailure(RuntimeError):
    def __init__(self, error_type: ErrorType, message: str) -> None:
        super().__init__(message)
        self.error_type = error_type


@dataclass(frozen=True, slots=True)
class CrawlerConfig:
    concurrency: int = 20
    per_domain_concurrency: int = 2
    timeout_seconds: float = 12.0
    max_response_bytes: int = 3_000_000
    user_agent: str = "SignalCrawler/0.1 (+https://signalcrawler.dev/bot)"


class AsyncCrawler:
    def __init__(self, config: CrawlerConfig | None = None) -> None:
        self.config = config or CrawlerConfig()
        self._global_limit = asyncio.Semaphore(self.config.concurrency)
        self._domain_limits: dict[str, asyncio.Semaphore] = {}

    async def crawl(self, raw_url: str, check_robots: bool = True) -> CrawledPage:
        url = normalize_url(raw_url)
        host = httpx.URL(url).host
        await self._ensure_public_resolution(host)
        domain_limit = self._domain_limits.setdefault(
            host, asyncio.Semaphore(self.config.per_domain_concurrency)
        )
        async with self._global_limit, domain_limit:
            async with httpx.AsyncClient(
                follow_redirects=True,
                timeout=self.config.timeout_seconds,
                headers={"User-Agent": self.config.user_agent, "Accept": "text/html"},
            ) as client:
                if check_robots and not await self._allowed_by_robots(client, url):
                    raise CrawlFailure(ErrorType.ROBOTS_DISALLOWED, f"robots.txt disallows {url}")
                try:
                    async with client.stream("GET", url) as response:
                        if response.status_code >= 500:
                            raise CrawlFailure(ErrorType.HTTP_5XX, f"HTTP {response.status_code}")
                        if response.status_code >= 400:
                            raise CrawlFailure(ErrorType.HTTP_4XX, f"HTTP {response.status_code}")
                        content_type = response.headers.get("content-type", "")
                        if "text/html" not in content_type:
                            raise CrawlFailure(ErrorType.INVALID_CONTENT_TYPE, content_type)
                        body = bytearray()
                        async for chunk in response.aiter_bytes():
                            body.extend(chunk)
                            if len(body) > self.config.max_response_bytes:
                                raise CrawlFailure(ErrorType.RESPONSE_TOO_LARGE, url)
                        return CrawledPage(
                            str(response.url),
                            response.status_code,
                            dict(response.headers),
                            body.decode(response.encoding or "utf-8", errors="replace"),
                            dict(response.cookies),
                        )
                except httpx.ConnectTimeout as exc:
                    raise CrawlFailure(ErrorType.CONNECTION_TIMEOUT, str(exc)) from exc
                except httpx.ReadTimeout as exc:
                    raise CrawlFailure(ErrorType.READ_TIMEOUT, str(exc)) from exc
                except httpx.ConnectError as exc:
                    raise CrawlFailure(ErrorType.DNS_ERROR, str(exc)) from exc

    async def _ensure_public_resolution(self, host: str) -> None:
        try:
            records = await asyncio.get_running_loop().getaddrinfo(host, None, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise CrawlFailure(ErrorType.DNS_ERROR, str(exc)) from exc
        addresses = {record[4][0] for record in records}
        if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
            raise CrawlFailure(ErrorType.DNS_ERROR, "Hostname resolves to a non-public address")

    async def _allowed_by_robots(self, client: httpx.AsyncClient, url: str) -> bool:
        parsed = httpx.URL(url)
        robots_url = f"{parsed.scheme}://{parsed.host}/robots.txt"
        try:
            response = await client.get(robots_url)
        except httpx.HTTPError:
            return True
        if response.status_code >= 400:
            return True
        parser = RobotFileParser()
        parser.set_url(robots_url)
        parser.parse(response.text.splitlines())
        return parser.can_fetch(self.config.user_agent, url)
