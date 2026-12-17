# Cadence for Android

## Connect from any city

1. [Install Cadence.apk](https://github.com/colorblakc/cadence-android/releases/latest/download/Cadence.apk) on Android 8 or newer. If you have version 1.0, use the in-app update or install over it.
2. Open Cadence and allow notifications. No VPN, shared email or account is needed.
3. Tap **Connect to Cadence** and paste the private pairing code supplied by the Mac owner. Tap **Connect**. Keep this code private. Anyone with the code can read the shared snapshot.
4. Keep mobile data or Wi-Fi available and allow Cadence background activity. Reopen after restarting the phone.
5. Keep the Mac awake and online with the updated Cadence HUD running. The next call appears only if the portal exposes its scheduled time. The day changes at 5 AM IST.
6. Open the bell and preview the selected call and ETA alert sound with the speaker. Choose from Well well well, Mmm yapaapaa, Muhehehe and Uiiiaauuuiaaii, or select a local MP3 or OGG. Well well well is the default. This works before pairing. Keep a custom file on the phone. If silent, check Android notification permissions, the **Portal idle** or **ETA from Vadu** channel, notification volume and Do Not Disturb.
7. Leave **Call finished** on. Enable **Call started** or **Stream ended** separately if wanted. Under **Theme**, choose Spectrum, Aurora, Ember or Lagoon.
8. Long-press the home screen, add **Cadence live**, then resize it to show more details.

## Check the connection

- Confirm **Live** appears on Overview and the ongoing notification timer advances. Switch to mobile data and compare the phone status with the Mac.
- On the next call, check the stopwatch and file count. When audio stops, the timer should continue through remaining work. Once the portal clears, expect one finished alert and an idle timer. Calls completed before pairing are not replayed.
- Tap a bar or row on the timeline on **Overview** and **History** to compare call intervals and gaps in IST. Check **Leaves** against the desktop balance, including the current month’s credit.

Monitoring polls over HTTPS every few seconds and uses battery. Android can delay updates while asleep. Reopen Cadence after a reboot or if the ongoing notification disappears. A stale HUD or disconnected Mac cannot confirm a call finish. The snapshot includes timing history, file counts and leave totals. It includes call names so they can be displayed in Vadu mode. Jaanu mode hides them in the interface, but they are present in the encrypted snapshot on either paired phone. It excludes transcripts. Leave notes are shared with paired phones.

## Mac publisher

The Mac encrypts each changed snapshot with AES-256-GCM before sending it over HTTPS. The Cloudflare Worker stores the latest ciphertext. The publisher uses a private write credential. The app derives a separate read credential from the pairing code. Neither the code nor the write credential belongs in the app or repository.

For a new deployment, use a dedicated Worker from `companion/worker`, set the endpoint in Relay.java and rebuild. Install Python cryptography in `~/Library/Application Support/Cadence/venv`. Create a private mode 600 relay.json in that same folder containing host (hostname only), write and code. Generate write and code independently with Python secrets.token_urlsafe(32). Set Worker secrets WRITE_TOKEN to write and READ_TOKEN to the lowercase hex SHA-256 digest of the UTF-8 string `read:` followed by code. Run `bash companion/setup.sh` from the Mac Cadence checkout with the updated dashboard and HUD.

To pause the login service, run `launchctl bootout "gui/$(id -u)/app.cadence.partner"` and move its plist out of ~/Library/LaunchAgents. To revoke access, rotate the pairing code and READ_TOKEN or remove the Worker. Pausing alone leaves the last encrypted snapshot stored. Clear Android app data to remove its local cache.

## Build and release

Run `bash companion/build.sh` from the repository root. The script expects a JDK 17, Android 35 platform and Android build tools 35. Set SDK to a directory containing android-35/android.jar and android-15/ with the extracted build tools, plus JAVA_HOME for the JDK. The build bundles the dashboard stylesheet and Albert Sans font.

Back up the generated signing directory securely. Every update must keep the same package name and signing key, increase android:versionCode and update android:versionName in AndroidManifest.xml. Never commit signing material, passwords, local dashboard data or pairing tokens. Check the staged files and repository history before making code public.
Push the rebuilt, signed `companion/Cadence.apk` with the version change to `main` in [colorblakc/cadence-android](https://github.com/colorblakc/cadence-android). Verify that the latest public [release](https://github.com/colorblakc/cadence-android/releases/latest) has tag `android-v<versionCode>` (for example, `android-v2` for version code 2) and the asset named exactly `Cadence.apk`. A source-only commit, draft or prerelease will not prompt the phone.

Cadence checks the latest release when opened. To check manually, tap the bell and **Check for updates**. Tap **Update**, allow installation from Cadence if prompted and confirm the Android installer. The app verifies the package, signing certificate and build number. Reopen Cadence and check that live updates resume.

## Encrypted backup and leave editing

The Mac uploads an encrypted copy of dashboard history and the complete ledger to Cloudflare. The latest encrypted backup replaces the previous copy. It is not a versioned backup. The backup uses a separate key in the Mac’s private `~/Library/Application Support/Cadence/relay.json`, so the ordinary pairing code alone cannot decrypt it. Keep an offline backup of that file in a safe place. Losing it may prevent recovery.

To retrieve a backup without changing live data, run the Cadence Python environment with `companion/restore_backup.py`. It creates a separate recovered JSON file in the Cadence support directory. Inspect it before importing or replacing anything. Cloud backup requires the Mac and publisher to be running.

Vadu can add a paid or unpaid leave entry from his phone after entering the separate editing code stored in `relay.json` as `command`. The Mac applies the queued entry when online. Existing dates are preserved and reported as conflicts. Jaanu can read leave entries and notes using the normal pairing code. Keep the editing code private.

### Firebase-enabled Android build

Use JDK 17, Android SDK platform 35 and build-tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, retain the existing `signing/key.p12` and `signing/pass` outside version control, then run `./build.sh`. The Gradle wrapper downloads Gradle 8.10.2 and Firebase dependencies from Google Maven. `Cadence.apk` is signed with the existing release key. The APK includes Firebase client configuration; server credentials must never be included in the repository or APK.
