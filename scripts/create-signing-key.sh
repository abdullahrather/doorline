#!/usr/bin/env bash
# Creates the key that signs Doorline's Android releases and stores it as GitHub secrets, so CI
# signs the APK. Run it once, from the repo, with gh signed in:
#
#   scripts/create-signing-key.sh [folder]      (default folder: ~/doorline-signing)
#
# The folder keeps the key and its password. Back it up somewhere safe, away from this computer:
# Android accepts an update only when it's signed with the same key, so if the key is lost, people
# must uninstall the app to get a new version. Nothing secret is printed.
#
# Needs keytool (from a JDK), openssl and gh.
set -euo pipefail

folder="${1:-$HOME/doorline-signing}"
repo="abdullahrather/doorline"

for tool in keytool openssl gh; do
  command -v "$tool" >/dev/null || { echo "$tool is missing." >&2; exit 1; }
done
if [ -e "$folder" ]; then
  echo "$folder already exists. The key is made once; to replace it, move that folder away first." >&2
  exit 1
fi

mkdir -m 700 "$folder"
umask 077
SIGNING_PASSWORD="$(openssl rand -hex 24)"
export SIGNING_PASSWORD
printf '%s\n' "$SIGNING_PASSWORD" > "$folder/password.txt"

# The app's signing key, valid for about 27 years. The alias and name are what CI checks.
keytool -genkeypair -keystore "$folder/android.jks" -storetype PKCS12 -alias doorline \
  -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Doorline" \
  -storepass:env SIGNING_PASSWORD -keypass:env SIGNING_PASSWORD 2>/dev/null

base64 -w0 "$folder/android.jks" | gh secret set ANDROID_KEYSTORE -R "$repo"
printf '%s' "$SIGNING_PASSWORD" | gh secret set SIGNING_PASSWORD -R "$repo"

echo "Done. The secrets ANDROID_KEYSTORE and SIGNING_PASSWORD are set on $repo."
echo "Back up $folder now, and keep it private."
