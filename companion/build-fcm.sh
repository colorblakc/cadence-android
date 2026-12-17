#!/bin/bash
set -eu
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to an Android SDK with platform 35 and build-tools 35.0.0}"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 installation}"
GRADLE=${GRADLE:-./gradlew}
"$GRADLE" --no-daemon clean assembleRelease
"$ANDROID_HOME/build-tools/35.0.0/apksigner" sign --ks signing/key.p12 --ks-pass file:signing/pass --out Cadence.apk build/outputs/apk/release/cadence-android-release-unsigned.apk
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose Cadence.apk
