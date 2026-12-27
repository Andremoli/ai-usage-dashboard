#!/bin/sh
# Mac: double-click. Linux: run it from a terminal, or allow your file manager to run it.
cd "$(dirname "$0")" || exit 1
# apps opened with a double-click do not see the folders added by Homebrew and similar tools
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin"
command -v node >/dev/null 2>&1 || { [ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh"; }
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required to read your AI usage."
  echo "Install the LTS version from https://nodejs.org and open this file again."
  printf "Press Enter to close. "; read -r _
  exit 1
fi
echo "Updating AI usage, this takes a few seconds..."
node app/update.mjs --register
if [ "$(uname)" = Darwin ]; then open app/dashboard.html; else xdg-open app/dashboard.html; fi
