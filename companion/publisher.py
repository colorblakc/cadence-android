"""Publish only changed encrypted companion snapshots to the HTTPS relay."""
import base64
import gzip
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
import subprocess
import sys
import time
import zlib

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import awake
from bridge import DATA, encode, snapshot

CONFIG = Path.home() / "Library/Application Support/Cadence/relay.json"
PUSH_STATE = CONFIG.with_name("push-last-reply")
PUSH_ENABLED = False
# About 7 times smaller, but apps before 5.0 can't read it. Turn on once both phones run 5.0 or later.
COMPRESS = False


def config():
    settings = json.loads(CONFIG.read_text())
    if not re.fullmatch(r"[A-Za-z0-9.-]+", settings["host"]):
        raise ValueError("Expected a relay hostname without scheme or path")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", settings["code"]):
        raise ValueError("Invalid pairing code")
    if not re.fullmatch(r"[!-~]+", settings["write"]):
        raise ValueError("Invalid write token")
    return settings


def seal(state, code, published, compress=False):
    key = hashlib.sha256(code.encode("utf-8")).digest()
    iv = os.urandom(12)
    plaintext = encode(dict(state, published=published), allow_nan=False)
    if compress:
        plaintext = gzip.compress(plaintext)
    ciphertext = AESGCM(key).encrypt(iv, plaintext, None)
    return json.dumps({"iv": base64.b64encode(iv).decode(),
                       "data": base64.b64encode(ciphertext).decode(),
                       **({"z": 1} if compress else {})}).encode()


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
    plaintext = AESGCM(key).decrypt(iv, data, None)
    if envelope.get("z") == 1:
        try:
            plaintext = gzip.decompress(plaintext)
        except (OSError, EOFError, zlib.error) as exc:
            raise ValueError("Invalid compressed envelope") from exc
    return json.loads(plaintext)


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
CHAT_REACTIONS = {"❤️", "🫶", "🥺", "😘", "😂", "🫂", ""}
UUID4_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def _valid_clean_str(value, max_len):
    return isinstance(value, str) and len(value) <= max_len and not any(ord(c) < 32 for c in value)


def _sanitize_reply_to(val):
    if not isinstance(val, dict):
        raise ValueError("Invalid replyTo")
    rid = val.get("id")
    sender = val.get("from")
    text = val.get("text")
    if (not _valid_clean_str(rid, 80) or not rid.strip()
            or sender not in ("jaanu", "vadu")
            or not _valid_clean_str(text, 160) or not text.strip()):
        raise ValueError("Invalid replyTo")
    return {"id": rid.strip(), "from": sender, "text": text.strip()}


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


