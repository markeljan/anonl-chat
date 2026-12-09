#!/usr/bin/env bash
# Builds the X launch-thread media kit in docs/submission/media/social/ from:
#   - the existing captioned production film docs/submission/media/anonl-fun-demo.mp4 (read only), and
#   - optionally, raw 2x card captures (scripts/social/capture.mjs) in $RAW to also rebuild post1..post4, post6.
# Usage:
#   scripts/social/build.sh                  # recuts teaser, GIF, film still (post5), and contact sheet
#   RAW=<capture dir> scripts/social/build.sh # also rebuilds raw-capture stills post1..post4, post6
set -euo pipefail
cd "$(dirname "$0")/../.."
RAW=${RAW:-}
OUT=docs/submission/media/social
FILM=docs/submission/media/anonl-fun-demo.mp4
BG=0x0a0f24
mkdir -p "$OUT"

# stack <in.png> <out.jpg> y0:y1 [y0:y1 ...]
# Crops horizontal bands from a full-width card capture, stacks them with a thin
# divider (so a reader can see rows were left out), pads to 16:9 and scales to 1600x900.
stack() {
  local in=$1 out=$2; shift 2
  local w; w=$(ffprobe -v error -show_entries stream=width -of csv=p=0 "$in")
  local f="" labels="" n=0 total=0
  for r in "$@"; do
    local y0=${r%:*} y1=${r#*:}
    if [ $n -gt 0 ]; then
      f+="color=c=0x2b3560:s=${w}x6:d=1[s$n];"; labels+="[s$n]"; total=$((total + 6))
    fi
    f+="[0:v]crop=${w}:$((y1 - y0)):0:${y0}[b$n];"; labels+="[b$n]"; total=$((total + y1 - y0)); n=$((n + 1))
  done
  local parts=$(( n * 2 - 1 ))
  local pw=$w ph=$total
  if [ $((w * 9)) -gt $((total * 16)) ]; then ph=$(( (w * 9 + 15) / 16 )); else pw=$(( (total * 16 + 8) / 9 )); fi
  if [ $parts -gt 1 ]; then f+="${labels}vstack=inputs=${parts}[v];"; else f+="${labels}null[v];"; fi
  f+="[v]pad=${pw}:${ph}:(ow-iw)/2:(oh-ih)/2:color=${BG},scale=1600:900:flags=lanczos,format=yuvj420p"
  ffmpeg -v error -y -i "$in" -filter_complex "$f" -frames:v 1 -q:v 3 "$out"
}

if [ -n "$RAW" ]; then
  ffmpeg -v error -y -i "$RAW/first-screen.png" -vf "crop=2000:1125:0:0,scale=1600:900:flags=lanczos,format=yuvj420p" -frames:v 1 -q:v 3 "$OUT/post1-first-screen.jpg"
  stack "$RAW/scan.png"          "$OUT/post2-scan-pools.jpg"   0:580 2705:2752 2843:2938 3085:3180
  stack "$RAW/dossier.png"       "$OUT/post3-dossier.jpg"      0:135 655:1099 1599:1829 2643:2800
  stack "$RAW/token-search.png"  "$OUT/post4-token-search.jpg" 0:609 2030:2098 2405:2475
  stack "$RAW/blink.png"         "$OUT/post6-blink-preview.jpg" 0:732
fi

# Post 5 still: scout agent dry run on anonl.fun (9 tools, live CoinGecko data) from the 2:52 film (171.5 s),
# cropped above the 72 px caption strip and scaled cleanly to 1600x900.
ffmpeg -v error -y -ss 171.5 -i "$FILM" -vf "crop=1120:630:80:9,scale=1600:900:flags=lanczos,format=yuvj420p" -frames:v 1 -q:v 3 "$OUT/post5-scout-dry-run.jpg"

# Teaser (26.0 s): four whole-caption windows of the 2:52 production film
# (scan, Inspect, Preview a quote, scout log), cut inside each caption boundary once the card/quote settles.
SEGS=("8.0 14.0" "21.0 27.0" "34.5 42.0" "48.5 55.0")
fc=""; cat=""; i=0
for s in "${SEGS[@]}"; do
  set -- $s; d=$(echo "$2 - $1" | bc)
  fc+="[0:v]trim=start=$1:end=$2,setpts=PTS-STARTPTS,fade=t=in:st=0:d=0.25,fade=t=out:st=$(echo "$d - 0.25" | bc):d=0.25[v$i];"
  cat+="[v$i]"; i=$((i + 1))
done
fc+="${cat}concat=n=$i:v=1:a=0,format=yuv420p[out]"
ffmpeg -v error -y -i "$FILM" -filter_complex "$fc" -map "[out]" -an -c:v libx264 -preset slow -crf 22 -profile:v high -pix_fmt yuv420p -movflags +faststart -r 30 "$OUT/anonl-fun-teaser.mp4"

# GIF: the /scan pools shot (film 8.0-14.0 s), 12 fps.
ffmpeg -v error -y -ss 8.0 -t 6.0 -i "$FILM" -vf "fps=12,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle" "$OUT/anonl-fun-scan.gif"

# Contact sheet: every still at 600 px wide (the X timeline check), two per row.
ls "$OUT"/post*.jpg | sort > /dev/null
ffmpeg -v error -y \
  -i "$OUT/post1-first-screen.jpg" -i "$OUT/post2-scan-pools.jpg" -i "$OUT/post3-dossier.jpg" \
  -i "$OUT/post4-token-search.jpg" -i "$OUT/post5-scout-dry-run.jpg" -i "$OUT/post6-blink-preview.jpg" \
  -filter_complex "[0]scale=600:-1[a];[1]scale=600:-1[b];[2]scale=600:-1[c];[3]scale=600:-1[d];[4]scale=600:-1[e];[5]scale=600:-1[f];[a][b][c][d][e][f]xstack=inputs=6:layout=0_0|610_0|0_347|610_347|0_694|610_694:fill=0x202020,pad=1220:1051:5:5:color=0x202020" \
  -frames:v 1 -q:v 3 "$OUT/contact-sheet.jpg"
echo built
