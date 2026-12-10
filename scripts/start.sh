#!/usr/bin/env bash
# One-command launcher for the System Design Mock Interviewer.
#
#   ./scripts/start.sh               start relay (if needed) -> health checks -> npm run dev
#   ./scripts/start.sh --restart     restart the relay first (e.g. after editing its code/config)
#   ./scripts/start.sh --check       only run the prerequisite + health checks, then exit
#   ./scripts/start.sh --no-chat     skip the real chat-completion probe (faster, no model call)
#
# Environment overrides (all optional):
#   RELAY_DIR    directory containing the relay package and .env   (default ~/Desktop/Archive)
#   RELAY_PORT   relay port                                        (default 4141)
#   RELAY_MODEL  model used for the chat-completion probe          (default gpt-6.1-terra)
#   APP_PORT     Vite dev-server port                              (default 5173)
#   IDENTITY_URL identity host the relay needs (VPN/Zscaler check) (default E2E host)
set -uo pipefail

RELAY_DIR="${RELAY_DIR:-$HOME/Desktop/Archive}"
RELAY_PORT="${RELAY_PORT:-4141}"
RELAY_MODEL="${RELAY_MODEL:-gpt-6.1-terra}"
APP_PORT="${APP_PORT:-5173}"
IDENTITY_URL="${IDENTITY_URL:-https://identityinternal-e2e.api.intuit.com}"
RELAY_LOG="$HOME/.relay/proxy.log"

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RELAY_BASE="http://127.0.0.1:${RELAY_PORT}"
APP_LOG="$APP_DIR/.dev-server.log"

RESTART=0 CHECK_ONLY=0 SKIP_CHAT=0
for a in "$@"; do
  case "$a" in
    --restart) RESTART=1 ;;
    --check) CHECK_ONLY=1 ;;
    --no-chat) SKIP_CHAT=1 ;;
    -h|--help) sed -n '2,13p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $a (try --help)" >&2; exit 2 ;;
  esac
done

if [ -t 1 ]; then G=$'\e[32m' R=$'\e[31m' Y=$'\e[33m' B=$'\e[1m' N=$'\e[0m'; else G= R= Y= B= N=; fi
step() { printf '\n%s== %s%s\n' "$B" "$*" "$N"; }
ok()   { printf '  %s✔%s %s\n' "$G" "$N" "$*"; }
warn() { printf '  %s!%s %s\n' "$Y" "$N" "$*"; }
fail() { printf '  %s✘ %s%s\n' "$R" "$*" "$N" >&2; exit 1; }

APP_PID=""
cleanup() { if [ -n "$APP_PID" ]; then pkill -P "$APP_PID" 2>/dev/null; kill "$APP_PID" 2>/dev/null; fi; }
trap cleanup EXIT
trap 'exit 130' INT TERM

http_code() { curl -s -m "${2:-5}" -o /dev/null -w '%{http_code}' "$1" 2>/dev/null || true; }

# ---------------------------------------------------------------- 1. prerequisites
step "1/5 Prerequisites"
command -v node >/dev/null || fail "node not found (need Node 18+)"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ] || fail "Node 18+ required (found $(node -v))"
ok "node $(node -v), npm $(npm -v)"
command -v curl >/dev/null || fail "curl not found"

RELAY_BIN="$(command -v relay || true)"
[ -z "$RELAY_BIN" ] && [ -x "$HOME/.local/bin/relay" ] && RELAY_BIN="$HOME/.local/bin/relay"
[ -n "$RELAY_BIN" ] || fail "relay CLI not found (expected on PATH or ~/.local/bin/relay)"
[ -d "$RELAY_DIR/relay" ] || fail "relay package not found in RELAY_DIR=$RELAY_DIR"
[ -f "$RELAY_DIR/.env" ] || fail "missing $RELAY_DIR/.env (RELAY_APP_ID / RELAY_APP_SECRET / RELAY_OFFLINE_JOB_ID)"
ok "relay CLI: $RELAY_BIN  (dir: $RELAY_DIR)"

