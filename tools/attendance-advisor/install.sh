#!/bin/bash
# One-time setup on the Mac mini. Run from this folder:  bash install.sh
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is missing. Install it first (brew install node)."; exit 1; }
command -v claude >/dev/null || { echo "Claude Code is missing or not signed in (run: claude)."; exit 1; }
[ -f service-account.json ] || { echo "Put the Firebase key here first, named service-account.json (Firebase console > Project settings > Service accounts > Generate new private key)."; exit 1; }
npm install --silent
node selftest.mjs
echo "Trying one coaching note without saving (takes about a minute)..."
node advisor.mjs --dry
D="$(pwd)"; N="$(command -v node)"
for job in advisor chat; do
  if [ $job = advisor ]; then EXTRA='<key>StartCalendarInterval</key><dict><key>Hour</key><integer>6</integer><key>Minute</key><integer>30</integer></dict>'; else EXTRA='<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>'; fi
  cat > ~/Library/LaunchAgents/com.angkor.attendance-$job.plist <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.angkor.attendance-$job</string>
<key>ProgramArguments</key><array><string>$N</string><string>$D/$job.mjs</string></array>
<key>WorkingDirectory</key><string>$D</string>
$EXTRA
<key>StandardOutPath</key><string>$D/$job.log</string><key>StandardErrorPath</key><string>$D/$job.log</string>
</dict></plist>
P
  launchctl unload ~/Library/LaunchAgents/com.angkor.attendance-$job.plist 2>/dev/null || true
  launchctl load ~/Library/LaunchAgents/com.angkor.attendance-$job.plist
done
echo "Done. Notes are written every day at 6:30 AM and the chat answers within seconds."
echo "Write today's notes now with:  node advisor.mjs"
