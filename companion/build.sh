#!/bin/bash
set -eu
cd "$(dirname "$0")"
sdk=${SDK:-/private/tmp/cadbuild}
export JAVA_HOME=${JAVA_HOME:-$sdk/amazon-corretto-17.jdk/Contents/Home}
export PATH="$JAVA_HOME/bin:$sdk/android-15:$PATH"
jar="$sdk/android-35/android.jar"
out=$(mktemp -d)
mkdir "$out/assets" "$out/classes"
cp -R assets/. ../dashboard/styles.css ../dashboard/fonts "$out/assets/"
aapt2 compile --dir res -o "$out/res.zip"
aapt2 link -I "$jar" --manifest AndroidManifest.xml -A "$out/assets" --java "$out" -o "$out/base.apk" "$out/res.zip"
javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$jar:$sdk/android-15/core-lambda-stubs.jar" -d "$out/classes" src/*.java "$out/app/cadence/partner/R.java"
d8 --lib "$jar" --min-api 26 --output "$out" "$out"/classes/app/cadence/partner/*.class
(cd "$out" && zip -q base.apk classes.dex)
zipalign -f 4 "$out/base.apk" "$out/aligned.apk"
key=signing
mkdir -p "$key"
chmod 700 "$key"
umask 077
if [ ! -f "$key/key.p12" ]; then
  openssl rand -hex 24 > "$key/pass"
  keytool -genkeypair -keystore "$key/key.p12" -storepass:file "$key/pass" -alias cadence -keyalg RSA -keysize 3072 -validity 10000 -dname CN=Cadence
fi
apksigner sign --ks "$key/key.p12" --ks-pass file:"$key/pass" --out Cadence.apk "$out/aligned.apk"
apksigner verify --verbose Cadence.apk
