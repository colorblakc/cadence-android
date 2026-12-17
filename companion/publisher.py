"""Publish only changed encrypted companion snapshots to the HTTPS relay."""
import base64
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import socket
import sys
import time

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from bridge import DATA, snapshot

CONFIG = Path.home() / "Library/Application Support/Cadence/relay.json"


def config():
    settings = json.loads(CONFIG.read_text())
    if not re.fullmatch(r"[A-Za-z0-9.-]+", settings["host"]):
        raise ValueError("Expected a relay hostname without scheme or path")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", settings["code"]):
        raise ValueError("Invalid pairing code")
    if not re.fullmatch(r"[!-~]+", settings["write"]):
        raise ValueError("Invalid write token")
    return settings


def seal(state, code, published):
    key = hashlib.sha256(code.encode("utf-8")).digest()
    iv = os.urandom(12)
    plaintext = json.dumps(dict(state, published=published), separators=(",", ":"),
                           allow_nan=False).encode()
    ciphertext = AESGCM(key).encrypt(iv, plaintext, None)
    return json.dumps({"iv": base64.b64encode(iv).decode(),
                       "data": base64.b64encode(ciphertext).decode()}).encode()


def publish(settings, body):
    conn = http.client.HTTPSConnection(settings["host"], timeout=10)
    try:
        try:
            conn.connect()
        except socket.gaierror:
            # A recently created hostname may still have a cached negative DNS result.
            # Keep certificate validation and SNI bound to the configured hostname.
            if time.time() >= settings.get("fallback_until", 0):
                raise
            conn._create_connection = lambda address, timeout, source: socket.create_connection(
                (settings["fallback_ip"], address[1]), timeout, source)
            conn.connect()
        conn.request("PUT", "/status", body, {
            "Authorization": "Bearer " + settings["write"],
            "Content-Type": "application/json",
        })
        status = conn.getresponse().status
        if not 200 <= status < 300:
            raise http.client.HTTPException(f"Relay returned HTTP {status}")
    finally:
        conn.close()


def main():
    settings = config()
    previous = None
    error = None
    while True:
        started = time.monotonic()
        try:
            now = int(time.time() * 1000)
            state = snapshot(json.loads(DATA.read_text()), now)
            if state != previous:
                publish(settings, seal(state, settings["code"], now))
                previous = state
            error = None
        except (OSError, http.client.HTTPException, ValueError, TypeError, AttributeError) as exc:
            message = type(exc).__name__
            if type(exc) is http.client.HTTPException:
                message = str(exc)
            if error != message:
                print("Publisher retrying:", message, file=sys.stderr)
                error = message
        time.sleep(max(0, started + 5 - time.monotonic()))


if __name__ == "__main__":
    main()
