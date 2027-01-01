#!/bin/bash
# Double-click to play the town of Ember Isle in a window of its own.
# Left click walks and attacks, the wheel zooms, M turns the sound off and on, Esc closes.
APP="/Users/Shared/Epic Games/UE_5.9/Engine/Binaries/Mac/UnrealEditor.app"
HERE="$(cd "$(dirname "$0")" && pwd)"
GAME="$HERE/EclipseRealms/EclipseRealms.uproject"
LOG="$HERE/play.log"
if [ ! -d "$APP" ] || [ ! -f "$GAME" ]; then
  echo "I can't find Unreal Engine 5.9 or the game next to this file."; read -n 1 -s -r -p "Press a key to close."; exit 1
fi
echo "Starting Eclipse Realms. The window takes about half a minute to appear."
echo "Left click walks and attacks. The wheel zooms. M turns the sound off and on. Esc closes."
open -n -W "$APP" --args "$GAME" "/Game/Realms/L_ember_isle?game=/Script/EclipseRealms.RealmsGame" -game -windowed -ResX=1600 -ResY=900 -nosplash -unattended -abslog="$LOG" "$@"
if grep -q "REALMS closed with Esc" "$LOG" 2>/dev/null; then echo "Closed."; else echo "The game has ended. Its log is $LOG"; fi
