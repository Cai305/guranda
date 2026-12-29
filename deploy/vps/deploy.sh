#!/usr/bin/env bash
# Pull-based auto-deploy for Guranda on the VPS (api, web app, website).
#
# guranda-deploy.timer runs this every couple of minutes. When origin/main has
# a commit that isn't deployed yet, it rebuilds whichever of the three services
# actually changed. The API is health-checked and rolled back to the previous
# image if the new one doesn't come up; the web app and website are static or
# non-critical, so a failed build there just keeps the version already running.
# The repo is public, so no credentials are needed to pull it.
set -uo pipefail

APP_DIR=${APP_DIR:-/opt/guranda}
REPO_URL=${REPO_URL:-https://github.com/Cai305/guranda.git}
BRANCH=${BRANCH:-main}
HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-240}

LOG="$APP_DIR/deploy.log"
log() { echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }

exec 9>/var/lock/guranda-deploy.lock
flock -n 9 || exit 0

cd "$APP_DIR" || exit 1

remote_sha=$(git ls-remote "$REPO_URL" "refs/heads/$BRANCH" 2>/dev/null | cut -f1)
if [ -z "$remote_sha" ]; then
  log "could not reach GitHub, will retry"
  exit 0
fi

[ "$remote_sha" = "$(cat .deployed-sha 2>/dev/null)" ] && exit 0
# A commit that already failed to build or start is skipped until a new one lands.
[ "$remote_sha" = "$(cat .failed-sha 2>/dev/null)" ] && exit 0

log "deploying $remote_sha (current: $(cat .deployed-sha 2>/dev/null || echo none))"

if [ ! -d "$APP_DIR/repo/.git" ]; then
  rm -rf "$APP_DIR/repo"
  git clone --quiet --depth 1 --branch "$BRANCH" "$REPO_URL" "$APP_DIR/repo" || { log "clone failed"; exit 1; }
else
  git -C "$APP_DIR/repo" fetch --quiet --depth 1 origin "$BRANCH" \
    && git -C "$APP_DIR/repo" reset --quiet --hard FETCH_HEAD || { log "fetch failed"; exit 1; }
fi
sha=$(git -C "$APP_DIR/repo" rev-parse HEAD)

# A service is rebuilt only when the files it is built from changed.
tree_key() {
  {
    case "$1" in
      api)  git -C "$APP_DIR/repo" rev-parse "$sha:apps/api" "$sha:packages/types" "$sha:package-lock.json" "$sha:deploy/vps/Dockerfile" ;;
      web)  git -C "$APP_DIR/repo" rev-parse "$sha:apps/mobile" "$sha:packages/types" "$sha:package-lock.json" "$sha:deploy/vps/Dockerfile.web" "$sha:deploy/vps/nginx-spa.conf" ;;
      site) git -C "$APP_DIR/repo" rev-parse "$sha:website" "$sha:package-lock.json" "$sha:deploy/vps/Dockerfile.site" ;;
      n8n)  git -C "$APP_DIR/repo" rev-parse "$sha:automation/n8n" ;;
    esac
  } | tr '\n' ' ' | sha256sum | cut -c1-16
}
needs_build() { [ "$(tree_key "$1")" != "$(cat "$APP_DIR/.key-$1" 2>/dev/null)" ]; }

rm -rf "$APP_DIR/src.new"
mkdir "$APP_DIR/src.new"
git -C "$APP_DIR/repo" archive "$sha" | tar -x -C "$APP_DIR/src.new" || { log "archive failed"; exit 1; }

cp -f "$APP_DIR/Dockerfile" "$APP_DIR/Dockerfile.prev" 2>/dev/null || true
cp -f "$APP_DIR/docker-compose.yml" "$APP_DIR/docker-compose.yml.prev" 2>/dev/null || true
cp -f "$APP_DIR/src.new/deploy/vps/Dockerfile" "$APP_DIR/Dockerfile"
cp -f "$APP_DIR/src.new/deploy/vps/docker-compose.yml" "$APP_DIR/docker-compose.yml"

rm -rf "$APP_DIR/src.old"
[ -d "$APP_DIR/src" ] && mv "$APP_DIR/src" "$APP_DIR/src.old"
mv "$APP_DIR/src.new" "$APP_DIR/src"

# ---- API: health-checked, with rollback --------------------------------------
if needs_build api; then
  if docker image inspect guranda-api:latest >/dev/null 2>&1; then
    docker tag guranda-api:latest guranda-api:previous
  fi

  if ! docker compose build api >>"$LOG" 2>&1; then
    log "API BUILD FAILED for $sha, keeping the running version"
    echo "$sha" > .failed-sha
    exit 1
  fi

  docker compose up -d api >>"$LOG" 2>&1

  healthy() {
    docker compose exec -T api node -e \
      "fetch('http://127.0.0.1:3001/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" \
      >/dev/null 2>&1
  }

  start=$SECONDS
  until healthy; do
    if [ $((SECONDS - start)) -ge "$HEALTH_TIMEOUT" ]; then
      log "NEW API $sha NEVER BECAME HEALTHY, rolling back"
      docker logs --tail 40 "$(docker compose ps -aq api)" >>"$LOG" 2>&1
      echo "$sha" > .failed-sha
      if docker image inspect guranda-api:previous >/dev/null 2>&1; then
        docker tag guranda-api:previous guranda-api:latest
        docker compose up -d --no-build api >>"$LOG" 2>&1
        log "rolled back to the previous API image"
      fi
      exit 1
    fi
    sleep 5
  done
  tree_key api > .key-api
  log "API $sha healthy"
else
  log "API unchanged, skipping its rebuild"
  # Apply any compose-only change (labels, networks, env). A no-op when nothing differs.
  docker compose up -d --no-build api >>"$LOG" 2>&1 || log "could not apply compose config to api"
fi

# ---- n8n: it loads the workflow when it starts, so restart it when that changes
if needs_build n8n; then
  if docker compose up -d --force-recreate n8n >>"$LOG" 2>&1; then
    tree_key n8n > .key-n8n
  else
    log "could not restart n8n"
  fi
fi

# ---- Web app and website: best effort ----------------------------------------
for svc in web site; do
  if needs_build "$svc"; then
    log "building $svc"
    if docker compose build "$svc" >>"$LOG" 2>&1; then
      tree_key "$svc" > ".key-$svc"
    else
      log "BUILD FAILED for $svc, keeping the version already running"
      continue
    fi
  fi
  docker compose up -d --no-build "$svc" >>"$LOG" 2>&1 || log "could not start $svc"
done

echo "$sha" > .deployed-sha
rm -f .failed-sha
rm -rf "$APP_DIR/src.old"
docker image prune -f >/dev/null 2>&1
log "deployed $sha OK"

# Pick up changes to this script itself. mv swaps the file atomically, so the
# copy bash is running right now is not disturbed.
if [ -f "$APP_DIR/src/deploy/vps/deploy.sh" ]; then
  install -m 755 "$APP_DIR/src/deploy/vps/deploy.sh" "$APP_DIR/deploy.sh.next" \
    && mv -f "$APP_DIR/deploy.sh.next" "$APP_DIR/deploy.sh"
fi