if [ ! -d "$APP_DIR/node_modules" ]; then
  warn "node_modules missing - running npm install"
  (cd "$APP_DIR" && { npm install --no-audit --no-fund || npm install --no-audit --no-fund --registry https://registry.npmjs.org/; }) \
    || fail "npm install failed"
fi
ok "npm dependencies present"

# ---------------------------------------------------------------- 2. network
step "2/5 Network (VPN / Zscaler)"
code="$(http_code "$IDENTITY_URL/" 10)"
if [ "$code" = "000" ] || [ -z "$code" ]; then
  fail "cannot reach $IDENTITY_URL - connect VPN/Zscaler (TLS reset = Zscaler not signed in) and retry"
fi
ok "identity service reachable (HTTP $code)"

# ---------------------------------------------------------------- 3. relay
step "3/5 Relay server"
if [ "$RESTART" = 1 ]; then
  "$RELAY_BIN" stop || true
  for _ in $(seq 1 50); do [ "$(http_code "$RELAY_BASE/health" 1)" = "200" ] || break; sleep 0.2; done
fi

if [ "$(http_code "$RELAY_BASE/health" 2)" = "200" ]; then
  ok "relay already running on :$RELAY_PORT"
else
  mkdir -p "$(dirname "$RELAY_LOG")"
  # exec + fully redirected fds: no lingering subshell holding our stdout (breaks `start.sh | tee`)
  (cd "$RELAY_DIR" && exec nohup "$RELAY_BIN" serve >>"$RELAY_LOG" 2>&1 </dev/null) &
  disown 2>/dev/null || true
  printf '  starting relay'
  for _ in $(seq 1 100); do
    [ "$(http_code "$RELAY_BASE/health" 1)" = "200" ] && break
    printf '.'; sleep 0.2
  done
  echo
  [ "$(http_code "$RELAY_BASE/health" 2)" = "200" ] || { tail -n 15 "$RELAY_LOG" >&2; fail "relay did not come up (log: $RELAY_LOG)"; }
  ok "relay started"
fi

# ---------------------------------------------------------------- 4. relay health
step "4/5 Relay health"
ok "GET /health -> $(curl -s -m 5 "$RELAY_BASE/health")"

models_json="$(curl -s -m 10 "$RELAY_BASE/v1/models")"
echo "$models_json" | grep -q "\"$RELAY_MODEL\"" || fail "/v1/models does not list $RELAY_MODEL: ${models_json:0:200}"
ok "GET /v1/models lists $RELAY_MODEL"

if [ "$SKIP_CHAT" = 1 ]; then
  warn "skipping chat-completion probe (--no-chat)"
else
  printf '  chat completion probe (%s)... ' "$RELAY_MODEL"
  out="$(curl -s -m 90 -w '\n%{http_code}' "$RELAY_BASE/v1/chat/completions" \
    -H 'content-type: application/json' \
    -d "{\"model\":\"$RELAY_MODEL\",\"max_tokens\":20,\"messages\":[{\"role\":\"user\",\"content\":\"Reply with the single word: pong\"}]}")"
  status="${out##*$'\n'}"; body="${out%$'\n'*}"
  if [ "$status" = "200" ] && echo "$body" | grep -qi pong; then
    echo "${G}pong${N}"
  else
    echo
    tail -n 15 "$RELAY_LOG" >&2
    fail "chat completion failed (HTTP $status): ${body:0:200}   - try: $0 --restart"
  fi
fi

[ "$CHECK_ONLY" = 1 ] && { echo; ok "all checks passed (--check: not starting the app)"; exit 0; }

# ---------------------------------------------------------------- 5. app
step "5/5 Mock interviewer app (npm run dev)"
APP_URL="http://localhost:${APP_PORT}"
if [ "$(http_code "$APP_URL/" 2)" = "200" ]; then
  warn "something already serves $APP_URL - not starting another dev server"
else
  (cd "$APP_DIR" && exec npm run dev -- --port "$APP_PORT" --strictPort) >"$APP_LOG" 2>&1 </dev/null &
  APP_PID=$!
  printf '  starting dev server'
  for _ in $(seq 1 100); do
    [ "$(http_code "$APP_URL/" 1)" = "200" ] && break
    kill -0 "$APP_PID" 2>/dev/null || { echo; tail -n 15 "$APP_LOG" >&2; fail "dev server exited (log: $APP_LOG)"; }
    printf '.'; sleep 0.3
  done
  echo
  [ "$(http_code "$APP_URL/" 2)" = "200" ] || fail "dev server did not respond on $APP_URL (log: $APP_LOG)"
  ok "dev server up"
fi

# End-to-end: browser -> dev server -> relay (the exact path the app uses).
via_app="$(curl -s -m 15 -X POST "$APP_URL/api/dev/openai-compat" -H 'content-type: application/json' \
  -d "{\"baseUrl\":\"$RELAY_BASE/v1\",\"path\":\"models\"}")"
echo "$via_app" | grep -q "\"$RELAY_MODEL\"" || fail "app -> relay forwarding failed: ${via_app:0:200}"
ok "app -> relay forwarding works"

cat <<EOF

${B}Ready.${N}
  App:    $APP_URL
  Relay:  $RELAY_BASE/v1   (model: $RELAY_MODEL)
  In the app: Settings -> "OpenAI-compatible endpoint" -> Load models -> pick $RELAY_MODEL (vision-capable)
  Logs:   $APP_LOG   |   $RELAY_LOG
  Ctrl+C stops the dev server (the relay keeps running; stop it with: relay stop)
EOF

if [ -n "$APP_PID" ]; then
  tail -n 0 -f "$APP_LOG" &
  TAIL_PID=$!
  trap 'kill $TAIL_PID 2>/dev/null; cleanup' EXIT
  wait "$APP_PID"
fi
