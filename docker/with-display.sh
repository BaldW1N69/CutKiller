#!/bin/sh
# Virtual display for shader transitions (headless-gl needs an OpenGL context).
# Not xvfb-run: as the container's PID 1 it waits forever for Xvfb's ready signal.
if [ -z "$DISPLAY" ] && command -v Xvfb >/dev/null 2>&1; then
  n=99
  while [ -e "/tmp/.X$n-lock" ]; do n=$((n + 1)); done
  Xvfb ":$n" -screen 0 64x64x24 -nolisten tcp >/dev/null 2>&1 &
  i=0
  while [ ! -e "/tmp/.X11-unix/X$n" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
  export DISPLAY=":$n"
fi
exec "$@"
