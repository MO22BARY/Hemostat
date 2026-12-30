#!/bin/sh
# Puts everything `blood check`, `test` and `build` need on Ubuntu 24.04, the viewer included.
# Run as root or with sudo available. CI uses it; so can a fresh container.
set -eu
BLOOD_VERSION=0.0.26
WGPU_VERSION=29.0.1.1
WGPU_SHA256=95a4d90c071005a98d03eab348beaa6b07e16eb00d1dcdb9f8348f75eb97ec5a

sudo=; [ "$(id -u)" = 0 ] || sudo=sudo
export DEBIAN_FRONTEND=noninteractive
$sudo apt-get update -q
# The viewer needs Clang 19 and the window, font and Vulkan packages; Mesa's lavapipe is a GPU in
# software, enough for headless tests.
$sudo apt-get install -yq --no-install-recommends ca-certificates curl git unzip clang-19 lld-19 libc6-dev \
  libwayland-dev libxcb1-dev libxcb-randr0-dev libxkbcommon-dev libfreetype-dev libharfbuzz-dev libfontconfig-dev \
  mesa-vulkan-drivers fonts-dejavu-core

work=$(mktemp -d)
curl -fsSL --retry 3 -o "$work/wgpu.zip" "https://github.com/gfx-rs/wgpu-native/releases/download/v$WGPU_VERSION/wgpu-linux-x86_64-release.zip"
echo "$WGPU_SHA256  $work/wgpu.zip" | sha256sum -c -
unzip -q "$work/wgpu.zip" -d "$work/wgpu"
$sudo cp -r "$work/wgpu/include/." /usr/local/include/
$sudo cp "$work/wgpu/lib/"* /usr/local/lib/
$sudo ldconfig

curl -fsSL --retry 3 -o "$work/install.sh" "https://raw.githubusercontent.com/anomalyco/blood/v$BLOOD_VERSION/tools/install/install.sh"
sh "$work/install.sh" --version "$BLOOD_VERSION"
rm -rf "$work"
if [ -n "${GITHUB_PATH:-}" ]; then
  echo "$HOME/.blood/bin" >> "$GITHUB_PATH"
  echo "BLOOD_CC=/usr/lib/llvm-19/bin/clang" >> "$GITHUB_ENV"
fi
