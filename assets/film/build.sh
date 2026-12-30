#!/bin/bash
# Makes assets/film.mp4, film.gif, poster.png and social.png with Bloodshot, Anomaly's film studio in Blood:
#
#     assets/film/build.sh [stills]
#
# `stills` renders only the two posters. The whole film takes about ten minutes on a laptop.
# Needs what Bloodshot needs (docs/setup.md there: Vulkan, Clang, FFmpeg 8 with headers, wgpu-native)
# and the font JetBrains Mono. FILM_DIR holds the Bloodshot checkout. FILM_RUN may name a wrapper
# for every build and render, such as one that limits the processor.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
assets=$(dirname "$here")
work=${FILM_DIR:-$HOME/.cache/hemostat-film}
shot=$work/bloodshot
pin=477f3878b318c524ac750d498f76b01fb66d4981
read -ra run <<< "${FILM_RUN:-env}"

if [ ! -d "$shot" ]; then
  mkdir -p "$shot"
  git -C "$shot" init -q
  git -C "$shot" fetch -q --depth 1 https://github.com/anomalyco/bloodshot.git "$pin"
  git -C "$shot" checkout -q FETCH_HEAD
fi
cd "$shot"
[ -d pkg/ui ] || ./scripts/bloodshot setup

font=$(fc-list ':family=JetBrains Mono:style=ExtraBold' file | head -n 1)
[ -n "$font" ] || { echo "JetBrains Mono ExtraBold is not installed" >&2; exit 1; }
cp "${font%:*}" assets/fonts/jetbrains-mono-800.ttf
cp "$here"/*.blood src/examples/flagship/

"${run[@]}" ./scripts/bloodshot build hemostat_poster
"${run[@]}" ./target/hemostat_poster --still target/poster.png --at f0
"${run[@]}" ./target/hemostat_poster --set card=true --still target/card.png --at f0
ffmpeg -v error -y -i target/poster.png -pix_fmt rgb24 -compression_level 100 "$assets/poster.png"
ffmpeg -v error -y -i target/card.png -pix_fmt rgb24 -compression_level 100 "$assets/social.png"
[ "${1:-}" != stills ] || exit 0

"${run[@]}" ./scripts/bloodshot verify hemostat
# Motion blur costs a whole pass a sample, so only the fast shots get it.
blur=0..240:4,336..375:4,375..400:8,600..810:2,870..960:4,1380..1430:4,2370..2405:8
"${run[@]}" ./target/hemostat --render target/film.mp4 --preset print --shutter-samples 1 --shutter-range "$blur"
ffmpeg -v error -y -i target/film.mp4 -c:v libx264 -preset slow -crf 21 -pix_fmt yuv420p -c:a copy -movflags +faststart "$assets/film.mp4"
# The README shows the drop and the clamp.
ffmpeg -v error -y -ss 4 -t 6 -i target/film.mp4 \
  -vf "fps=20,scale=900:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=4" \
  "$assets/film.gif"
