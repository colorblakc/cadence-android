#!/bin/bash
# Install only the read-only companion bridge under the current macOS login.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
label=app.cadence.partner
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
state="$HOME/Library/Application Support/Cadence"
ts=$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)
if [[ ! -x "$ts" ]]; then
  echo 'Install Tailscale on this Mac and sign in first.' >&2
  exit 1
fi
host=$("$ts" status --json | python3 -c '
import json,sys
data=json.load(sys.stdin)
name=data["Self"]["DNSName"].rstrip(".")
if data["BackendState"]!="Running" or not name.endswith(".ts.net"):
    sys.exit("Connect Tailscale and enable MagicDNS first.")
print(name)')
"$ts" serve status --json | python3 -c '
import json,sys
settings=json.load(sys.stdin) or {}
if settings.get("AllowFunnel") or settings.get("TCP",{}).get("443"):
    sys.exit("Existing Serve or Funnel configuration detected. Check tailscale serve status before configuring the bridge manually.")
'
mkdir -p "$HOME/Library/LaunchAgents" "$state"
python3 - "$label" "$plist" "$state" <<'PY'
import os,plistlib,sys
_,label,path,state=sys.argv
job=dict(Label=label,ProgramArguments=[sys.executable,os.path.abspath("bridge.py")],
         KeepAlive=True,RunAtLoad=True,StandardErrorPath=os.path.join(state,"phone.log"))
with open(path,"wb") as out:
    plistlib.dump(job,out)
PY
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"
for attempt in {1..15}; do
  if [[ -s "$state/phone.key" ]] && python3 - "$state/phone.key" <<'PY'
from http.client import HTTPConnection
import sys
conn=HTTPConnection('127.0.0.1',17833,timeout=2)
conn.request('GET','/status',headers={'Authorization':'Bearer '+open(sys.argv[1]).read().strip()})
sys.exit(conn.getresponse().status != 200)
PY
  then
    "$ts" serve --bg --https=443 http://127.0.0.1:17833
    echo "Connect in Cadence using $host"
    echo 'Copy the private token locally with the following command'
    echo 'pbcopy < "$HOME/Library/Application Support/Cadence/phone.key"'
    exit 0
  fi
  sleep 1
done
echo "Check the dashboard data and $state/phone.log" >&2
exit 1
