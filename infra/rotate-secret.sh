#!/usr/bin/env bash
#
# Rotate a Secret Manager secret and safely roll out every Cloud Run service
# that consumes it.
#
# Cloud Run resolves secret env vars only at container startup, and deploy.yml
# pins traffic to an explicit revision name. Adding a Secret Manager version
# alone therefore leaves warm instances serving the old key until a fresh
# revision is created and explicitly receives 100% traffic.
#
# Usage:
#   ./infra/rotate-secret.sh <secret-name>                  # prompt for value, add version, roll out
#   ./infra/rotate-secret.sh <secret-name> --rollout-only   # roll out current latest enabled version
#   ./infra/rotate-secret.sh <secret-name> --dry-run        # show affected services without changing anything
#   printf '%s' "$KEY" | ./infra/rotate-secret.sh anthropic-api-key
#
# Optional env:
#   PROJECT_ID=gamedevpl        GCP project (default: gamedevpl)
#   REGION=europe-west1         Cloud Run region (default: europe-west1)
#   SKIP_PREFLIGHT=1            Skip provider API pre-flight check
#   DISABLE_PREVIOUS=1          Disable the previous Secret Manager version after rollout succeeds
#   HEALTH_URL                  Override post-rollout health URL for gamedev-app
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-gamedevpl}"
REGION="${REGION:-europe-west1}"
SKIP_PREFLIGHT="${SKIP_PREFLIGHT:-0}"
DISABLE_PREVIOUS="${DISABLE_PREVIOUS:-0}"
HEALTH_URL="${HEALTH_URL:-https://www.gamedev.pl/api/health}"

SECRET_NAME=""
DRY_RUN=0
ROLLOUT_ONLY=0
ASSUME_YES=0

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --rollout-only) ROLLOUT_ONLY=1 ;;
    --yes|-y) ASSUME_YES=1 ;;
    -h|--help)
      sed -n '2,23p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    -*)
      echo "Unknown flag: $arg" >&2
      exit 2
      ;;
    *)
      if [ -n "$SECRET_NAME" ]; then
        echo "Unexpected extra argument: $arg" >&2
        exit 2
      fi
      SECRET_NAME="$arg"
      ;;
  esac
done

if [ -z "$SECRET_NAME" ]; then
  echo "Usage: $0 <secret-name> [--dry-run] [--rollout-only] [--yes]" >&2
  exit 2
fi

if ! gcloud auth print-access-token >/dev/null 2>&1; then
  echo "Error: gcloud is not authenticated. Run 'gcloud auth login' first." >&2
  exit 1
fi

if ! gcloud secrets describe "$SECRET_NAME" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "Error: secret '${SECRET_NAME}' not found in project '${PROJECT_ID}'." >&2
  exit 1
fi

PREVIOUS_VERSION="$(
  gcloud secrets versions list "$SECRET_NAME" \
    --project="$PROJECT_ID" \
    --filter="state=ENABLED" \
    --sort-by="~createTime" \
    --limit=1 \
    --format="value(name.basename())"
)"

SERVICES_JSON="$(gcloud run services list --project="$PROJECT_ID" --region="$REGION" --format=json)"

AFFECTED="$(
  SECRET_NAME="$SECRET_NAME" node -e '
    const services = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const target = process.env.SECRET_NAME;
    for (const svc of services) {
      const name = svc.metadata?.name;
      const envs = [];
      for (const c of svc.spec?.template?.spec?.containers ?? []) {
        for (const e of c.env ?? []) {
          const ref = e.valueFrom?.secretKeyRef;
          if (ref && ref.name === target) envs.push(`${e.name}=${ref.key}`);
        }
      }
      if (envs.length > 0) {
        const rev = svc.status?.traffic?.find((t) => (t.percent ?? 0) > 0)?.revisionName
          ?? svc.status?.latestReadyRevisionName ?? "";
        const url = svc.status?.url ?? "";
        console.log(`${name}\t${rev}\t${envs.join(",")}\t${url}`);
      }
    }
  ' <<< "$SERVICES_JSON"
)"

