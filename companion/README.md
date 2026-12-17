# Cadence for Android

The phone reads a private snapshot from your Mac. The APK contains no pairing secret. Keep the Mac awake and signed in with the dashboard running and the reviewer portal open. Calls use the dashboard’s 5 AM IST shift boundary. A future call appears only when its scheduled time is visible to the HUD. File counts and finish estimates can change.

## Connect once

1. Restart the updated Cadence server. Update [Cadence HUD](http://127.0.0.1:17832/cadence-hud.user.js) in the userscript manager and reload the portal. Check that the desktop dashboard receives updates.
2. Install [Tailscale](https://tailscale.com/download) on the Mac and Android phone. Connect both devices to a private network with MagicDNS and HTTPS enabled. Restrict access to the Mac’s TCP port 443 to the intended recipient using Tailscale access controls. Avoid granting broader access to your devices.
3. From the repository root on the Mac, run the following command. This installs a login agent running Python 3 and enables private HTTPS for the read-only bridge. Follow Tailscale’s HTTPS approval prompt if shown. The script stops if it detects existing HTTPS routing or Funnel configuration. Never publish the dashboard port 17832 or expose this service via Funnel.

   ```sh
   bash companion/setup.sh
   ```

4. Transfer only **Cadence.apk** to the phone running Android 8 or later. Open it and allow installation from the chosen source when prompted. Alternatively, with USB debugging authorized on the phone, run `adb install -r companion/Cadence.apk` from the repository root.
5. Allow notifications, tap **Connect**, and enter the printed Mac hostname and private token. Copy the token on the Mac with the command below and transfer it privately. Keep it out of screenshots, GitHub, logs and public chat.

   ```sh
   pbcopy < "$HOME/Library/Application Support/Cadence/phone.key"
   ```

6. Open the bell and tap the **speaker** beside **Finished alert sound**. Android should show **Cadence · Sound preview** and play the same high-priority sound used when the portal returns to idle. This works before pairing, even if the last call has already finished. For a different chime, tap **Choose MP3 or OGG**, select a local file, keep it on the phone and preview again. **Reset** restores the Cadence chime. If silent, check Android notification permissions, the **Portal idle** channel, notification volume and Do Not Disturb.
7. Leave **Call finished** on. Enable **Call started** or **Stream ended** separately if wanted. Under **Theme**, choose Spectrum, Aurora, Ember or Lagoon.
8. Long-press the home screen, add **Cadence live**, then resize it to show more details.

## Check the connection

- Confirm **Live** appears on Overview and the ongoing notification timer advances. With the VPN still connected, switch to mobile data and compare the phone status with the Mac.
- On the next call, check the stopwatch and file count. When audio stops, the timer should continue through remaining work. Once the portal clears, expect one finished alert and an idle timer. Calls completed before pairing are not replayed.
- Explore the timeline on **Overview** and **History** to compare call intervals and gaps in IST. Check **Leaves** against the desktop balance, including the current month’s credit.

Monitoring polls over the VPN every few seconds and uses battery. Android can delay updates while asleep. Reopen Cadence after a reboot or if the ongoing notification disappears. A stale HUD or disconnected Mac cannot confirm a call finish. The snapshot includes timing history, file counts and leave totals. It excludes transcripts, client names and leave notes.

## Stop sharing

Disable this dedicated Serve route and unload the login agent. If using the Mac App Store app, substitute `/Applications/Tailscale.app/Contents/MacOS/Tailscale` for `tailscale` if needed.

```sh
tailscale serve --https=443 off
launchctl bootout "gui/$(id -u)/app.cadence.partner"
mv "$HOME/Library/LaunchAgents/app.cadence.partner.plist" "$HOME/Library/Application Support/Cadence/disabled.plist"
```

To revoke the old token before running setup again, move the private phone.key out of the Cadence support directory while the service is stopped. Clearing the Android app’s storage removes its cached snapshot and token.

## Build and release

Run `bash companion/build.sh` from the repository root. The script expects a JDK 17, Android 35 platform and Android build tools 35. Set SDK to a directory containing android-35/android.jar and android-15/ with the extracted build tools, plus JAVA_HOME for the JDK. The build bundles the dashboard stylesheet and Albert Sans font.

Back up the generated signing directory securely. Every update must keep the same package name and signing key, increase android:versionCode and update android:versionName in AndroidManifest.xml. Never commit signing material, passwords, local dashboard data or pairing tokens. Check the staged files and repository history before making code public.
Push the rebuilt, signed `companion/Cadence.apk` with the version change to `main` in [colorblakc/cadence-android](https://github.com/colorblakc/cadence-android). Verify that the latest public [release](https://github.com/colorblakc/cadence-android/releases/latest) has tag `android-v<versionCode>` (for example, `android-v2` for version code 2) and the asset named exactly `Cadence.apk`. A source-only commit, draft or prerelease will not prompt the phone.

Cadence checks the latest release when opened. To check manually, tap the bell and **Check for updates**. Tap **Update**, allow installation from Cadence if prompted and confirm the Android installer. The app verifies the package, signing certificate and build number. Reopen Cadence and check that live updates resume.
