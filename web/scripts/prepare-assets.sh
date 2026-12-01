#!/usr/bin/env bash
# Builds web/public/assets from the original 2011 files. The originals are never modified.
# Needs ImageMagick 7 (`magick`). Re-run whenever source art changes:  npm run assets
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"          # repo root
OUT="$ROOT/web/public/assets"
RES="$ROOT/Game 0.17/bin/resources"                   # reference version
LVL="$RES/levels/level1/img"

# Hi-res art is 1000x1000; 0.2 makes the beaver about 100 px tall on an 800x600 screen.
HIRES_SCALE="20%"

command -v magick >/dev/null || { echo "ImageMagick 7 (magick) is required" >&2; exit 1; }

rm -rf "$OUT"
mkdir -p "$OUT"/{sprites,bg,audio}

# Union of the trim boxes of several frames, so every frame of a set is cropped identically
# and the animation does not wobble. Prints WxH+X+Y.
union_bbox() {
  local minx=99999 miny=99999 maxx=0 maxy=0 f box w h x y
  for f in "$@"; do
    box=$(magick "$f" -fuzz 5% -format '%@' info:)
    IFS='x+' read -r w h x y <<<"$box"
    (( x < minx )) && minx=$x
    (( y < miny )) && miny=$y
    (( x + w > maxx )) && maxx=$((x + w))
    (( y + h > maxy )) && maxy=$((y + h))
  done
  echo "$((maxx - minx))x$((maxy - miny))+$minx+$miny"
}

# --- Player, hi-res set (July 2011). Right-facing only; the game flips at runtime. ---
PLAYER_SRC=(Biberbody Biberbody2 Biberbody3 Biberbodysword Biberbodysword2 Biberbodysword3 slash2 slash2-2 slash2-3)
PLAYER_OUT=(walk1 walk2 walk3 sword1 sword2 sword3 slash1 slash2 slash3)
files=()
for n in "${PLAYER_SRC[@]}"; do files+=("$ROOT/$n.png"); done
BOX=$(union_bbox "${files[@]}")
echo "player crop: $BOX"
for i in "${!PLAYER_SRC[@]}"; do
  magick "$ROOT/${PLAYER_SRC[$i]}.png" -crop "$BOX" +repage -resize "$HIRES_SCALE" \
    -strip "$OUT/sprites/biber-${PLAYER_OUT[$i]}.png"
done

# --- Enemy (purple ninja beaver). JPG on white: flood-fill the background from the corners
# only, so white details inside the drawing (eyes, shuriken) stay opaque. ---
ENEMY_SRC=("$ROOT/Images/Biberenemy.jpg" "$ROOT/Images/Biberenemy2.jpg")
BOX=$(union_bbox "${ENEMY_SRC[@]}")
echo "enemy crop: $BOX"
for i in "${!ENEMY_SRC[@]}"; do
  magick "${ENEMY_SRC[$i]}" -alpha set -fuzz 12% -fill none \
    -draw "color 0,0 floodfill" -draw "color 999,0 floodfill" \
    -draw "color 0,999 floodfill" -draw "color 999,999 floodfill" \
    -crop "$BOX" +repage -resize "$HIRES_SCALE" -strip "$OUT/sprites/enemy$((i + 1)).png"
done

# --- Original small sprites (fallback set) ---
for i in 1 2 3; do cp "$RES/img/Biber$i.png" "$OUT/sprites/biber-small$i.png"; done

# --- Dash: the old 150x120 frames, scaled 2x to match the hi-res beaver and placed on the same
# canvas size as the player frames (feet at the bottom), shifted left so the dashing torso lines up
# with the walking torso (centre x ~77). Same frame size means no hitbox jumps between animations. ---
PLAYER_SIZE=$(magick identify -format '%wx%h' "$OUT/sprites/biber-walk1.png")
files=()
for i in 1 2 3 4 5 6 7; do files+=("$RES/img/Dash$i.png"); done
BOX=$(union_bbox "${files[@]}")
echo "dash crop: $BOX -> canvas $PLAYER_SIZE"
for i in 1 2 3 4 5 6 7; do
  magick -size "$PLAYER_SIZE" xc:none \
    \( "$RES/img/Dash$i.png" -crop "$BOX" +repage -resize 200% \) \
    -gravity southwest -geometry -33+0 -composite -depth 8 -strip "$OUT/sprites/dash$i.png"
done
cp "$RES/img/shuriken.png" "$OUT/sprites/shuriken.png"

# --- Level 1 parallax layers + foreground trees ---
for n in bg1 bg2 bg4; do magick "$LVL/$n.png" -strip "$OUT/bg/level1-$n.png"; done
# bg3 holds both the mountains and the grass/earth strip. The original scrolled them together at
# 0.5, which made the beaver slide over the ground. Split them: mountains keep 0.5, the ground
# scrolls with the world (1.0). The strip is cropped inside its black side outlines so it tiles.
magick "$LVL/bg3.png" -crop 1800x499+0+0 +repage -strip "$OUT/bg/level1-bg3.png"
magick "$LVL/bg3.png" -crop 1793x99+6+499 +repage -strip "$OUT/bg/level1-ground.png"
# Single tree (the same one the original foreground strip repeats), upscaled 2.5x so trees can
# tower over the characters. Lanczos keeps the outlines reasonably clean.
magick "$RES/img/screw-you-tree.png" -filter Lanczos -resize 250% -strip "$OUT/sprites/tree.png"

# --- Sounds (small WAVs, kept as-is) ---
cp "$RES/sounds/jump.wav" "$RES/sounds/land.wav" "$RES/sounds/yoo.wav" "$OUT/audio/"
# dash.wav is 5 s, but only the first ~1.2 s has sound and it clips: trim, fade out, quieten.
if command -v ffmpeg >/dev/null; then
  ffmpeg -loglevel error -y -i "$ROOT/Game 0.15/sounds/dash.wav" -t 0.9 \
    -af "volume=0.6,afade=t=out:st=0.5:d=0.4" "$OUT/audio/dash.wav"
else
  cp "$ROOT/Game 0.15/sounds/dash.wav" "$OUT/audio/"
fi
# clack.wav (shishi-odoshi on the title screen) is synthesized, see make-clack.sh.
if command -v ffmpeg >/dev/null; then bash "$(dirname "$0")/make-clack.sh" b "$OUT/audio/clack.wav"; fi
# The ability sounds are synthesized too, see make-sounds.sh.
if command -v ffmpeg >/dev/null; then bash "$(dirname "$0")/make-sounds.sh" "$OUT/audio"; fi

echo "done:"
( cd "$OUT" && find . -type f | sort | while read -r f; do
    printf '  %-28s %8s  %s\n' "$f" "$(wc -c <"$f" | tr -d ' ')" \
      "$( [[ $f == *.png ]] && magick identify -format '%wx%h' "$f" || true)"
  done )