echo "Secret:           ${SECRET_NAME} (project: ${PROJECT_ID}, region: ${REGION})"
echo "Current enabled:  ${PREVIOUS_VERSION:-none}"
if [ -z "$AFFECTED" ]; then
  echo "Cloud Run users:  (none in ${REGION})"
else
  echo "Cloud Run users:"
  while IFS=$'\t' read -r svc rev bindings _url; do
    echo "  - ${svc} (live: ${rev:-unknown}) <- ${bindings}"
  done <<< "$AFFECTED"
fi

is_signing_secret() {
  case "$1" in
    session-secret|submission-token-secret|unsubscribe-secret|vapid-private-key|mp-room-secret|zone-player-secret|zone-ticket-secret)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

if is_signing_secret "$SECRET_NAME"; then
  echo ""
  echo "WARNING: '${SECRET_NAME}' is a signing or cross-service shared secret." >&2
  echo "Rotating it without overlap invalidates active sessions/tokens or desynchronizes services." >&2
  if [ "$DRY_RUN" -eq 0 ] && [ "$ASSUME_YES" -eq 0 ]; then
    if [ ! -t 0 ]; then
      echo "Pass --yes to confirm non-interactive rotation of a signing secret." >&2
      exit 2
    fi
    read -r -p "Continue rotating '${SECRET_NAME}'? [y/N] " reply
    case "$reply" in
      y|Y|yes|YES) ;;
      *) echo "Aborted."; exit 1 ;;
    esac
  fi
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo ""
  echo "Dry run complete — no changes made."
  exit 0
fi

preflight_check() {
  local name="$1"
  local value="$2"
  local code=""

  case "$name" in
    anthropic-api-key)
      code="$(printf 'header = "x-api-key: %s"\nheader = "anthropic-version: 2023-06-01"\n' "$value" \
        | curl -sS -o /dev/null -w '%{http_code}' -K - https://api.anthropic.com/v1/models)"
      if [ "$code" != "200" ]; then
        echo "Error: Anthropic pre-flight GET /v1/models returned HTTP ${code}." >&2
        return 1
      fi
      echo "Pre-flight OK: Anthropic /v1/models -> HTTP 200"

      local agent_id env_id
      agent_id="$(node -e '
        const services = JSON.parse(require("fs").readFileSync(0, "utf8"));
        const app = services.find((s) => s.metadata?.name === "gamedev-app");
        const e = app?.spec?.template?.spec?.containers?.[0]?.env?.find((x) => x.name === "MANAGED_AGENT_ID");
        process.stdout.write(e?.value ?? "");
      ' <<< "$SERVICES_JSON")"
      env_id="$(node -e '
        const services = JSON.parse(require("fs").readFileSync(0, "utf8"));
        const app = services.find((s) => s.metadata?.name === "gamedev-app");
        const e = app?.spec?.template?.spec?.containers?.[0]?.env?.find((x) => x.name === "MANAGED_AGENT_ENVIRONMENT_ID");
        process.stdout.write(e?.value ?? "");
      ' <<< "$SERVICES_JSON")"

      if [ -n "$agent_id" ]; then
        code="$(printf 'header = "x-api-key: %s"\nheader = "anthropic-version: 2023-06-01"\nheader = "anthropic-beta: managed-agents-2026-04-01"\n' "$value" \
          | curl -sS -o /dev/null -w '%{http_code}' -K - "https://api.anthropic.com/v1/agents/${agent_id}")"
        if [ "$code" != "200" ]; then
          echo "Error: key cannot access configured MANAGED_AGENT_ID (${agent_id}) -> HTTP ${code} (wrong workspace?)." >&2
          return 1
        fi
        echo "Pre-flight OK: Anthropic agent ${agent_id} -> HTTP 200"
      fi
      if [ -n "$env_id" ]; then
        code="$(printf 'header = "x-api-key: %s"\nheader = "anthropic-version: 2023-06-01"\nheader = "anthropic-beta: managed-agents-2026-04-01"\n' "$value" \
          | curl -sS -o /dev/null -w '%{http_code}' -K - "https://api.anthropic.com/v1/environments/${env_id}")"
        if [ "$code" != "200" ]; then
          echo "Error: key cannot access configured MANAGED_AGENT_ENVIRONMENT_ID (${env_id}) -> HTTP ${code}." >&2
          return 1
        fi
        echo "Pre-flight OK: Anthropic environment ${env_id} -> HTTP 200"
      fi
      ;;
    openai-api-key)
      code="$(printf 'header = "Authorization: Bearer %s"\n' "$value" \
        | curl -sS -o /dev/null -w '%{http_code}' -K - https://api.openai.com/v1/models)"
      if [ "$code" != "200" ]; then
        echo "Error: OpenAI pre-flight GET /v1/models returned HTTP ${code}." >&2
        return 1
      fi
      echo "Pre-flight OK: OpenAI /v1/models -> HTTP 200"
      ;;
    github-token)
      code="$(printf 'header = "Authorization: Bearer %s"\nheader = "User-Agent: gamedevpl-rotate-secret"\n' "$value" \
        | curl -sS -o /dev/null -w '%{http_code}' -K - https://api.github.com/user)"
      if [ "$code" != "200" ]; then
        echo "Error: GitHub pre-flight GET /user returned HTTP ${code}." >&2
        return 1
      fi
      echo "Pre-flight OK: GitHub /user -> HTTP 200"
      ;;
    resend-api-key)
      code="$(printf 'header = "Authorization: Bearer %s"\n' "$value" \
        | curl -sS -o /dev/null -w '%{http_code}' -K - https://api.resend.com/domains)"
      if [ "$code" = "401" ] || [ "$code" = "000" ]; then
        echo "Error: Resend pre-flight GET /domains returned HTTP ${code}." >&2
        return 1
      fi
      echo "Pre-flight OK: Resend /domains -> HTTP ${code}"
      ;;
    *)
      ;;
  esac
}

