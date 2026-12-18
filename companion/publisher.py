"""Publish only changed encrypted companion snapshots to the HTTPS relay."""
import base64
import hashlib
import http.client
import json
import uuid
import urllib.request
import urllib.error
from cryptography.exceptions import InvalidTag
import os
from pathlib import Path
import re
import socket
import sys
import time

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from bridge import DATA, snapshot

CONFIG = Path.home() / "Library/Application Support/Cadence/relay.json"
PUSH_STATE = CONFIG.with_name("push-last-reply")
PUSH_ENABLED = False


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


def unseal(body, code):
    envelope = json.loads(body)
    key = hashlib.sha256(code.encode("utf-8")).digest()
    iv = base64.b64decode(envelope["iv"], validate=True)
    data = base64.b64decode(envelope["data"], validate=True)
    if len(iv) != 12:
        raise ValueError("Invalid nonce")
    return json.loads(AESGCM(key).decrypt(iv, data, None))


def request(settings, method, path, body=None, headers=None):
    conn = http.client.HTTPSConnection(settings["host"], timeout=10)
    try:
        try:
            conn.connect()
        except socket.gaierror:
            if time.time() >= settings.get("fallback_until", 0):
                raise
            conn._create_connection = lambda address, timeout, source: socket.create_connection(
                (settings["fallback_ip"], address[1]), timeout, source)
            conn.connect()
        request_headers = {"Authorization": "Bearer " + settings["write"], "Content-Type": "application/json"}
        request_headers.update(headers or {})
        conn.request(method, path, body, request_headers)
        response = conn.getresponse()
        payload = response.read(1000001)
        if len(payload)>1000000 or not 200 <= response.status < 300:
            raise http.client.HTTPException("Relay returned HTTP " + str(response.status))
        return payload
    finally:
        conn.close()


def apply_leave(command):
    # Route writes through the dashboard server so its process-local lock is respected.
    req = urllib.request.Request("http://127.0.0.1:17832/api/leave-command",
        data=json.dumps(command).encode(), method="POST",
        headers={"Content-Type":"application/json", "X-RT":"1"})
    with urllib.request.urlopen(req, timeout=5) as response:
        result=json.load(response)
        if result.get("status") not in ("added", "exists", "deleted", "missing", "saved", "restored"):
            raise ValueError("Unrecognized command result")
        return result


apply_command = apply_leave

REPLY_AVATARS = {"corner", "side", "bottom", "top", "tilt", "closeup", "half", "booth_heart", "booth_surprised", "booth_worried", "booth_question", "booth_thought", "booth_soft"}
UUID4_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def _is_uuid4(value):
    return isinstance(value, str) and bool(UUID4_RE.fullmatch(value))


def apply_mac_receipt(receipt):
    if not isinstance(receipt, dict) or receipt.get("type") != "mac_receipt":
        raise ValueError("Invalid mac receipt")
    state = receipt.get("state")
    ids = receipt.get("ids")
    at = receipt.get("at")
    if state not in ("delivered", "seen"):
        raise ValueError("Invalid mac receipt state")
    if not isinstance(ids, list) or not (1 <= len(ids) <= 50) or not all(_is_uuid4(cid) for cid in ids):
        raise ValueError("Invalid mac receipt ids")
    if not isinstance(at, int) or isinstance(at, bool) or at <= 0:
        raise ValueError("Invalid mac receipt timestamp")
    payload = {"state": state, "ids": ids, "at": at}
    req = urllib.request.Request(
        "http://127.0.0.1:17832/api/mac-reply-receipt",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json", "X-RT": "1"},
    )
    with urllib.request.urlopen(req, timeout=5) as response:
        if response.status not in (200, 201, 204):
            raise ValueError("Mac receipt rejected")


def handle_reply_entry(entry, code):
    payload = unseal(json.dumps(entry["body"]), code)
    if isinstance(payload, dict) and payload.get("type") == "mac_receipt":
        apply_mac_receipt(payload)
    else:
        apply_reply(payload)

