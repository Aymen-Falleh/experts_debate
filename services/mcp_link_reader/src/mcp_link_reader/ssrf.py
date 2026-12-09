"""SSRF guard. Required because this service fetches arbitrary user-supplied URLs."""

import ipaddress
import socket
from urllib.parse import urlparse

ALLOWED_SCHEMES = {"http", "https"}


class UnsafeURLError(ValueError):
    pass


def _is_public(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    return not (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def resolve_host(host: str) -> list[str]:
    return sorted({str(info[4][0]) for info in socket.getaddrinfo(host, None)})


def validate_url(url: str, resolver=resolve_host) -> str:
    """Return the URL if safe, else raise UnsafeURLError. Checks scheme and ALL resolved IPs."""
    parts = urlparse(url)
    if parts.scheme not in ALLOWED_SCHEMES:
        raise UnsafeURLError(f"scheme {parts.scheme!r} not allowed")
    if not parts.hostname:
        raise UnsafeURLError("missing host")
    if parts.username or parts.password:
        raise UnsafeURLError("credentials in URL not allowed")
    try:
        ips = resolver(parts.hostname)
    except OSError as exc:
        raise UnsafeURLError(f"cannot resolve host: {exc}") from exc
    if not ips or not all(_is_public(ip) for ip in ips):
        raise UnsafeURLError("host resolves to a non-public address")
    return url
