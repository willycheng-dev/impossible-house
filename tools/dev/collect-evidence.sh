#!/usr/bin/env bash
# Copy the selected screenshots and result files of the browser runs from e2e/out/ (git-ignored) into docs/evidence/.
# Run after: npm run e2e:touch, e2e:recovery, e2e:ui, e2e:layout  (e2e:evidence writes docs/evidence/desktop itself).
set -euo pipefail
cd "$(dirname "$0")/../.."
O=e2e/out E=docs/evidence
mkdir -p "$E/mobile" "$E/desktop-ui" "$E/recovery"
for n in 01-ch1-house-from-courtyard 03-ch2-gallery-looking-back 05-ch3-box-across-threshold 07-ch5-dial-after 09-end-screen; do
  cp "$O/playthrough-touch/$n.png" "$E/mobile/touch-play-844x390-$n.png"
done
cp "$O/playthrough-touch/result.json" "$E/mobile/touch-playthrough.json"
for n in 390x844-en-end 390x844-zh-hints 390x844-zh-hud 390x844-zh-pause 390x844-zh-title 844x390-en-end 844x390-en-hints 844x390-en-hud 844x390-en-pause 844x390-zh-settings; do
  cp "$O/layout/$n.png" "$E/mobile/layout-$n.png"
done
for n in 1280x720-en-settings 1280x720-zh-hints 1280x720-zh-pause 1440x900-en-title 1440x900-zh-end; do
  cp "$O/layout/$n.png" "$E/desktop-ui/$n.png"
done
for n in context-lost no-webgl2 save-corrupt; do cp "$O/ui/$n.png" "$E/desktop-ui/$n.png"; done
cp "$O/layout/report.json" "$E/layout-report.json"
cp "$O/recovery/01-wrong-side-of-glass.png" "$O/recovery/02-hints-on-wrong-side.png" "$O/recovery/03-chapter5-done.png" "$O/recovery/result.json" "$E/recovery/"
echo "evidence collected"