def apply_reply(reply):
    if not isinstance(reply, dict) or not isinstance(reply.get("text"), str) or not reply["text"].strip() or len(reply["text"]) > 160:
        raise ValueError("Invalid reply")
    if any(ord(c) < 32 and c not in "\n\t" for c in reply["text"]) or not isinstance(reply.get("at"), int) or isinstance(reply.get("at"), bool):
        raise ValueError("Invalid reply")
    avatar = reply.get("avatar")
    if avatar is None:
        avatar = "booth_heart"
    if not isinstance(avatar, str) or avatar not in REPLY_AVATARS:
        raise ValueError("Invalid reply avatar")
    if reply["at"] <= 0 or uuid.UUID(reply.get("id", "")).version != 4:
        raise ValueError("Invalid reply identifier")
    payload = dict(reply, avatar=avatar)
    req = urllib.request.Request("http://127.0.0.1:17832/api/reply", data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), method="POST", headers={"Content-Type":"application/json", "X-RT":"1"})
    with urllib.request.urlopen(req, timeout=5) as response:
        if response.status not in (200, 201, 204): raise ValueError("Reply rejected")


def main():
    settings = config()
    previous = None
    previous_backup = None
    try:
        last_pushed_reply = PUSH_STATE.read_text().strip()
    except FileNotFoundError:
        last_pushed_reply = ""
    error = None
    while True:
        started = time.monotonic()
        try:
            now = int(time.time() * 1000)
            data = json.loads(DATA.read_text())
            if not isinstance(data, dict) or not isinstance(data.get("history"), list) or not isinstance(data.get("ledger"), dict):
                raise ValueError("Incomplete dashboard data")
            state = snapshot(data, now)
            if state != previous:
                publish(settings, seal(state, settings["code"], now))
                previous = state
            replies = state.get("macReplies", [])
            latest_reply = replies[-1].get("id") if replies else ""
            if PUSH_ENABLED and latest_reply and latest_reply != last_pushed_reply and settings.get("pushToken"):
                latest_at = replies[-1].get("at", 0)
                if isinstance(latest_at, int) and 0 <= now - latest_at < 86400000:
                    request(settings, "PUT", "/push/send", b'{"type":"message"}', {"Authorization":"Bearer "+settings["pushToken"]})
                tmp = PUSH_STATE.with_suffix(".tmp")
                tmp.write_text(latest_reply)
                os.chmod(tmp, 0o600)
                os.replace(tmp, PUSH_STATE)
                last_pushed_reply = latest_reply
            if settings.get("backupKey"):
                key = settings["backupKey"]
                if not re.fullmatch(r"[A-Za-z0-9_-]{43}", key) or key == settings["code"]:
                    raise ValueError("Invalid separate backup key")
                content = json.dumps([data.get("history"), data.get("ledger")],sort_keys=True,separators=(",",":"))
                digest = hashlib.sha256(content.encode()).digest()
                if digest != previous_backup:
                    request(settings, "PUT", "/backup", seal({"data": data}, key, now), {"X-Sequence":str(now)})
                    previous_backup = digest
            for entry in json.loads(request(settings,"GET","/replies")):
                worker_id=entry.get("id")
                if not isinstance(worker_id,int) or worker_id<=0: continue
                try:
                    handle_reply_entry(entry, settings["code"])
                except (ValueError, KeyError, TypeError, InvalidTag):
                    pass
                request(settings,"DELETE","/replies?id="+str(worker_id))
            if settings.get("commandsEnabled"):
                for entry in json.loads(request(settings,"GET","/commands")):
                    worker_id=entry.get("id")
                    if not isinstance(worker_id,int) or worker_id<=0:
                        continue
                    try:
                        command=unseal(json.dumps(entry["body"]),settings["code"])
                        if not isinstance(command,dict): raise ValueError("Invalid command")
                        apply_leave(command)
                    except (ValueError, KeyError, TypeError, InvalidTag):
                        # Invalid encrypted or malformed commands cannot ever be applied.
                        pass
                    else:
                        request(settings,"DELETE","/commands?id="+str(worker_id))
                        continue
                    request(settings,"DELETE","/commands?id="+str(worker_id))
            error = None
        except (OSError, http.client.HTTPException, ValueError, TypeError, AttributeError, urllib.error.URLError) as exc:
            message = type(exc).__name__
            if type(exc) is http.client.HTTPException:
                message = str(exc)
            if error != message:
                print("Publisher retrying:", message, file=sys.stderr)
                error = message
        time.sleep(max(0, started + 5 - time.monotonic()))


if __name__ == "__main__":
    main()
