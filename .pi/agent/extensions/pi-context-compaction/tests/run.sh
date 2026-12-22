#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -e node_modules && ! -L node_modules ]]; then
  deps=${PI_NODE_MODULES:-"$HOME/.pi/agent/install/releases/1.10.0/node_modules"}
  if [[ ! -f "$deps/@earendil-works/pi-coding-agent/package.json" ]]; then
    printf 'Set PI_NODE_MODULES to the absolute path to the Pi 1.10.0 node_modules directory.\n' >&2
    exit 1
  fi
  ln -s "$deps" node_modules
  trap 'unlink node_modules' EXIT
fi
PI_CONTEXT_REFACTOR_MODEL='' node --test tests/*.test.mjs
