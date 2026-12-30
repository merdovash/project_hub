#!/usr/bin/env bash
# Выдать или снять права администратора portal.
#   ./scripts/set-admin.sh user@example.com
#   ./scripts/set-admin.sh user@example.com --revoke
#   ./scripts/set-admin.sh --list
set -euo pipefail

cd "$(dirname "$0")/.."

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [[ -s "$NVM_DIR/nvm.sh" ]]; then
  # shellcheck disable=SC1090
  . "$NVM_DIR/nvm.sh"
fi

exec node ./node_modules/vite-node/vite-node.mjs server/users/cli.ts "$@"
