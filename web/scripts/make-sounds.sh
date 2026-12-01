#!/bin/bash
# Synthesizes the small ability sounds with ffmpeg (no 2011 originals exist for them).
#
#   bash scripts/make-sounds.sh [out-dir]
#
# Each sound starts at sample 0, so it lines up with the animation frame that plays it, and is
# normalized to a -3 dB peak. The noise seeds are fixed, so re-running gives the same files.
set -euo pipefail
OUT=${1:-"$(cd "$(dirname "$0")/.." && pwd)/public/assets/audio"}
TMP=$(mktemp -d "${TMPDIR:-/tmp}/sounds.XXXXXX")
trap 'rm -r "$TMP"' EXIT

# make <name> <seconds> <aevalsrc expression> <noise filter chain>
make() {
  ffmpeg -loglevel error -y -f lavfi -i "aevalsrc='$3':s=44100:d=$2" \
    -f lavfi -i "anoisesrc=d=$2:c=white:a=1:s=44100:seed=7" \
    -filter_complex "[1]$4[n];[0][n]amix=inputs=2:duration=first:normalize=0" -ac 1 -c:a pcm_s16le "$TMP/raw.wav"
  local peak
  peak=$(ffmpeg -i "$TMP/raw.wav" -af volumedetect -f null - 2>&1 | sed -n 's/.*max_volume: \(-*[0-9.]*\) dB/\1/p')
  ffmpeg -loglevel error -y -i "$TMP/raw.wav" -af "volume=$(echo "-3 - ($peak)" | bc -l)dB" -c:a pcm_s16le "$OUT/$1.wav"
  echo "$1.wav"
}

# Teeth on wood: two quick crunches.
make gnaw 0.22 "0.4*exp(-60*t)*sin(2*PI*310*t)+if(gte(t,0.1),0.4*exp(-60*(t-0.1))*sin(2*PI*270*(t-0.1)),0)" \
  "bandpass=f=1500:width_type=q:w=1,volume='1.2*exp(-45*mod(t,0.1))':eval=frame"
# Ninja smoke: a soft thump, then air rushing out.
make poof 0.6 "0.7*exp(-22*t)*sin(2*PI*(150-120*t)*t)" \
  "lowpass=f=1800,highpass=f=250,volume='0.9*min(1,t/0.012)*exp(-8*t)':eval=frame"
# Nothing to summon with: a dull knock.
make deny 0.15 "0.6*exp(-35*t)*sin(2*PI*120*t)" "lowpass=f=300,volume='0.2*exp(-40*t)':eval=frame"
# Hook: rope whooshing out, and iron biting into something.
make hook 0.3 "0" "bandpass=f=2200:width_type=q:w=0.8,volume='exp(-9*t)*min(1,t/0.02)':eval=frame"
make hookhit 0.25 "exp(-25*t)*(0.5*sin(2*PI*1900*t)+0.35*sin(2*PI*2870*t))+0.5*exp(-60*t)*sin(2*PI*190*t)" \
  "highpass=f=2000,volume='0.4*exp(-90*t)':eval=frame"
# Splash: a broad burst of water with a few drops after it.
make splash 0.5 "if(gte(t,0.16),0.12*exp(-40*(t-0.16))*sin(2*PI*900*(t-0.16)),0)+if(gte(t,0.25),0.09*exp(-40*(t-0.25))*sin(2*PI*1250*(t-0.25)),0)" \
  "bandpass=f=1100:width_type=q:w=0.5,volume='min(1,t/0.008)*exp(-9*t)':eval=frame"
# Blade on blade: a shuriken blocked by a sword.
make block 0.3 "exp(-16*t)*(0.4*sin(2*PI*2350*t)+0.3*sin(2*PI*3610*t)+0.2*sin(2*PI*5120*t))" \
  "highpass=f=4000,volume='0.5*exp(-110*t)':eval=frame"
