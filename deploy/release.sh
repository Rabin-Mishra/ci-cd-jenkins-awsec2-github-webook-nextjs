#!/usr/bin/env bash
# Release management for the Jenkins pipeline. Runs as the unprivileged
# jenkins user from the root of the Jenkins workspace (no sudo needed).
#
#   deploy/release.sh deploy    copy the checked-out build into a new release,
#                               install production deps, switch `current`, reload PM2
#   deploy/release.sh health    poll the health endpoint for ~30 s
#   deploy/release.sh rollback  if `current` points at the release this build
#                               created, point it back at the previous one and reload
#   deploy/release.sh prune     keep only the newest $KEEP_RELEASES releases
#
# Layout on the server:
#   $APP_ROOT/releases/<UTC timestamp>-<short sha>/
#   $APP_ROOT/current -> releases/<active release>
set -euo pipefail

APP_ROOT="${APP_ROOT:-/var/www/nextjs-app}"
RELEASES_DIR="$APP_ROOT/releases"
CURRENT_LINK="$APP_ROOT/current"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
HEALTH_ATTEMPTS="${HEALTH_ATTEMPTS:-15}"   # 15 x 2 s ~= 30 s
KEEP_RELEASES="${KEEP_RELEASES:-5}"
# Records which release this build created and which one it replaced.
STATE_FILE="${STATE_FILE:-${WORKSPACE:-$PWD}/.release-state}"

log() { printf '[release] %s\n' "$*"; }

current_target() {
  if [ -L "$CURRENT_LINK" ]; then readlink -f "$CURRENT_LINK"; fi
}

# Atomically repoint `current` (rename over the old symlink).
switch_to() {
  ln -sfn "$1" "$CURRENT_LINK.tmp"
  mv -Tf "$CURRENT_LINK.tmp" "$CURRENT_LINK"
  log "current -> $1"
}

reload_app() {
  # Stop Jenkins' ProcessTreeKiller from killing the PM2 daemon when the build
  # ends, in case this call is what starts the daemon.
  export JENKINS_NODE_COOKIE=dontKillMe
  pm2 startOrReload "$CURRENT_LINK/deploy/ecosystem.config.js" --update-env
  pm2 save
}

cmd_deploy() {
  local sha="${GIT_COMMIT:-$(git rev-parse HEAD 2>/dev/null || echo manual)}"
  local release previous
  release="$RELEASES_DIR/$(date -u +%Y%m%d%H%M%S)-${sha:0:7}"
  previous="$(current_target)"

  mkdir -p "$release"
  printf 'NEW_RELEASE=%q\nPREVIOUS_RELEASE=%q\n' "$release" "$previous" >"$STATE_FILE"
  log "new release: $release"
  log "previous release: ${previous:-<none>}"

  rsync -a --delete \
    --exclude='.git' --exclude='node_modules' --exclude='.next/cache' \
    --exclude='.release-state' \
    ./ "$release/"

  # Production dependencies only, installed exactly as the lockfile pins them.
  (cd "$release" && npm ci --omit=dev --no-audit --no-fund)

  switch_to "$release"
  reload_app
}

cmd_health() {
  local i
  for i in $(seq 1 "$HEALTH_ATTEMPTS"); do
    if curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null; then
      log "healthy after $i attempt(s): $HEALTH_URL"
      return 0
    fi
    sleep 2
  done
  log "NOT healthy after $HEALTH_ATTEMPTS attempts: $HEALTH_URL"
  return 1
}

cmd_rollback() {
  if [ ! -f "$STATE_FILE" ]; then
    log "no release state recorded by this build; nothing to roll back"
    return 0
  fi
  local NEW_RELEASE="" PREVIOUS_RELEASE=""
  # shellcheck disable=SC1090
  source "$STATE_FILE"

  if [ "$(current_target)" != "$NEW_RELEASE" ]; then
    # Failed before the switch: the live release was never touched.
    log "current was not switched; live app untouched. Removing incomplete $NEW_RELEASE"
    rm -rf -- "$NEW_RELEASE"
    return 0
  fi

  if [ -z "$PREVIOUS_RELEASE" ] || [ ! -d "$PREVIOUS_RELEASE" ]; then
    log "no previous release to restore (first deploy?); leaving $NEW_RELEASE in place"
    return 1
  fi

  log "rolling back to $PREVIOUS_RELEASE"
  switch_to "$PREVIOUS_RELEASE"
  reload_app
  rm -rf -- "$NEW_RELEASE"
  if cmd_health; then
    log "rollback complete; previous release is serving"
  else
    log "WARNING: previous release is not healthy either; manual action needed"
    return 1
  fi
}

cmd_prune() {
  local active
  active="$(current_target)"
  # Release names start with a UTC timestamp, so a reverse name sort is newest first.
  find "$RELEASES_DIR" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r |
    tail -n +"$((KEEP_RELEASES + 1))" |
    while read -r name; do
      [ "$RELEASES_DIR/$name" = "$active" ] && continue
      log "pruning old release $name"
      rm -rf -- "${RELEASES_DIR:?}/$name"
    done
}

case "${1:-}" in
  deploy) cmd_deploy ;;
  health) cmd_health ;;
  rollback) cmd_rollback ;;
  prune) cmd_prune ;;
  *) echo "usage: $0 {deploy|health|rollback|prune}" >&2; exit 2 ;;
esac
