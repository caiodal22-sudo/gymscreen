#!/usr/bin/env bash
# Roda os testes ponta a ponta localmente (player real + painel com API simulada).
# Requer: Postgres 15+ em /tmp/pg:54322 (ver docs/TESTING.md), Google Chrome,
# Python 3 com playwright e Pillow, ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/../.."
WORK=${WORK:-/tmp/gymscreen-e2e}
mkdir -p "$WORK/media/_src"

python3 - "$WORK/media/_src" <<'PY'
import sys
from PIL import Image, ImageDraw
img = Image.new("RGB", (1920, 1080), (20, 22, 26))
d = ImageDraw.Draw(img)
d.rectangle([0, 760, 1920, 1080], fill=(242, 183, 5))
d.text((120, 300), "VERAO FORCA TOTAL", fill=(255, 255, 255))
img.save(f"{sys.argv[1]}/promo.jpg", quality=88)
PY
ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=6" \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$WORK/media/_src/clip.mp4"
ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=15" \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$WORK/media/_src/long.mp4"
# Mídia vertical, como posts e reels do Instagram
ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=1080x1350" -frames:v 1 "$WORK/media/_src/post.jpg"
ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=720x1280:rate=30:duration=8" \
  -c:v libx264 -pix_fmt yuv420p -movflags +faststart "$WORK/media/_src/reel.mp4"

VITE_SUPABASE_URL=http://localhost:8787 VITE_SUPABASE_ANON_KEY=e2e npx vite build --outDir "$WORK/dist" --emptyOutDir
VITE_SUPABASE_URL=https://demo.supabase.co VITE_SUPABASE_ANON_KEY=demo npx vite build --outDir "$WORK/dist-admin" --emptyOutDir
node tests/e2e/seed.mjs gymscreen_e2e "$WORK/media" > "$WORK/seed.json"

node tests/e2e/harness.mjs "$WORK/dist" "$WORK/media" gymscreen_e2e 8787 > "$WORK/harness.log" 2>&1 &
H1=$!
node tests/e2e/harness.mjs "$WORK/dist-admin" "$WORK/media" gymscreen_e2e 8788 > "$WORK/harness-admin.log" 2>&1 &
H2=$!
trap 'kill $H1 $H2 2>/dev/null || true' EXIT
sleep 1

python3 tests/e2e/player_e2e.py "$WORK/seed.json" "$WORK/player"
python3 tests/e2e/admin_visual.py http://localhost:8788 "$WORK/admin" "$WORK/media/_src"
echo "Capturas em $WORK/player e $WORK/admin"
