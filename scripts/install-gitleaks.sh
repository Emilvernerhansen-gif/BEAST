#!/usr/bin/env bash
# Installs the gitleaks version pinned in third_party/lock.json into tools/bin,
# verifying the release archive against the pinned SHA-256. Idempotent.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
version=$(node -e 'console.log(require("./third_party/lock.json").gitleaks.version)')
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) plat=linux_x64 ;;
  Linux-aarch64|Linux-arm64) plat=linux_arm64 ;;
  Darwin-x86_64) plat=darwin_x64 ;;
  Darwin-arm64) plat=darwin_arm64 ;;
  *) echo "install-gitleaks: unsupported platform $(uname -s)-$(uname -m)" >&2; exit 1 ;;
esac
expected=$(node -e "console.log(require('./third_party/lock.json').gitleaks.sha256['$plat'] ?? '')")
[ -n "$expected" ] || { echo "install-gitleaks: no pinned checksum for $plat" >&2; exit 1; }
bin="tools/bin/gitleaks"
if [ -x "$bin" ] && "$bin" version 2>/dev/null | grep -qx "$version"; then
  echo "install-gitleaks: gitleaks $version already installed"
  exit 0
fi
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
archive="gitleaks_${version}_${plat}.tar.gz"
curl -fsSL --retry 3 -o "$tmp/$archive" "https://github.com/gitleaks/gitleaks/releases/download/v${version}/${archive}"
if command -v sha256sum >/dev/null; then actual=$(sha256sum "$tmp/$archive" | cut -d' ' -f1); else actual=$(shasum -a 256 "$tmp/$archive" | cut -d' ' -f1); fi
if [ "$actual" != "$expected" ]; then
  echo "install-gitleaks: checksum mismatch for $archive (expected $expected, got $actual)" >&2
  exit 1
fi
tar -xzf "$tmp/$archive" -C "$tmp" gitleaks
mkdir -p tools/bin
install -m 0755 "$tmp/gitleaks" "$bin"
echo "install-gitleaks: installed gitleaks $("$bin" version) to $bin (sha256 verified)"
