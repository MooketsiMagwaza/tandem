#!/bin/bash
# Render the two new sequences. Keep the original approval take and its sound in sync.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p out
g++ -std=c++17 -O3 tools/headless.cpp -o out/headless $(pkg-config --cflags --libs cairo-ft libjpeg)
if [[ ${1:-} = still ]]; then out/headless "$2"; exit; fi
ref=${1:?Pass the local 38.03 second Wall v2 reference}
[[ $(ffprobe -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames -of csv=p=0 "$ref") = 1080,1920,60/1,2282 ]]
# Short independent clips bound the encoder's memory. Leave the approval on frame 1147.
mkdir -p out/server
encode=(-c:v libx264 -threads 2 -preset veryfast -crf 16 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -an)
piece() {
  local start=$1 end=$2 dst=out/server/$1.mp4
  if [[ $start != 494 && "$dst" -nt tools/headless.cpp && "$dst" -nt tools/headless.sh && "$dst" -nt "$ref" ]]; then return; fi
  if [[ $start = 494 ]]; then
    ffmpeg -loglevel error -y -threads 2 -i "$ref" -vf "trim=start_frame=$start:end_frame=$end,setpts=PTS-STARTPTS" "${encode[@]}" "$dst.tmp.mp4"
  else
    out/headless "$start" "$end" | ffmpeg -loglevel error -y -f rawvideo -pix_fmt bgr0 -s 1080x1920 -r 60 -i - -filter_threads 1 -vf 'scale=out_color_matrix=bt709,setsar=1' "${encode[@]}" "$dst.tmp.mp4"
  fi
  mv "$dst.tmp.mp4" "$dst"
  echo "Rendered $start to $end"
}
cuts=(0 154 268 494 1346 1460 1573 1686 1800 1900 2020 2140 2282)
: > out/server/list.txt
jobs=()
for ((i=0; i<${#cuts[@]}-1; i++)); do
  echo "file '${cuts[i]}.mp4'" >> out/server/list.txt
  piece "${cuts[i]}" "${cuts[i+1]}" &
  jobs+=("$!")
  if (( ${#jobs[@]} == 3 || i == ${#cuts[@]} - 2 )); then
    for job in "${jobs[@]}"; do wait "$job"; done
    jobs=()
  fi
done
ffmpeg -loglevel error -y -f concat -safe 0 -i out/server/list.txt -i "$ref" -map 0:v:0 -map 1:a:0 -c copy -movflags +faststart out/tandem-headless.mp4
ffmpeg -loglevel error -y -ss 36.3 -i out/tandem-headless.mp4 -frames:v 1 -q:v 2 out/tandem-headless.jpg
node tools/wall-sound.mjs 126.9 0.2 40 out/headless-clicks.wav two
ffmpeg -loglevel error -y -i out/tandem-headless.mp4 -i out/headless-clicks.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 256k -movflags +faststart out/tandem-headless-clicks-only.mp4
