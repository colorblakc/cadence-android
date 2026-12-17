#!/usr/bin/env python3
"""Download the encrypted cloud backup and write a separate recovery file.

The running Cadence data is never overwritten. Keep relay.json safe to recover
both its read credential and independent backup key.
"""
import hashlib
import http.client
import json
import os
from pathlib import Path
import time
from publisher import config, unseal


def main():
    settings = config()
    key = settings.get('backupKey', '')
    if not key:
        raise SystemExit('The backup key is missing from relay.json')
    token = hashlib.sha256(('read:' + settings['code']).encode()).hexdigest()
    conn = http.client.HTTPSConnection(settings['host'], timeout=15)
    conn.request('GET', '/backup', headers={'Authorization': 'Bearer ' + token})
    response = conn.getresponse()
    if response.status != 200:
        raise SystemExit('Backup download failed with HTTP ' + str(response.status))
    envelope = response.read(5000001)
    if len(envelope) > 5000000:
        raise SystemExit('Backup exceeds the size limit')
    backup = unseal(envelope, key)['data']
    if not isinstance(backup, dict) or not isinstance(backup.get('history'), list) or not isinstance(backup.get('ledger'), dict):
        raise SystemExit('Invalid backup')
    folder = Path.home() / 'Library/Application Support/Cadence'
    output = folder / ('recovered-' + time.strftime('%Y%m%d-%H%M%S') + '.json')
    with os.fdopen(os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as f:
        json.dump(backup, f, ensure_ascii=False, indent=1)
    print('Recovered data saved to', output)


if __name__ == '__main__':
    main()