TARGET_VERSION="$PREVIOUS_VERSION"

if [ "$ROLLOUT_ONLY" -eq 0 ]; then
  NEW_VALUE=""
  if [ -t 0 ]; then
    read -r -s -p "Paste new value for '${SECRET_NAME}': " NEW_VALUE
    echo ""
  else
    NEW_VALUE="$(cat)"
  fi

  # Strip trailing CR/LF from pasted or piped input.
  NEW_VALUE="${NEW_VALUE%$'\r'}"
  NEW_VALUE="${NEW_VALUE%$'\n'}"
  NEW_VALUE="${NEW_VALUE%$'\r'}"

  if [ -z "$NEW_VALUE" ]; then
    echo "Error: empty secret value." >&2
    exit 1
  fi
  if [[ "$NEW_VALUE" =~ ^[[:space:]] || "$NEW_VALUE" =~ [[:space:]]$ ]]; then
    echo "Error: secret value has leading or trailing whitespace." >&2
    exit 1
  fi
  if [[ "$NEW_VALUE" =~ ^\".*\"$ || "$NEW_VALUE" =~ ^\'.*\'$ ]]; then
    echo "Error: secret value appears to be wrapped in quotes." >&2
    exit 1
  fi

  if [ "$SKIP_PREFLIGHT" != "1" ]; then
    preflight_check "$SECRET_NAME" "$NEW_VALUE"
  fi

  echo "Adding new version to Secret Manager..."
  TARGET_VERSION="$(
    printf '%s' "$NEW_VALUE" \
      | gcloud secrets versions add "$SECRET_NAME" \
          --project="$PROJECT_ID" \
          --data-file=- \
          --format="value(name.basename())"
  )"
  unset NEW_VALUE
  echo "Created ${SECRET_NAME} version ${TARGET_VERSION}."
else
  if [ -z "$TARGET_VERSION" ]; then
    echo "Error: no ENABLED version found for '${SECRET_NAME}'." >&2
    exit 1
  fi
  echo "Rollout-only mode: targeting latest enabled version ${TARGET_VERSION}."
fi

if [ -n "$AFFECTED" ]; then
  while IFS=$'\t' read -r svc old_rev bindings _url; do
    update_spec=""
    needs_update=0
    IFS=',' read -r -a pairs <<< "$bindings"
    for pair in "${pairs[@]}"; do
      env_name="${pair%%=*}"
      bound_ver="${pair#*=}"
      if [ "$bound_ver" != "$TARGET_VERSION" ]; then
        needs_update=1
      fi
      entry="${env_name}=${SECRET_NAME}:${TARGET_VERSION}"
      update_spec="${update_spec:+${update_spec},}${entry}"
    done

    if [ "$needs_update" -eq 0 ]; then
      echo "Service ${svc} (${old_rev}) already pinned to ${SECRET_NAME}:${TARGET_VERSION}; skipping."
      continue
    fi

    echo ""
    echo "==> Creating new revision for ${svc} (${update_spec})..."
    gcloud run services update "$svc" \
      --project="$PROJECT_ID" \
      --region="$REGION" \
      --no-traffic \
      --update-secrets="$update_spec" \
      --quiet

    new_rev="$(
      gcloud run services describe "$svc" \
        --project="$PROJECT_ID" \
        --region="$REGION" \
        --format="value(status.latestCreatedRevisionName)"
    )"
    if [ -z "$new_rev" ] || [ "$new_rev" = "$old_rev" ]; then
      echo "Error: expected a new revision for ${svc}, still seeing '${new_rev}'." >&2
      exit 1
    fi

    ready="$(
      gcloud run revisions describe "$new_rev" \
        --project="$PROJECT_ID" \
        --region="$REGION" \
        --format="value(status.conditions[0].status)"
    )"
    if [ "$ready" != "True" ]; then
      echo "Error: new revision ${new_rev} is not Ready (status=${ready}); traffic left on ${old_rev}." >&2
      exit 1
    fi

    echo "==> Shifting 100% traffic on ${svc}: ${old_rev} -> ${new_rev}..."
    gcloud run services update-traffic "$svc" \
      --project="$PROJECT_ID" \
      --region="$REGION" \
      --to-revisions="${new_rev}=100" \
      --quiet

    if [ "$svc" = "gamedev-app" ]; then
      health_code="$(curl -sS -o /dev/null -w '%{http_code}' "$HEALTH_URL")"
      if [ "$health_code" != "200" ]; then
        echo "Error: post-rollout health check ${HEALTH_URL} returned HTTP ${health_code}." >&2
        echo "Rollback command: gcloud run services update-traffic ${svc} --project=${PROJECT_ID} --region=${REGION} --to-revisions=${old_rev}=100" >&2
        exit 1
      fi
      echo "Health check OK: ${HEALTH_URL} -> HTTP 200"
    fi
  done <<< "$AFFECTED"
fi

echo ""
echo "Rotation complete: ${SECRET_NAME} is now serving version ${TARGET_VERSION}."
if [ -n "$PREVIOUS_VERSION" ] && [ "$PREVIOUS_VERSION" != "$TARGET_VERSION" ]; then
  if [ "$DISABLE_PREVIOUS" = "1" ]; then
    gcloud secrets versions disable "$PREVIOUS_VERSION" --secret="$SECRET_NAME" --project="$PROJECT_ID" --quiet
    echo "Disabled previous version ${PREVIOUS_VERSION}."
  else
    echo "Next step: once you're satisfied, disable the previous version and revoke the old key at the provider:"
    echo "  gcloud secrets versions disable ${PREVIOUS_VERSION} --secret=${SECRET_NAME} --project=${PROJECT_ID}"
  fi
fi
