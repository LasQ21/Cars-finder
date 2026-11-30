#!/data/data/com.termux/files/usr/bin/sh
# Termux:Boot start script. Copy to ~/.termux/boot/ and `chmod +x` it.
# Keeps the CPU awake and restarts the collector 30 s after any exit.
termux-wake-lock
cd "$HOME/Cars-finder/apps/collector" || exit 1
mkdir -p logs
export LOG_STDOUT=0
while true; do
  node --import tsx src/main.ts 2>> logs/crash.log
  sleep 30
done
