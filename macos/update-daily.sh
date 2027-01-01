#!/bin/sh
#
# Run bin/update once a day from launchd (com.wmayner.update), logging to
# ~/Library/Logs/update.log. A failed run is tried again an hour or more later,
# at most 3 times a day, since most failures are passing network trouble. A
# notification is posted when the third try fails, or when a run fails and the
# last one on an earlier day had failed too.
#
# launchd calls this every 15 minutes, and it does nothing unless all of these
# hold:
# - It has not succeeded yet today, has tried fewer than 3 times, and not in
#   the last hour. The day starts at 04:00, so a late night counts as the day
#   before.
# - Someone has used the keyboard or trackpad in the last 10 minutes. A
#   sleeping laptop wakes briefly on its own (a "dark wake") for maintenance,
#   and a fixed-time job that fires then gets a few seconds of flaky or no
#   network before the Mac sleeps again. That made most steps fail.
# - github.com is reachable.
# caffeinate then keeps the Mac from idle-sleeping in the middle of the run.

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/opt/homebrew/sbin:$HOME/.asdf/shims:/usr/bin:/bin:/usr/sbin:/sbin"
log="$HOME/Library/Logs/update.log"
# "DAY TRIES TIME" after a try, "DAY done" after success.
stamp="$HOME/Library/Logs/update.lastrun"
# The day of the first failure not yet notified; removed by a success.
pending="$HOME/Library/Logs/update.failing"

today=$(/bin/date -v-4H +%F)
now=$(/bin/date +%s)
last_day='' tries='' last_time=''
[ -f "$stamp" ] && read -r last_day tries last_time <"$stamp"
if [ "$last_day" = "$today" ]; then
  case $tries in
    [12]) [ $((now - last_time)) -ge 3600 ] || exit 0 ;;
    *) exit 0 ;;  # done, or 3 tries
  esac
else
  tries=0
fi

idle=$(ioreg -c IOHIDSystem -d 4 | awk '/HIDIdleTime/ {print int($NF / 1e9); exit}')
[ "${idle:-999999}" -lt 600 ] || exit 0

curl -sfI --max-time 10 https://github.com >/dev/null || exit 0

tries=$((tries + 1))
echo "$today $tries $now" >"$stamp"
printf '\n=== %s (try %s)\n' "$(/bin/date)" "$tries" >>"$log"
before=$(wc -l <"$log")
if caffeinate -i "$HOME/dotfiles/bin/update" </dev/null >>"$log" 2>&1; then
  echo "$today done" >"$stamp"
  rm -f "$pending"
  exit 0
fi

first_failed=$(/bin/cat "$pending" 2>/dev/null)
if [ "$tries" -lt 3 ] && { [ -z "$first_failed" ] || [ "$first_failed" = "$today" ]; }; then
  echo "$today" >"$pending"
  exit 0
fi
rm -f "$pending"
# The first line of this run that names a cause, ahead of the list of failed
# steps, since a notification shows only the start.
output=$(tail -n "+$((before + 1))" "$log")
cause=$(printf '%s\n' "$output" | grep -E '^(error|Error|fatal|ssh|curl):|✘|unreachable|not mirrored for|: .*failed' | head -n 1)
steps=$(printf '%s\n' "$output" | grep '^update: FAILED' | tail -n 1)
osascript -e 'on run argv' \
  -e 'display notification (item 1 of argv) with title "Daily update failed" subtitle "See ~/Library/Logs/update.log"' \
  -e 'end run' "${cause:+$cause | }${steps#update: }"
