#!/bin/bash
# Configure the encrypted publisher under this macOS login.
set -euo pipefail
cd "$(dirname "$0")"
umask 077
label=app.cadence.partner
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
state="$HOME/Library/Application Support/Cadence"
python="$state/venv/bin/python"
mkdir -p "$HOME/Library/LaunchAgents" "$state"
if [[ ! -x "$python" || ! -s "$state/relay.json" ]]; then
  echo "Create the Python environment and relay.json in $state first." >&2
  exit 1
fi
chmod 600 "$state/relay.json"
"$python" - "$label" "$plist" "$state" <<'PY'
import os,plistlib,sys
from publisher import config
config()
_,label,path,state=sys.argv
job=dict(Label=label,ProgramArguments=[sys.executable,os.path.abspath("publisher.py")],
         KeepAlive=True,RunAtLoad=True,StandardErrorPath=os.path.join(state,"phone.log"))
with open(path,"wb") as out:
    plistlib.dump(job,out)
PY
launchctl bootout "$domain/$label" 2>/dev/null || true
launchctl bootstrap "$domain" "$plist"
echo "Publisher installed. Check $state/phone.log for errors."
