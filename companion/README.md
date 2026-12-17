# Cadence for Android

## Connect from any city

1. [Install Cadence.apk](https://github.com/colorblakc/cadence-android/releases/latest/download/Cadence.apk) on Android 8 or newer. If you have version 1.0, use the in-app update or install over it.
2. Open Cadence and allow notifications. No VPN, shared email or account is needed.
3. Tap **Connect to Cadence** and paste the private pairing code supplied by the Mac owner. Tap **Connect**. Keep this code private. Anyone with the code can read the shared snapshot.
4. Keep mobile data or Wi-Fi available and allow Cadence background activity. Reopen after restarting the phone.
5. Keep the Mac awake and online with the updated Cadence HUD running. The next call appears only if the portal exposes its scheduled time. The day changes at 5 AM IST.
6. Open the bell and tap the **speaker** beside **Finished alert sound**. Android should show **Cadence · Sound preview** and play the same high-priority sound used when the portal returns to idle. This works before pairing, even if the last call has already finished. For a different chime, tap **Choose MP3 or OGG**, select a local file, keep it on the phone and preview again. **Reset** restores the Cadence chime. If silent, check Android notification permissions, the **Portal idle** channel, notification volume and Do Not Disturb.
7. Leave **Call finished** on. Enable **Call started** or **Stream ended** separately if wanted. Under **Theme**, choose Spectrum, Aurora, Ember or Lagoon.
8. Long-press the home screen, add **Cadence live**, then resize it to show more details.

## Check the connection

- Confirm **Live** appears on Overview and the ongoing notification timer advances. Switch to mobile data and compare the phone status with the Mac.
- On the next call, check the stopwatch and file count. When audio stops, the timer should continue through remaining work. Once the portal clears, expect one finished alert and an idle timer. Calls completed before pairing are not replayed.
- Tap a bar or row on the timeline on **Overview** and **History** to compare call intervals and gaps in IST. Check **Leaves** against the desktop balance, including the current month’s credit.

Monitoring polls over HTTPS every few seconds and uses battery. Android can delay updates while asleep. Reopen Cadence after a reboot or if the ongoing notification disappears. A stale HUD or disconnected Mac cannot confirm a call finish. The snapshot includes timing history, file counts and leave totals. It includes call names so they can be displayed in Vadu mode. Jaanu mode hides them in the interface, but they are present in the encrypted snapshot on either paired phone. It excludes transcripts and leave notes.

## Mac publisher

The Mac encrypts each changed snapshot with AES-256-GCM before sending it over HTTPS. The Cloudflare Worker stores the latest ciphertext. The publisher uses a private write credential. The app derives a separate read credential from the pairing code. Neither the code nor the write credential belongs in the app or repository.

For a new deployment, use a dedicated Worker from `companion/worker`, set the endpoint in Relay.java and rebuild. Install Python cryptography in `~/Library/Application Support/Cadence/venv`. Create a private mode 600 relay.json in that same folder containing host (hostname only), write and code. Generate write and code independently with Python secrets.token_urlsafe(32). Set Worker secrets WRITE_TOKEN to write and READ_TOKEN to the lowercase hex SHA-256 digest of the UTF-8 string `read:` followed by code. Run `bash companion/setup.sh` from the Mac Cadence checkout with the updated dashboard and HUD.

To pause the login service, run `launchctl bootout "gui/$(id -u)/app.cadence.partner"` and move its plist out of ~/Library/LaunchAgents. To revoke access, rotate the pairing code and READ_TOKEN or remove the Worker. Pausing alone leaves the last encrypted snapshot stored. Clear Android app data to remove its local cache.

## Build and release

Run `bash companion/build.sh` from the repository root. The script expects a JDK 17, Android 35 platform and Android build tools 35. Set SDK to a directory containing android-35/android.jar and android-15/ with the extracted build tools, plus JAVA_HOME for the JDK. The build bundles the dashboard stylesheet and Albert Sans font.

Back up the generated signing directory securely. Every update must keep the same package name and signing key, increase android:versionCode and update android:versionName in AndroidManifest.xml. Never commit signing material, passwords, local dashboard data or pairing tokens. Check the staged files and repository history before making code public.
Push the rebuilt, signed `companion/Cadence.apk` with the version change to `main` in [colorblakc/cadence-android](https://github.com/colorblakc/cadence-android). Verify that the latest public [release](https://github.com/colorblakc/cadence-android/releases/latest) has tag `android-v<versionCode>` (for example, `android-v2` for version code 2) and the asset named exactly `Cadence.apk`. A source-only commit, draft or prerelease will not prompt the phone.

Cadence checks the latest release when opened. To check manually, tap the bell and **Check for updates**. Tap **Update**, allow installation from Cadence if prompted and confirm the Android installer. The app verifies the package, signing certificate and build number. Reopen Cadence and check that live updates resume.
