#!/bin/bash
# Assemble the voiced demo video from the silent v1 + TTS narration.
# Segments (seconds, from demo/SCRIPT.md): title 0-4, run 4-14, monitor
# 14-26, gate 26-38, kill 38-49, end 49-53.267.
# Each narration line starts at its segment start; audio is padded with
# silence to the segment length. The end card is re-rendered (run-5
# scorecard) at exactly the last line's length (4.4s).
set -euo pipefail
cd "$(dirname "$0")"
SRC=adpilot-demo.mp4
VO=vo
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# Segment boundaries: start durations
declare -a STARTS=(0 4 14 26 38 49)
declare -a DURS=(4 10 12 12 11 4.4)
declare -a AUDIOS=(seg1-title seg2-run seg3-monitor seg4-gate seg5-kill seg6-end)

for i in 0 1 2 3 4 5; do
  if [ "$i" = 5 ]; then
    # End card: re-rendered still (run-5 scorecard) for exactly the narration length.
    ffmpeg -hide_banner -loglevel error -y -loop 1 -t 4.4 -i endcard.png \
      -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -r 30 -an "$TMP/v$i.mp4"
  else
    # Frame-accurate video cut (re-encode; source has no audio track).
    ffmpeg -hide_banner -loglevel error -y -ss "${STARTS[$i]}" -t "${DURS[$i]}" \
      -i "$SRC" -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -r 30 \
      -an "$TMP/v$i.mp4"
  fi
  # Mux narration, padded with silence to the video length.
  ffmpeg -hide_banner -loglevel error -y -i "$TMP/v$i.mp4" -i "$VO/${AUDIOS[$i]}.wav" \
    -filter_complex "[1:a]apad[a]" -map 0:v -map "[a]" \
    -c:v copy -c:a aac -b:a 128k -shortest "$TMP/m$i.mp4"
  printf 'segment %d: video %ss, audio %ss\n' "$i" "${DURS[$i]}" \
    "$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$VO/${AUDIOS[$i]}.wav")"
done

# Concatenate (re-encode once for clean A/V sync) -> voiced demo.
ffmpeg -hide_banner -loglevel error -y \
  -i "$TMP/m0.mp4" -i "$TMP/m1.mp4" -i "$TMP/m2.mp4" \
  -i "$TMP/m3.mp4" -i "$TMP/m4.mp4" -i "$TMP/m5.mp4" \
  -filter_complex "[0:v][0:a][1:v][1:a][2:v][2:a][3:v][3:a][4:v][4:a][5:v][5:a]concat=n=6:v=1:a=1[v][a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart adpilot-demo-vo.mp4

ffprobe -v error -show_entries stream=codec_type,codec_name,width,height -show_entries format=duration \
  -of default=noprint_wrappers=1 adpilot-demo-vo.mp4
