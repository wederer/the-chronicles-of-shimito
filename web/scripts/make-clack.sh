#!/bin/bash
# Synthesizes the shishi-odoshi "clack" (bamboo knocking on stone) with ffmpeg.
#
#   bash scripts/make-clack.sh [variant] [out.wav]
#
# Variants: a = classic hollow "kon", b = deeper, longer ring (the one in the game, default), c = bright, sharp, dry.
# Each is a few decaying sine partials (the bamboo body, an overtone series that is not harmonic,
# and a low stone thud), a short band-passed noise burst for the contact click, and a light echo
# like a garden wall. The knock starts at sample 0, so it lines up with the animation frame that
# plays it. Output is normalized to a -3 dB peak.
set -euo pipefail
VARIANT=${1:-b}
OUT=${2:-"$(dirname "$0")/../public/assets/audio/clack.wav"}

case "$VARIANT" in
  a) EXPR="exp(-22*t)*0.6*sin(2*PI*690*t)+exp(-34*t)*0.32*sin(2*PI*1830*t+0.5)+exp(-60*t)*0.18*sin(2*PI*2970*t+1)+exp(-90*t)*0.45*sin(2*PI*165*t)"
     NOISE_HZ=1900; NOISE_GAIN=0.5; ECHO="aecho=0.8:0.55:55|120:0.2|0.09"; LEN=0.70 ;;
  b) EXPR="exp(-15*t)*0.65*sin(2*PI*480*t)+exp(-24*t)*0.35*sin(2*PI*1270*t+0.4)+exp(-45*t)*0.15*sin(2*PI*2110*t+1.2)+exp(-70*t)*0.5*sin(2*PI*130*t)"
     NOISE_HZ=1300; NOISE_GAIN=0.45; ECHO="aecho=0.8:0.6:70|160:0.3|0.15"; LEN=0.90 ;;
  c) EXPR="exp(-30*t)*0.55*sin(2*PI*1050*t)+exp(-48*t)*0.35*sin(2*PI*2650*t+0.6)+exp(-80*t)*0.2*sin(2*PI*4100*t+1)+exp(-120*t)*0.35*sin(2*PI*220*t)"
     NOISE_HZ=3000; NOISE_GAIN=0.7; ECHO="aecho=0.8:0.4:40:0.12"; LEN=0.50 ;;
  *) echo "unknown variant $VARIANT (a, b or c)" >&2; exit 2 ;;
esac

TMP=$(mktemp -d)
trap 'rm -r "$TMP"' EXIT
FADE_AT=$(printf "%.2f" "$(echo "$LEN - 0.2" | bc)")
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='$EXPR':s=44100:d=$LEN" \
  -f lavfi -i "anoisesrc=d=0.03:c=white:a=1:s=44100" \
  -filter_complex "[1]afade=t=out:st=0:d=0.03:curve=exp,bandpass=f=$NOISE_HZ:width_type=q:w=1.5,volume=$NOISE_GAIN,apad=whole_dur=$LEN[n];[0][n]amix=inputs=2:duration=first:normalize=0,$ECHO,afade=t=out:st=$FADE_AT:d=0.2" \
  -ac 1 -c:a pcm_s16le "$TMP/raw.wav"
PEAK=$(ffmpeg -i "$TMP/raw.wav" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-*[0-9.]*\) dB/\1/p')
ffmpeg -loglevel error -y -i "$TMP/raw.wav" -af "volume=$(echo "-3 - ($PEAK)" | bc -l)dB" -c:a pcm_s16le "$OUT"
echo "clack variant $VARIANT -> $OUT"