def apply_reply_react(react):
    if not isinstance(react, dict) or react.get("type") != "react":
        raise ValueError("Invalid reply react")
    target_id = react.get("targetId")
    emoji = react.get("emoji")
    at = react.get("at")
    if not _valid_clean_str(target_id, 80) or not target_id.strip():
        raise ValueError("Invalid react targetId")
    if not isinstance(emoji, str) or emoji not in CHAT_REACTIONS:
        raise ValueError("Invalid react emoji")
    if not isinstance(at, int) or isinstance(at, bool) or at <= 0:
        raise ValueError("Invalid react timestamp")
    payload = {"targetId": target_id.strip(), "emoji": emoji}
    req = urllib.request.Request(
        "http://127.0.0.1:17832/api/reply-react",
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        method="POST",
        headers={"Content-Type": "application/json", "X-RT": "1"},
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as response:
            if response.status not in (200, 201, 204):
                raise ValueError("Reply react rejected")
    except urllib.error.HTTPError as exc:
        if 400 <= exc.code < 500:
            raise ValueError(f"Reply react rejected ({exc.code})") from exc
        raise


def handle_reply_entry(entry, code):
    payload = unseal(json.dumps(entry["body"]), code)
    if isinstance(payload, dict) and payload.get("type") == "mac_receipt":
        apply_mac_receipt(payload)
    elif isinstance(payload, dict) and payload.get("type") == "react":
        apply_reply_react(payload)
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
    if "replyTo" in reply and reply["replyTo"] is not None:
        payload["replyTo"] = _sanitize_reply_to(reply["replyTo"])
    else:
        payload.pop("replyTo", None)
    req = urllib.request.Request("http://127.0.0.1:17832/api/reply", data=json.dumps(payload, ensure_ascii=False).encode("utf-8"), method="POST", headers={"Content-Type":"application/json", "X-RT":"1"})
    with urllib.request.urlopen(req, timeout=5) as response:
        if response.status not in (200, 201, 204): raise ValueError("Reply rejected")


def attempt(name, step, errors):
    """Run one step. A failure is logged when it starts or changes, and never stops the other steps."""
    try:
        step()
    except (OSError, http.client.HTTPException, ValueError, TypeError, AttributeError, KeyError,
            OverflowError, urllib.error.URLError, subprocess.SubprocessError) as exc:
        message = str(exc) if type(exc) is http.client.HTTPException else type(exc).__name__
        if errors.get(name) != message:
            sys.stderr.write(f"Publisher retrying {name}: {message}\n")
            sys.stderr.flush()
            errors[name] = message
        return False
    errors.pop(name, None)
    return True


class Publisher:
    def __init__(self, settings, last_pushed_reply):
        self.settings = settings
        self.last_pushed_reply = last_pushed_reply
        self.previous = None
        self.previous_backup = None
        self.errors = {}
        self.left_out = 0
        self.keeper = awake.Keeper()
        self.data = None
        self.state = None

    def tick(self, now):
        self.data = self.state = None
        if attempt("read", lambda: self.read(now), self.errors):
            attempt("awake", lambda: self.keep_awake(now), self.errors)
            attempt("publish", lambda: self.publish(now), self.errors)
            attempt("push", lambda: self.push(now), self.errors)
            attempt("backup", lambda: self.backup(now), self.errors)
        attempt("replies", self.replies, self.errors)
        attempt("commands", self.commands, self.errors)

    def read(self, now):
        data = json.loads(DATA.read_text())
        if not isinstance(data, dict) or not isinstance(data.get("history"), list) or not isinstance(data.get("ledger"), dict):
            raise ValueError("Incomplete dashboard data")
        bad = []
        self.state = snapshot(data, now, bad)
        if len(bad) != self.left_out:
            self.left_out = len(bad)
            sys.stderr.write(f"Publisher left out unreadable records: {self.left_out}\n")
            sys.stderr.flush()
        self.data = data

    def keep_awake(self, now):
        ledger, stored = self.state["dashboard"]["ledger"], self.data["ledger"].get("days")
        unreadable = set(stored) - set(ledger["days"]) if isinstance(stored, dict) else ()
        self.keeper.update(awake.needed(ledger, now, unreadable))

    def publish(self, now):
        if self.state != self.previous:
            publish(self.settings, seal(self.state, self.settings["code"], now, COMPRESS))
            self.previous = self.state

    def push(self, now):
        replies = self.state.get("macReplies", [])
        latest_reply = replies[-1].get("id") if replies else ""
        if PUSH_ENABLED and latest_reply and latest_reply != self.last_pushed_reply and self.settings.get("pushToken"):
            latest_at = replies[-1].get("at", 0)
            if isinstance(latest_at, int) and 0 <= now - latest_at < 86400000:
                request(self.settings, "PUT", "/push/send", b'{"type":"message"}', {"Authorization":"Bearer "+self.settings["pushToken"]})
            tmp = PUSH_STATE.with_suffix(".tmp")
            tmp.write_text(latest_reply)
            os.chmod(tmp, 0o600)
            os.replace(tmp, PUSH_STATE)
            self.last_pushed_reply = latest_reply

    def backup(self, now):
        key = self.settings.get("backupKey")
        if not key:
            return
        if not re.fullmatch(r"[A-Za-z0-9_-]{43}", key) or key == self.settings["code"]:
            raise ValueError("Invalid separate backup key")
        content = json.dumps([self.data.get("history"), self.data.get("ledger")],sort_keys=True,separators=(",",":"))
        digest = hashlib.sha256(content.encode()).digest()
        if digest != self.previous_backup:
            request(self.settings, "PUT", "/backup", seal({"data": self.data}, key, now), {"X-Sequence":str(now)})
            self.previous_backup = digest

    def replies(self):
        self.deliver("/replies", lambda entry: handle_reply_entry(entry, self.settings["code"]))

    def commands(self):
        if self.settings.get("commandsEnabled"):
            self.deliver("/commands", self.command)

    def command(self, entry):
        command = unseal(json.dumps(entry["body"]), self.settings["code"])
        if not isinstance(command, dict): raise ValueError("Invalid command")
        apply_leave(command)

    def deliver(self, path, handle):
        for entry in json.loads(request(self.settings, "GET", path)):
            worker_id = entry.get("id")
            if not isinstance(worker_id, int) or worker_id <= 0:
                continue
            try:
                handle(entry)
            except (ValueError, KeyError, TypeError, InvalidTag):
                pass  # invalid encrypted or malformed entries can never be applied
            request(self.settings, "DELETE", path + "?id=" + str(worker_id))


def main():
    settings = config()
    try:
        last_pushed_reply = PUSH_STATE.read_text().strip()
    except FileNotFoundError:
        last_pushed_reply = ""
    publisher = Publisher(settings, last_pushed_reply)
    while True:
        started = time.monotonic()
        publisher.tick(int(time.time() * 1000))
        time.sleep(max(0, started + 5 - time.monotonic()))


if __name__ == "__main__":
    main()
